using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class EmailDigestEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static void MapEmailDigestEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/email")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/digests/{date}", async (
            string date,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            if (!TryParseDate(date, out var dateKey))
            {
                return Results.BadRequest(new { error = "Date must be formatted as yyyy-MM-dd." });
            }

            var digest = await db.EmailDigests
                .AsNoTracking()
                .FirstOrDefaultAsync(d => d.UserId == userId.Value && d.DateKey == dateKey, ct);
            if (digest is null) return Results.NotFound();

            return Results.Ok(ToDto(digest));
        });

        group.MapGet("/digests", async (
            int? limit,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var take = Math.Clamp(
                limit ?? EmailConstants.DefaultHistoryLimit,
                1,
                EmailConstants.MaxHistoryLimit);

            var digests = await db.EmailDigests
                .AsNoTracking()
                .Where(d => d.UserId == userId.Value)
                .OrderByDescending(d => d.DateKey)
                .Take(take)
                .ToListAsync(ct);

            return Results.Ok(digests.Select(ToDto).ToList());
        });

        group.MapPost("/digests/run", async (
            RunEmailDigestRequest? request,
            ClaimsPrincipal principal,
            AppDbContext db,
            EmailDigestService digestService,
            TimeProvider timeProvider,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            DateOnly dateKey;
            var rawDate = request?.Date;
            if (!string.IsNullOrWhiteSpace(rawDate))
            {
                if (!TryParseDate(rawDate.Trim(), out dateKey))
                {
                    return Results.BadRequest(new { error = "Date must be formatted as yyyy-MM-dd." });
                }
            }
            else
            {
                var timezoneId = await db.Users
                    .AsNoTracking()
                    .Where(u => u.Id == userId.Value)
                    .Select(u => u.Timezone)
                    .FirstOrDefaultAsync(ct);
                var timeZone = EmailScheduleCalculator.ResolveTimeZone(timezoneId);
                dateKey = EmailScheduleCalculator.ResolveLocalDate(timeProvider.GetUtcNow(), timeZone);
            }

            var result = await digestService.GenerateForDateAsync(
                userId.Value,
                dateKey,
                EmailConstants.TriggerManual,
                ct);
            if (!result.Success || result.Digest is null)
            {
                return Results.BadRequest(new { error = result.Error ?? "Could not generate the digest." });
            }

            return Results.Ok(result.Digest);
        });

        group.MapGet("/settings", async (
            ClaimsPrincipal principal,
            AppDbContext db,
            TimeProvider timeProvider,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var settings = await db.EmailSettings
                .AsNoTracking()
                .FirstOrDefaultAsync(s => s.UserId == userId.Value, ct);
            var effective = settings ?? EmailSettings.CreateDefault(userId.Value, timeProvider.GetUtcNow());
            return Results.Ok(EmailSettingsMapper.ToDto(effective));
        });

        group.MapPut("/settings", async (
            UpdateEmailSettingsRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            TimeProvider timeProvider,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var error = ValidateSettings(request);
            if (error is not null)
            {
                return Results.BadRequest(new { error });
            }

            var now = timeProvider.GetUtcNow();
            var settings = await db.EmailSettings
                .FirstOrDefaultAsync(s => s.UserId == userId.Value, ct);
            if (settings is null)
            {
                settings = EmailSettings.CreateDefault(userId.Value, now);
                db.EmailSettings.Add(settings);
            }

            settings.DigestEnabled = request.Digest.Enabled;
            settings.DigestFrequency = request.Digest.Frequency;
            settings.DigestIntervalHours = request.Digest.IntervalHours;
            settings.DigestTime = ParseTime(request.Digest.Time);

            settings.ExtractionEnabled = request.Extraction.Enabled;
            settings.ExtractionFrequency = request.Extraction.Frequency;
            settings.ExtractionIntervalHours = request.Extraction.IntervalHours;
            settings.ExtractionTime = ParseTime(request.Extraction.Time);

            settings.ImportanceWindowDays = Math.Clamp(
                request.Importance.WindowDays,
                EmailConstants.MinImportanceWindowDays,
                EmailConstants.MaxImportanceWindowDays);
            settings.ExcludedCategoriesJson = EmailSettingsMapper.SerializeExcludedCategories(
                request.Importance.ExcludedCategories ?? []);

            settings.UpdatedAt = now;
            await db.SaveChangesAsync(ct);

            return Results.Ok(EmailSettingsMapper.ToDto(settings));
        });
    }

    private static bool TryParseDate(string raw, out DateOnly dateKey) =>
        DateOnly.TryParseExact(
            raw,
            "yyyy-MM-dd",
            CultureInfo.InvariantCulture,
            DateTimeStyles.None,
            out dateKey);

    private static TimeOnly ParseTime(string raw) =>
        TimeOnly.ParseExact(raw, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None);

    private static string? ValidateSettings(UpdateEmailSettingsRequest request)
    {
        if (request is null) return "Settings payload is required.";
        if (request.Digest is null) return "Digest schedule is required.";
        if (request.Extraction is null) return "Extraction schedule is required.";
        if (request.Importance is null) return "Importance settings are required.";

        var digestError = ValidateSchedule(request.Digest, "Digest");
        if (digestError is not null) return digestError;

        var extractionError = ValidateSchedule(request.Extraction, "Extraction");
        if (extractionError is not null) return extractionError;

        if (request.Importance.WindowDays is < EmailConstants.MinImportanceWindowDays
            or > EmailConstants.MaxImportanceWindowDays)
        {
            return $"Importance window days must be between {EmailConstants.MinImportanceWindowDays} and {EmailConstants.MaxImportanceWindowDays}.";
        }

        foreach (var category in request.Importance.ExcludedCategories ?? [])
        {
            if (!EmailConstants.Categories.Contains(category, StringComparer.Ordinal))
            {
                return $"Unknown email category '{category}'.";
            }
        }

        return null;
    }

    private static string? ValidateSchedule(EmailScheduleDto schedule, string label)
    {
        if (!EmailConstants.Frequencies.Contains(schedule.Frequency, StringComparer.Ordinal))
        {
            return $"{label} frequency must be 'daily' or 'every_n_hours'.";
        }

        if (schedule.IntervalHours is < EmailConstants.MinIntervalHours or > EmailConstants.MaxIntervalHours)
        {
            return $"{label} interval hours must be between {EmailConstants.MinIntervalHours} and {EmailConstants.MaxIntervalHours}.";
        }

        if (string.IsNullOrWhiteSpace(schedule.Time)
            || !TimeOnly.TryParseExact(
                schedule.Time,
                "HH:mm",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out _))
        {
            return $"{label} time must be formatted as HH:mm.";
        }

        return null;
    }

    private static EmailDigestDto ToDto(EmailDigest digest)
    {
        var items = DeserializeItems(digest.ItemsJson);
        return new EmailDigestDto(
            digest.Id,
            digest.DateKey.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            digest.OverallSummary,
            items,
            digest.GeneratedAt,
            digest.Trigger,
            items.Count);
    }

    private static List<EmailDigestItemDto> DeserializeItems(string itemsJson)
    {
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<EmailDigestItemDto>>(itemsJson, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }
}
