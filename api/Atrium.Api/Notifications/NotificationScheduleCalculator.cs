namespace Atrium.Api.Notifications;

/// <summary>
/// One schedule slot for a user's Notification Schedule: the local date/time at
/// which the slot starts, and that local time converted to UTC.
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
    public const int MinIntervalHours = NotificationLimits.MinIntervalHours;
    public const int MaxIntervalHours = NotificationLimits.MaxIntervalHours;

    /// <summary>
    /// Fixed local anchor so multi-day cadences (48h, 168h, …) keep a stable phase
    /// across calls and days instead of resetting at each local midnight.
    /// </summary>
    private static readonly DateTime ScheduleAnchorLocal = new(2000, 1, 1, 0, 0, 0, DateTimeKind.Unspecified);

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
    /// Ticks step continuously by <paramref name="intervalHours"/> from the previous
    /// tick; when the next tick's local time-of-day falls outside the window it snaps
    /// to the next <paramref name="windowStart"/>, so intervals wider than the daily
    /// window (24/48/168h) keep their multi-day cadence rather than collapsing to a
    /// single daily tick.
    /// </summary>
    public static NotificationScheduleTick? ResolveActiveTick(
        DateTimeOffset nowUtc,
        TimeZoneInfo timeZone,
        int intervalHours,
        TimeOnly windowStart,
        TimeOnly windowEnd)
    {
        ArgumentNullException.ThrowIfNull(timeZone);

        var start = windowStart.ToTimeSpan();
        var end = windowEnd.ToTimeSpan();
        if (start >= end)
        {
            return null;
        }

        var localNow = TimeZoneInfo.ConvertTime(nowUtc, timeZone);
        var localTime = TimeOnly.FromDateTime(localNow.DateTime);
        if (localTime < windowStart || localTime > windowEnd)
        {
            return null;
        }

        var interval = TimeSpan.FromHours(Math.Clamp(intervalHours, MinIntervalHours, MaxIntervalHours));
        var localNowDateTime = DateTime.SpecifyKind(localNow.DateTime, DateTimeKind.Unspecified);

        var current = ScheduleAnchorLocal + start;
        while (true)
        {
            var next = AdvanceTick(current, interval, start, end);
            if (next > localNowDateTime)
            {
                break;
            }

            current = next;
        }

        if (current > localNowDateTime)
        {
            return null;
        }

        var tickDate = DateOnly.FromDateTime(current);
        var tickTime = TimeOnly.FromDateTime(current);
        var localTickDateTime = tickDate.ToDateTime(tickTime, DateTimeKind.Unspecified);
        var scheduledUtc = new DateTimeOffset(localTickDateTime, timeZone.GetUtcOffset(localTickDateTime))
            .ToUniversalTime();
        return new NotificationScheduleTick(tickDate, tickTime, scheduledUtc);
    }

    private static DateTime AdvanceTick(
        DateTime current,
        TimeSpan interval,
        TimeSpan windowStart,
        TimeSpan windowEnd)
    {
        var next = current + interval;
        var timeOfDay = next.TimeOfDay;
        if (timeOfDay >= windowStart && timeOfDay <= windowEnd)
        {
            return next;
        }

        // Snap outside-window ticks to the next window start. A tick after windowEnd
        // waits until the following day; a tick before windowStart uses that same day.
        var nextDate = next.Date;
        if (timeOfDay > windowEnd)
        {
            nextDate = nextDate.AddDays(1);
        }

        return nextDate + windowStart;
    }
}
