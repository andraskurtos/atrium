using Atrium.Api.Data.Entities;

namespace Atrium.Api.Email;

public readonly record struct EmailDigestWindow(DateTimeOffset StartUtc, DateTimeOffset EndUtc);

/// <summary>
/// Pure schedule/timezone math shared by the digest endpoints and scheduled
/// workers. Kept free of EF/IO so it can be exercised directly in unit tests.
/// </summary>
public static class EmailScheduleCalculator
{
    public static TimeZoneInfo ResolveTimeZone(string? timeZoneId)
    {
        if (string.IsNullOrWhiteSpace(timeZoneId))
        {
            return TimeZoneInfo.Utc;
        }

        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(timeZoneId.Trim());
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.Utc;
        }
        catch (InvalidTimeZoneException)
        {
            return TimeZoneInfo.Utc;
        }
    }

    public static DateOnly ResolveLocalDate(DateTimeOffset utcNow, TimeZoneInfo timeZone)
    {
        var local = TimeZoneInfo.ConvertTime(utcNow, timeZone);
        return DateOnly.FromDateTime(local.DateTime);
    }

    public static EmailDigestWindow ResolveWindow(DateOnly dateKey, int windowDays, TimeZoneInfo timeZone)
    {
        var days = Math.Clamp(
            windowDays,
            EmailConstants.MinImportanceWindowDays,
            EmailConstants.MaxImportanceWindowDays);

        var startDate = dateKey.AddDays(-(days - 1));
        var localStart = startDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        var localEnd = dateKey.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);

        var startUtc = new DateTimeOffset(localStart, timeZone.GetUtcOffset(localStart)).ToUniversalTime();
        var endUtc = new DateTimeOffset(localEnd, timeZone.GetUtcOffset(localEnd)).ToUniversalTime();
        return new EmailDigestWindow(startUtc, endUtc);
    }

    public static bool IsDue(EmailSettings settings, DateTimeOffset nowUtc, TimeZoneInfo timeZone)
    {
        ArgumentNullException.ThrowIfNull(settings);

        return IsScheduleDue(
            settings.DigestEnabled,
            settings.DigestFrequency,
            settings.DigestIntervalHours,
            settings.DigestTime,
            settings.DigestLastRunAt,
            nowUtc,
            timeZone);
    }

    public static bool IsExtractionDue(EmailSettings settings, DateTimeOffset nowUtc, TimeZoneInfo timeZone)
    {
        ArgumentNullException.ThrowIfNull(settings);

        return IsScheduleDue(
            settings.ExtractionEnabled,
            settings.ExtractionFrequency,
            settings.ExtractionIntervalHours,
            settings.ExtractionTime,
            settings.ExtractionLastRunAt,
            nowUtc,
            timeZone);
    }

    private static bool IsScheduleDue(
        bool enabled,
        string frequency,
        int intervalHoursRaw,
        TimeOnly time,
        DateTimeOffset? lastRunAt,
        DateTimeOffset nowUtc,
        TimeZoneInfo timeZone)
    {
        if (!enabled)
        {
            return false;
        }

        if (string.Equals(frequency, EmailConstants.FrequencyEveryNHours, StringComparison.Ordinal))
        {
            if (lastRunAt is null)
            {
                return true;
            }

            var intervalHours = Math.Clamp(
                intervalHoursRaw,
                EmailConstants.MinIntervalHours,
                EmailConstants.MaxIntervalHours);
            return nowUtc - lastRunAt.Value >= TimeSpan.FromHours(intervalHours);
        }

        var localNow = TimeZoneInfo.ConvertTime(nowUtc, timeZone);
        var localTime = TimeOnly.FromDateTime(localNow.DateTime);
        if (localTime < time)
        {
            return false;
        }

        if (lastRunAt is null)
        {
            return true;
        }

        var lastRunLocal = TimeZoneInfo.ConvertTime(lastRunAt.Value, timeZone);
        return DateOnly.FromDateTime(lastRunLocal.DateTime) < DateOnly.FromDateTime(localNow.DateTime);
    }
}
