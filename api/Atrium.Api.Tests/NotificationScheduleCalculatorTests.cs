using Atrium.Api.Notifications;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class NotificationScheduleCalculatorTests
{
    private static readonly TimeZoneInfo Utc = TimeZoneInfo.Utc;
    private static readonly TimeZoneInfo Budapest = TimeZoneInfo.FindSystemTimeZoneById("Europe/Budapest");

    [Fact]
    public void GetDailyTickTimes_Default24hWindow_ProducesSingleMorningTick()
    {
        var ticks = NotificationScheduleCalculator.GetDailyTickTimes(24, new TimeOnly(8, 0), new TimeOnly(22, 0));

        Assert.Equal([new TimeOnly(8, 0)], ticks);
    }

    [Fact]
    public void GetDailyTickTimes_StartsAtWindowStart_AndStepsByInterval()
    {
        var ticks = NotificationScheduleCalculator.GetDailyTickTimes(6, new TimeOnly(8, 0), new TimeOnly(22, 0));

        Assert.Equal([new TimeOnly(8, 0), new TimeOnly(14, 0), new TimeOnly(20, 0)], ticks);
    }

    [Fact]
    public void GetDailyTickTimes_IncludesWindowEnd_WhenIntervalLandsExactlyOnIt()
    {
        var ticks = NotificationScheduleCalculator.GetDailyTickTimes(7, new TimeOnly(8, 0), new TimeOnly(22, 0));

        Assert.Equal([new TimeOnly(8, 0), new TimeOnly(15, 0), new TimeOnly(22, 0)], ticks);
    }

    [Fact]
    public void GetDailyTickTimes_DoesNotExceedWindowEnd()
    {
        var ticks = NotificationScheduleCalculator.GetDailyTickTimes(5, new TimeOnly(8, 0), new TimeOnly(21, 0));

        Assert.Equal([new TimeOnly(8, 0), new TimeOnly(13, 0), new TimeOnly(18, 0)], ticks);
    }

    [Fact]
    public void GetDailyTickTimes_ReturnsEmptyForInvertedOrZeroWidthWindow()
    {
        Assert.Empty(NotificationScheduleCalculator.GetDailyTickTimes(6, new TimeOnly(22, 0), new TimeOnly(8, 0)));
        Assert.Empty(NotificationScheduleCalculator.GetDailyTickTimes(6, new TimeOnly(8, 0), new TimeOnly(8, 0)));
    }

    [Fact]
    public void GetDailyTickTimes_ClampsNonPositiveIntervalToOneHour()
    {
        var ticks = NotificationScheduleCalculator.GetDailyTickTimes(0, new TimeOnly(8, 0), new TimeOnly(10, 0));

        Assert.Equal([new TimeOnly(8, 0), new TimeOnly(9, 0), new TimeOnly(10, 0)], ticks);
    }

    [Fact]
    public void ResolveActiveTick_IsNullOutsideWindow_AndInclusiveAtBothBoundaries()
    {
        var start = new TimeOnly(8, 0);
        var end = new TimeOnly(22, 0);

        Assert.Null(NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 7, 59, 59, TimeSpan.Zero), Utc, 24, start, end));
        Assert.NotNull(NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 8, 0, 0, TimeSpan.Zero), Utc, 24, start, end));
        Assert.NotNull(NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 22, 0, 0, TimeSpan.Zero), Utc, 24, start, end));
        Assert.Null(NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 22, 0, 1, TimeSpan.Zero), Utc, 24, start, end));
    }

    [Fact]
    public void ResolveActiveTick_MapsTimeToMostRecentTickSlot()
    {
        var start = new TimeOnly(8, 0);
        var end = new TimeOnly(22, 0);

        static TimeOnly Slot(DateTimeOffset now) =>
            NotificationScheduleCalculator
                .ResolveActiveTick(now, Utc, 6, new TimeOnly(8, 0), new TimeOnly(22, 0))!
                .Value.LocalTime;

        // 6h ticks: 08:00, 14:00, 20:00
        Assert.Equal(new TimeOnly(8, 0), Slot(new DateTimeOffset(2026, 5, 10, 8, 0, 0, TimeSpan.Zero)));
        Assert.Equal(new TimeOnly(8, 0), Slot(new DateTimeOffset(2026, 5, 10, 13, 59, 0, TimeSpan.Zero)));
        Assert.Equal(new TimeOnly(14, 0), Slot(new DateTimeOffset(2026, 5, 10, 14, 0, 0, TimeSpan.Zero)));
        Assert.Equal(new TimeOnly(14, 0), Slot(new DateTimeOffset(2026, 5, 10, 19, 59, 0, TimeSpan.Zero)));
        Assert.Equal(new TimeOnly(20, 0), Slot(new DateTimeOffset(2026, 5, 10, 20, 0, 0, TimeSpan.Zero)));
        Assert.Equal(new TimeOnly(20, 0), Slot(new DateTimeOffset(2026, 5, 10, 22, 0, 0, TimeSpan.Zero)));

        var tick = NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 14, 30, 0, TimeSpan.Zero), Utc, 6, start, end);
        Assert.NotNull(tick);
        Assert.Equal(new DateOnly(2026, 5, 10), tick.Value.LocalDate);
        Assert.Equal(new DateTimeOffset(2026, 5, 10, 14, 0, 0, TimeSpan.Zero), tick.Value.ScheduledForUtc);
        Assert.Equal("2026-05-10T14:00", tick.Value.SlotKey);
    }

    [Fact]
    public void ResolveActiveTick_TreatsWindowEndAsInclusiveTickWhenItAligns()
    {
        var tick = NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 16, 0, 0, TimeSpan.Zero),
            Utc,
            8,
            new TimeOnly(8, 0),
            new TimeOnly(16, 0));

        Assert.NotNull(tick);
        Assert.Equal(new TimeOnly(16, 0), tick.Value.LocalTime);
    }

    [Fact]
    public void ResolveActiveTick_UsesUserTimeZone_AndConvertsSlotToUtc()
    {
        // Budapest is UTC+2 in May. 05:30Z == 07:30 local (before window), 06:00Z == 08:00 local.
        Assert.Null(NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 5, 30, 0, TimeSpan.Zero),
            Budapest,
            24,
            new TimeOnly(8, 0),
            new TimeOnly(22, 0)));

        var tick = NotificationScheduleCalculator.ResolveActiveTick(
            new DateTimeOffset(2026, 5, 10, 6, 30, 0, TimeSpan.Zero),
            Budapest,
            24,
            new TimeOnly(8, 0),
            new TimeOnly(22, 0));

        Assert.NotNull(tick);
        Assert.Equal(new DateOnly(2026, 5, 10), tick.Value.LocalDate);
        Assert.Equal(new TimeOnly(8, 0), tick.Value.LocalTime);
        Assert.Equal(new DateTimeOffset(2026, 5, 10, 6, 0, 0, TimeSpan.Zero), tick.Value.ScheduledForUtc);
        Assert.Equal("2026-05-10T08:00", tick.Value.SlotKey);
    }

    private static List<(DateOnly Date, TimeOnly Time)> DistinctTicksInWindow(
        TimeZoneInfo timeZone,
        int intervalHours,
        TimeOnly start,
        TimeOnly end,
        DateOnly fromDate,
        int days)
    {
        var ticks = new List<(DateOnly Date, TimeOnly Time)>();
        for (var day = 0; day < days; day++)
        {
            var date = fromDate.AddDays(day);
            for (var hour = start.Hour; hour <= end.Hour; hour++)
            {
                var now = new DateTimeOffset(date.Year, date.Month, date.Day, hour, 0, 0, TimeSpan.Zero);
                var tick = NotificationScheduleCalculator.ResolveActiveTick(
                    now,
                    timeZone,
                    intervalHours,
                    start,
                    end);
                if (tick is null)
                {
                    continue;
                }

                var key = (tick.Value.LocalDate, tick.Value.LocalTime);
                if (ticks.Count == 0 || ticks[^1] != key)
                {
                    ticks.Add(key);
                }
            }
        }

        return ticks;
    }

    [Fact]
    public void ResolveActiveTick_24hInterval_KeepsDailyCadence()
    {
        var ticks = DistinctTicksInWindow(
            Utc,
            24,
            new TimeOnly(8, 0),
            new TimeOnly(22, 0),
            new DateOnly(2026, 5, 10),
            5);

        Assert.Equal(5, ticks.Count);
        for (var i = 1; i < ticks.Count; i++)
        {
            Assert.Equal(1, ticks[i].Date.DayNumber - ticks[i - 1].Date.DayNumber);
        }
        Assert.All(ticks, t => Assert.Equal(new TimeOnly(8, 0), t.Time));
    }

    [Fact]
    public void ResolveActiveTick_48hInterval_FiresEveryOtherDayAtWindowStart()
    {
        var ticks = DistinctTicksInWindow(
            Utc,
            48,
            new TimeOnly(8, 0),
            new TimeOnly(22, 0),
            new DateOnly(2026, 5, 10),
            10);

        Assert.True(ticks.Count >= 4, $"expected multiple 48h ticks, got {ticks.Count}");
        for (var i = 1; i < ticks.Count; i++)
        {
            Assert.Equal(2, ticks[i].Date.DayNumber - ticks[i - 1].Date.DayNumber);
        }
        Assert.All(ticks, t => Assert.Equal(new TimeOnly(8, 0), t.Time));
    }

    [Fact]
    public void ResolveActiveTick_168hInterval_FiresWeeklyAtWindowStart()
    {
        var ticks = DistinctTicksInWindow(
            Utc,
            168,
            new TimeOnly(8, 0),
            new TimeOnly(22, 0),
            new DateOnly(2026, 5, 10),
            24);

        Assert.True(ticks.Count >= 3, $"expected multiple weekly ticks, got {ticks.Count}");
        for (var i = 1; i < ticks.Count; i++)
        {
            Assert.Equal(7, ticks[i].Date.DayNumber - ticks[i - 1].Date.DayNumber);
        }
        Assert.All(ticks, t => Assert.Equal(new TimeOnly(8, 0), t.Time));
    }

    [Fact]
    public void ResolveActiveTick_MultiDayStep_SnapsOutsideWindowTimesToNextWindowStart()
    {
        var start = new TimeOnly(8, 0);
        var end = new TimeOnly(22, 0);
        var ticks = DistinctTicksInWindow(
            Utc,
            30,
            start,
            end,
            new DateOnly(2026, 5, 1),
            15);

        Assert.True(ticks.Count >= 4, $"expected multiple 30h ticks, got {ticks.Count}");
        Assert.All(ticks, t => Assert.InRange(t.Time, start, end));
        for (var i = 1; i < ticks.Count; i++)
        {
            var previous = ticks[i - 1].Date.ToDateTime(ticks[i - 1].Time);
            var current = ticks[i].Date.ToDateTime(ticks[i].Time);
            var delta = current - previous;
            Assert.True(
                delta == TimeSpan.FromHours(30)
                    || (ticks[i].Time == start && delta >= TimeSpan.FromHours(30) && delta < TimeSpan.FromHours(54)),
                $"unexpected 30h step from {previous:O} to {current:O}");
        }
    }
}
