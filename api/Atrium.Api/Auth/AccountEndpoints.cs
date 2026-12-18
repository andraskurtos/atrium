using System.Globalization;
using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class AccountEndpoints
{
    private static readonly HashSet<string> ValidThemes = new(StringComparer.Ordinal) { "system", "light", "dark" };
    private static readonly HashSet<string> ValidWeekStarts = new(StringComparer.Ordinal) { "monday", "sunday" };
    private static readonly HashSet<string> ValidTimeFormats = new(StringComparer.Ordinal) { "24h", "12h" };
    private const int MinNotifyIntervalHours = 1;
    private const int MaxNotifyIntervalHours = 168;
    private const int MinNotifyHorizonDays = 1;
    private const int MaxNotifyHorizonDays = 365;

    public static void MapAccountEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/account")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/me", async (ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var user = await db.Users
                .Include(u => u.Preferences)
                .FirstOrDefaultAsync(u => u.Id == userId.Value, ct);

            if (user is null || !user.IsActive) return Results.Unauthorized();

            var prefs = user.Preferences ?? new UserPreferences { UserId = user.Id };
            return Results.Ok(new AccountMeResponse(
                AuthMappings.ToUserDto(user),
                AuthMappings.ToPreferencesDto(prefs)));
        });

        group.MapPut("/profile", async (
            UpdateProfileRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId.Value, ct);
            if (user is null || !user.IsActive) return Results.Unauthorized();

            var username = TokenCrypto.NormalizeUsername(request.Username);
            var email = TokenCrypto.NormalizeEmail(request.Email);
            var displayName = (request.DisplayName ?? string.Empty).Trim();
            var bio = (request.Bio ?? string.Empty).Trim();
            var timezone = string.IsNullOrWhiteSpace(request.Timezone) ? "UTC" : request.Timezone.Trim();

            if (!TokenCrypto.IsValidUsername(username))
            {
                return Results.BadRequest(new { error = "Username must be 2–32 characters using lowercase letters, digits, dots, underscores, or hyphens." });
            }

            if (!TokenCrypto.IsValidEmail(email))
            {
                return Results.BadRequest(new { error = "Please enter a valid email address." });
            }

            if (displayName.Length > 50 || bio.Length > 120 || timezone.Length > 64)
            {
                return Results.BadRequest(new { error = "One or more profile fields exceed maximum length." });
            }

            if (request.AvatarDataUrl is not null)
            {
                if (request.AvatarDataUrl.Length > AuthConstants.MaxAvatarDataUrlChars)
                {
                    return Results.BadRequest(new { error = "Profile image must be 2 MB or smaller." });
                }

                if (!request.AvatarDataUrl.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
                {
                    return Results.BadRequest(new { error = "Profile image must be a valid image data URL." });
                }
            }

            var conflict = await db.Users.AnyAsync(
                u => u.Id != user.Id && (u.Username == username || u.Email == email),
                ct);
            if (conflict)
            {
                return Results.Conflict(new { error = "That username or email address is already in use." });
            }

            user.DisplayName = string.IsNullOrEmpty(displayName) ? username : displayName;
            user.Username = username;
            user.Email = email;
            user.Bio = bio;
            user.Timezone = timezone;
            user.AvatarDataUrl = request.AvatarDataUrl;
            user.UpdatedAt = DateTimeOffset.UtcNow;

            await db.SaveChangesAsync(ct);
            return Results.Ok(AuthMappings.ToUserDto(user));
        });

        group.MapPut("/preferences", async (
            UpdatePreferencesRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var user = await db.Users
                .Include(u => u.Preferences)
                .FirstOrDefaultAsync(u => u.Id == userId.Value, ct);
            if (user is null || !user.IsActive) return Results.Unauthorized();

            if (!ValidThemes.Contains(request.Theme)
                || !ValidWeekStarts.Contains(request.WeekStartsOn)
                || !ValidTimeFormats.Contains(request.TimeFormat))
            {
                return Results.BadRequest(new { error = "Invalid preference value." });
            }

            string? normalizedUrl = null;
            if (request.AiInferenceUrl is not null)
            {
                var trimmedUrl = request.AiInferenceUrl.Trim().TrimEnd('/');
                if (trimmedUrl.Length > 0)
                {
                    if (trimmedUrl.Length > 500
                        || !Uri.TryCreate(trimmedUrl, UriKind.Absolute, out var uri)
                        || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                    {
                        return Results.BadRequest(new { error = "Inference URL must be a valid http:// or https:// URL (500 characters max)." });
                    }

                    normalizedUrl = trimmedUrl;
                }
            }

            string? normalizedModel = null;
            if (request.AiModel is not null)
            {
                var trimmedModel = request.AiModel.Trim();
                if (trimmedModel.Length > 120)
                {
                    return Results.BadRequest(new { error = "Model name must be 120 characters or fewer." });
                }

                normalizedModel = trimmedModel.Length > 0 ? trimmedModel : null;
            }

            var prefs = user.Preferences;

            if (request.NotifyIntervalHours is < MinNotifyIntervalHours or > MaxNotifyIntervalHours)
            {
                return Results.BadRequest(new
                {
                    error = $"Notification interval must be between {MinNotifyIntervalHours} and {MaxNotifyIntervalHours} hours."
                });
            }

            if (request.NotifyExamHorizonDays is < MinNotifyHorizonDays or > MaxNotifyHorizonDays
                || request.NotifyDeadlineHorizonDays is < MinNotifyHorizonDays or > MaxNotifyHorizonDays)
            {
                return Results.BadRequest(new
                {
                    error = $"Notification horizon must be between {MinNotifyHorizonDays} and {MaxNotifyHorizonDays} days."
                });
            }

            var windowStart = prefs?.NotifyWindowStart ?? new UserPreferences().NotifyWindowStart;
            if (request.NotifyWindowStart is not null
                && !TryParseNotifyTime(request.NotifyWindowStart, out windowStart))
            {
                return Results.BadRequest(new { error = "Notification window start must be a 24-hour HH:mm time." });
            }

            var windowEnd = prefs?.NotifyWindowEnd ?? new UserPreferences().NotifyWindowEnd;
            if (request.NotifyWindowEnd is not null
                && !TryParseNotifyTime(request.NotifyWindowEnd, out windowEnd))
            {
                return Results.BadRequest(new { error = "Notification window end must be a 24-hour HH:mm time." });
            }

            if (windowStart >= windowEnd)
            {
                return Results.BadRequest(new { error = "Notification window start must be earlier than the end time." });
            }

            if (prefs is null)
            {
                prefs = new UserPreferences { UserId = user.Id };
                db.UserPreferences.Add(prefs);
            }

            prefs.Theme = request.Theme;
            prefs.WeekStartsOn = request.WeekStartsOn;
            prefs.TimeFormat = request.TimeFormat;
            prefs.RequireAgentApproval = request.RequireAgentApproval;
            if (request.DefaultAllowAgentRead.HasValue)
            {
                prefs.DefaultAllowAgentRead = request.DefaultAllowAgentRead.Value;
            }
            prefs.MorningBrief = request.MorningBrief;
            prefs.EventReminders = request.EventReminders;

            if (request.EnablePushNotifications.HasValue)
            {
                prefs.EnablePushNotifications = request.EnablePushNotifications.Value;
            }

            if (request.NotifyExamRisk.HasValue)
            {
                prefs.NotifyExamRisk = request.NotifyExamRisk.Value;
            }

            if (request.NotifyStudyNext.HasValue)
            {
                prefs.NotifyStudyNext = request.NotifyStudyNext.Value;
            }

            if (request.NotifyEmailDigest.HasValue)
            {
                prefs.NotifyEmailDigest = request.NotifyEmailDigest.Value;
            }

            if (request.NotifyProposals.HasValue)
            {
                prefs.NotifyProposals = request.NotifyProposals.Value;
            }

            if (request.NotifyEvents.HasValue)
            {
                prefs.NotifyEvents = request.NotifyEvents.Value;
            }

            if (request.NotifyDeadlines.HasValue)
            {
                prefs.NotifyDeadlines = request.NotifyDeadlines.Value;
            }

            if (request.NotifyIntervalHours.HasValue)
            {
                prefs.NotifyIntervalHours = request.NotifyIntervalHours.Value;
            }

            prefs.NotifyWindowStart = windowStart;
            prefs.NotifyWindowEnd = windowEnd;

            if (request.NotifyExamHorizonDays.HasValue)
            {
                prefs.NotifyExamHorizonDays = request.NotifyExamHorizonDays.Value;
            }

            if (request.NotifyDeadlineHorizonDays.HasValue)
            {
                prefs.NotifyDeadlineHorizonDays = request.NotifyDeadlineHorizonDays.Value;
            }

            if (request.AiInferenceUrl is not null)
            {
                prefs.AiInferenceUrl = normalizedUrl;
            }

            if (request.AiModel is not null)
            {
                prefs.AiModel = normalizedModel;
            }

            if (request.ClearAiApiKey)
            {
                prefs.AiApiKeyEncrypted = null;
            }
            else if (!string.IsNullOrWhiteSpace(request.AiApiKey))
            {
                var trimmedKey = request.AiApiKey.Trim();
                if (trimmedKey.Length > 512)
                {
                    return Results.BadRequest(new { error = "API key must be 512 characters or fewer." });
                }

                prefs.AiApiKeyEncrypted = secretProtector.Protect(trimmedKey);
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(AuthMappings.ToPreferencesDto(prefs));
        });

        group.MapPost("/password", async (
            ChangePasswordRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            IPasswordHasher<User> passwordHasher,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId.Value, ct);
            if (user is null || !user.IsActive) return Results.Unauthorized();

            if (string.IsNullOrEmpty(request.CurrentPassword))
            {
                return Results.BadRequest(new { error = "Current password is required." });
            }

            var verify = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, request.CurrentPassword);
            if (verify == PasswordVerificationResult.Failed)
            {
                return Results.BadRequest(new { error = "Current password is incorrect." });
            }

            var passwordError = TokenCrypto.ValidatePassword(request.NewPassword);
            if (passwordError is not null)
            {
                return Results.BadRequest(new { error = passwordError });
            }

            var now = DateTimeOffset.UtcNow;
            user.PasswordHash = passwordHasher.HashPassword(user, request.NewPassword);
            user.PasswordUpdatedAt = now;
            user.UpdatedAt = now;

            var currentSid = principal.GetSessionId();
            var otherSessions = await db.RefreshSessions
                .Where(s => s.UserId == user.Id && s.RevokedAt == null && (currentSid == null || s.Id != currentSid.Value))
                .ToListAsync(ct);

            foreach (var s in otherSessions)
            {
                s.RevokedAt = now;
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(new { passwordUpdatedAt = user.PasswordUpdatedAt });
        });

        group.MapGet("/sessions", async (ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var currentSid = principal.GetSessionId();
            var now = DateTimeOffset.UtcNow;

            var rows = await db.RefreshSessions
                .Where(s => s.UserId == userId.Value && s.RevokedAt == null)
                .ToListAsync(ct);

            var active = rows
                .Where(s => s.ExpiresAt > now)
                .OrderByDescending(s => s.LastActiveAt)
                .Select(s => new SessionDto(
                    s.Id,
                    s.DeviceLabel,
                    s.IpAddress,
                    s.LastActiveAt,
                    s.ExpiresAt,
                    currentSid is not null && s.Id == currentSid.Value))
                .ToList();

            return Results.Ok(active);
        });

        group.MapDelete("/sessions/{id:guid}", async (Guid id, ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var session = await db.RefreshSessions
                .FirstOrDefaultAsync(s => s.Id == id && s.UserId == userId.Value, ct);

            if (session is null) return Results.NotFound();

            if (session.RevokedAt is null)
            {
                session.RevokedAt = DateTimeOffset.UtcNow;
                await db.SaveChangesAsync(ct);
            }

            return Results.NoContent();
        });

        group.MapPost("/sessions/revoke-others", async (ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var currentSid = principal.GetSessionId();
            var now = DateTimeOffset.UtcNow;

            var others = await db.RefreshSessions
                .Where(s => s.UserId == userId.Value && s.RevokedAt == null && (currentSid == null || s.Id != currentSid.Value))
                .ToListAsync(ct);

            foreach (var s in others)
            {
                s.RevokedAt = now;
            }

            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static bool TryParseNotifyTime(string raw, out TimeOnly time) =>
        TimeOnly.TryParseExact(raw, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out time);
}
