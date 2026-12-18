namespace Atrium.Api.Notifications;

/// <summary>
/// One schedule slot for a user's Notification Schedule: the daily local time
/// at which the slot starts, and that local time converted to UTC.
/// </summary>
public readonly record struct NotificationScheduleTick(
    DateOnly LocalDate,
    TimeOnly LocalTime,
    DateTimeOffset ScheduledForUtc)
{
    /// <summary>Stable per-day slot identifier used inside notification dedup keys.</summary>
    public string SlotKey => $"{LocalDate:yyyy-MM-dd}T{LocalTime:HH\\:mm}";
}

/// <summary>
/// Pure schedule math for the recurring Notification Schedule ("every
/// <c>interval</c> hours within the <c>[windowStart, windowEnd]</c> local-time
/// window"), kept free of EF/IO so it can be exercised directly in unit tests.
/// </summary>
public static class NotificationScheduleCalculator
{
    public const int MinIntervalHours = 1;
    public const int MaxIntervalHours = 168;

    /// <summary>
    /// Daily local tick times: the first tick is always at <paramref name="windowStart"/>,
    /// then every <paramref name="intervalHours"/> while still within the window.
    /// Both window boundaries are inclusive, so a tick landing exactly on
    /// <paramref name="windowEnd"/> is kept. Inverted or zero-width windows yield no ticks.
    /// </summary>
    public static IReadOnlyList<TimeOnly> GetDailyTickTimes(
        int intervalHours,
        TimeOnly windowStart,
        TimeOnly windowEnd)
    {
        var start = windowStart.ToTimeSpan();
        var end = windowEnd.ToTimeSpan();
        if (start >= end)
        {
            return [];
        }

        var interval = Math.Clamp(intervalHours, MinIntervalHours, MaxIntervalHours);
        var step = TimeSpan.FromHours(interval);
        var ticks = new List<TimeOnly>();
        for (var current = start; current <= end; current += step)
        {
            ticks.Add(TimeOnly.FromTimeSpan(current));
        }

        return ticks;
    }

    /// <summary>
    /// Resolves the schedule tick slot that is currently active for the user at
    /// <paramref name="nowUtc"/>: the latest tick at or before the local wall-clock
    /// time, provided local time is inside the inclusive window. Returns null
    /// outside the window (or for an invalid window).
    /// </summary>
    public static NotificationScheduleTick? ResolveActiveTick(
        DateTimeOffset nowUtc,
        TimeZoneInfo timeZone,
        int intervalHours,
        TimeOnly windowStart,
        TimeOnly windowEnd)
    {
        ArgumentNullException.ThrowIfNull(timeZone);

        var localNow = TimeZoneInfo.ConvertTime(nowUtc, timeZone);
        var localDate = DateOnly.FromDateTime(localNow.DateTime);
        var localTime = TimeOnly.FromDateTime(localNow.DateTime);
        if (localTime < windowStart || localTime > windowEnd)
        {
            return null;
        }

        var ticks = GetDailyTickTimes(intervalHours, windowStart, windowEnd);
        if (ticks.Count == 0)
        {
            return null;
        }

        var activeTick = ticks[0];
        foreach (var tick in ticks)
        {
            if (tick > localTime)
            {
                break;
            }

            activeTick = tick;
        }

        var localDateTime = localDate.ToDateTime(activeTick, DateTimeKind.Unspecified);
        var scheduledUtc = new DateTimeOffset(localDateTime, timeZone.GetUtcOffset(localDateTime))
            .ToUniversalTime();
        return new NotificationScheduleTick(localDate, activeTick, scheduledUtc);
    }
}
