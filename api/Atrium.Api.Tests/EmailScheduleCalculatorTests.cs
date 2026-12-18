using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class EmailScheduleCalculatorTests
{
    private static readonly TimeZoneInfo Utc = TimeZoneInfo.Utc;
    private static readonly TimeZoneInfo Budapest = TimeZoneInfo.FindSystemTimeZoneById("Europe/Budapest");

    private static EmailSettings Settings(
        bool enabled = true,
        string frequency = EmailConstants.FrequencyDaily,
        int intervalHours = 6,
        TimeOnly? time = null,
        DateTimeOffset? lastRunAt = null) =>
        new()
        {
            Id = Guid.NewGuid(),
            UserId = Guid.NewGuid(),
            DigestEnabled = enabled,
            DigestFrequency = frequency,
            DigestIntervalHours = intervalHours,
            DigestTime = time ?? new TimeOnly(7, 0),
            DigestLastRunAt = lastRunAt,
        };

    private static EmailSettings ExtractionSettings(
        bool enabled = true,
        string frequency = EmailConstants.FrequencyDaily,
        int intervalHours = 6,
        TimeOnly? time = null,
        DateTimeOffset? lastRunAt = null) =>
        new()
        {
            Id = Guid.NewGuid(),
            UserId = Guid.NewGuid(),
            ExtractionEnabled = enabled,
            ExtractionFrequency = frequency,
            ExtractionIntervalHours = intervalHours,
            ExtractionTime = time ?? new TimeOnly(7, 30),
            ExtractionLastRunAt = lastRunAt,
        };

    [Fact]
    public void ResolveWindow_ComputesUtcBoundsForTimezoneAndWindowDays()
    {
        var utcWindow = EmailScheduleCalculator.ResolveWindow(new DateOnly(2026, 12, 18), 1, Utc);
        Assert.Equal(new DateTimeOffset(2026, 12, 18, 0, 0, 0, TimeSpan.Zero), utcWindow.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 12, 19, 0, 0, 0, TimeSpan.Zero), utcWindow.EndUtc);

        var tzWindow = EmailScheduleCalculator.ResolveWindow(new DateOnly(2026, 12, 18), 2, Budapest);
        Assert.Equal(new DateTimeOffset(2026, 12, 16, 23, 0, 0, TimeSpan.Zero), tzWindow.StartUtc);
        Assert.Equal(new DateTimeOffset(2026, 12, 18, 23, 0, 0, TimeSpan.Zero), tzWindow.EndUtc);
    }

    [Fact]
    public void ResolveLocalDate_RollsOverAtTimezoneMidnight()
    {
        Assert.Equal(
            new DateOnly(2026, 12, 18),
            EmailScheduleCalculator.ResolveLocalDate(new DateTimeOffset(2026, 12, 18, 22, 30, 0, TimeSpan.Zero), Budapest));
        Assert.Equal(
            new DateOnly(2026, 12, 19),
            EmailScheduleCalculator.ResolveLocalDate(new DateTimeOffset(2026, 12, 18, 23, 30, 0, TimeSpan.Zero), Budapest));
    }

    [Fact]
    public void IsDue_Daily_RespectsLocalTimeAndAlreadyRanToday()
    {
        var beforeTime = new DateTimeOffset(2026, 12, 18, 6, 59, 0, TimeSpan.Zero);
        var atTime = new DateTimeOffset(2026, 12, 18, 7, 0, 0, TimeSpan.Zero);
        Assert.False(EmailScheduleCalculator.IsDue(Settings(), beforeTime, Utc));
        Assert.True(EmailScheduleCalculator.IsDue(Settings(), atTime, Utc));

        var ranToday = Settings(lastRunAt: new DateTimeOffset(2026, 12, 18, 7, 5, 0, TimeSpan.Zero));
        Assert.False(EmailScheduleCalculator.IsDue(ranToday, new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero), Utc));
        Assert.False(EmailScheduleCalculator.IsDue(ranToday, new DateTimeOffset(2026, 12, 19, 6, 59, 0, TimeSpan.Zero), Utc));
        Assert.True(EmailScheduleCalculator.IsDue(ranToday, new DateTimeOffset(2026, 12, 19, 7, 0, 0, TimeSpan.Zero), Utc));

        Assert.False(EmailScheduleCalculator.IsDue(Settings(enabled: false), atTime, Utc));
    }

    [Fact]
    public void IsDue_Daily_UsesUserTimezoneForTimeOfDay()
    {
        // 05:30Z == 06:30 CET; 06:00Z == 07:00 CET.
        Assert.False(EmailScheduleCalculator.IsDue(
            Settings(time: new TimeOnly(7, 0)),
            new DateTimeOffset(2026, 12, 18, 5, 30, 0, TimeSpan.Zero),
            Budapest));
        Assert.True(EmailScheduleCalculator.IsDue(
            Settings(time: new TimeOnly(7, 0)),
            new DateTimeOffset(2026, 12, 18, 6, 0, 0, TimeSpan.Zero),
            Budapest));
    }

    [Fact]
    public void IsDue_EveryNHours_RespectsIntervalFromLastRun()
    {
        var now = new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero);
        Assert.True(EmailScheduleCalculator.IsDue(
            Settings(frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6),
            now,
            Utc));

        Assert.False(EmailScheduleCalculator.IsDue(
            Settings(frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6, lastRunAt: now.AddHours(-5).AddMinutes(-59)),
            now,
            Utc));
        Assert.True(EmailScheduleCalculator.IsDue(
            Settings(frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6, lastRunAt: now.AddHours(-6)),
            now,
            Utc));
        Assert.False(EmailScheduleCalculator.IsDue(
            Settings(enabled: false, frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6),
            now,
            Utc));
    }

    [Fact]
    public void IsExtractionDue_Daily_RespectsEnabledLocalTimeAndAlreadyRanToday()
    {
        var beforeTime = new DateTimeOffset(2026, 12, 18, 7, 29, 0, TimeSpan.Zero);
        var atTime = new DateTimeOffset(2026, 12, 18, 7, 30, 0, TimeSpan.Zero);
        Assert.False(EmailScheduleCalculator.IsExtractionDue(ExtractionSettings(), beforeTime, Utc));
        Assert.True(EmailScheduleCalculator.IsExtractionDue(ExtractionSettings(), atTime, Utc));

        var ranToday = ExtractionSettings(lastRunAt: new DateTimeOffset(2026, 12, 18, 7, 35, 0, TimeSpan.Zero));
        Assert.False(EmailScheduleCalculator.IsExtractionDue(ranToday, new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero), Utc));
        Assert.True(EmailScheduleCalculator.IsExtractionDue(ranToday, new DateTimeOffset(2026, 12, 19, 7, 30, 0, TimeSpan.Zero), Utc));

        Assert.False(EmailScheduleCalculator.IsExtractionDue(ExtractionSettings(enabled: false), atTime, Utc));
    }

    [Fact]
    public void IsExtractionDue_EveryNHours_RespectsIntervalAndTimezone()
    {
        var now = new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero);
        Assert.True(EmailScheduleCalculator.IsExtractionDue(
            ExtractionSettings(frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6),
            now,
            Utc));
        Assert.False(EmailScheduleCalculator.IsExtractionDue(
            ExtractionSettings(frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6, lastRunAt: now.AddHours(-6).AddMinutes(1)),
            now,
            Utc));
        Assert.True(EmailScheduleCalculator.IsExtractionDue(
            ExtractionSettings(frequency: EmailConstants.FrequencyEveryNHours, intervalHours: 6, lastRunAt: now.AddHours(-6)),
            now,
            Utc));

        // 06:00Z == 07:00 CET; 07:30 local requires 06:30Z.
        Assert.False(EmailScheduleCalculator.IsExtractionDue(
            ExtractionSettings(time: new TimeOnly(7, 30)),
            new DateTimeOffset(2026, 12, 18, 6, 29, 0, TimeSpan.Zero),
            Budapest));
        Assert.True(EmailScheduleCalculator.IsExtractionDue(
            ExtractionSettings(time: new TimeOnly(7, 30)),
            new DateTimeOffset(2026, 12, 18, 6, 30, 0, TimeSpan.Zero),
            Budapest));
    }

    [Fact]
    public void ResolveTimeZone_FallsBackToUtcForUnknownOrBlankIds()
    {
        Assert.Equal(TimeSpan.Zero, EmailScheduleCalculator.ResolveTimeZone("Not/AZone").BaseUtcOffset);
        Assert.Equal(TimeSpan.Zero, EmailScheduleCalculator.ResolveTimeZone(null).BaseUtcOffset);
        Assert.Equal(TimeSpan.Zero, EmailScheduleCalculator.ResolveTimeZone("").BaseUtcOffset);
    }
}
