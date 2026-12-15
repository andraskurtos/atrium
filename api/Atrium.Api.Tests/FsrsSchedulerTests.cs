using Atrium.Api.Learning;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class FsrsSchedulerTests
{
    [Theory]
    [InlineData(0, FsrsRating.Again)]
    [InlineData(59.99, FsrsRating.Again)]
    [InlineData(60, FsrsRating.Hard)]
    [InlineData(79.99, FsrsRating.Hard)]
    [InlineData(80, FsrsRating.Good)]
    [InlineData(94.99, FsrsRating.Good)]
    [InlineData(95, FsrsRating.Easy)]
    [InlineData(100, FsrsRating.Easy)]
    public void MapScoreToRating_MapsUniformFourBandThresholds(decimal scorePercent, FsrsRating expected)
    {
        Assert.Equal(expected, FsrsScheduler.MapScoreToRating(scorePercent));
    }

    [Fact]
    public void FirstReview_InitializesStabilityAndDifficultyFromFsrs5DefaultWeights()
    {
        var now = new DateTimeOffset(2026, 4, 1, 10, 0, 0, TimeSpan.Zero);

        var again = FsrsScheduler.Review(FsrsCardState.New, FsrsRating.Again, now);
        var hard = FsrsScheduler.Review(FsrsCardState.New, FsrsRating.Hard, now);
        var good = FsrsScheduler.Review(FsrsCardState.New, FsrsRating.Good, now);
        var easy = FsrsScheduler.Review(FsrsCardState.New, FsrsRating.Easy, now);

        // FSRS-5 default w[0..3]: 0.40255, 1.18385, 3.173, 15.69105
        Assert.Equal(0.40255, again.State.Stability, precision: 4);
        Assert.Equal(1.18385, hard.State.Stability, precision: 4);
        Assert.Equal(3.173, good.State.Stability, precision: 4);
        Assert.Equal(15.69105, easy.State.Stability, precision: 4);

        // Higher rating => lower difficulty
        Assert.True(again.State.Difficulty > hard.State.Difficulty);
        Assert.True(hard.State.Difficulty > good.State.Difficulty);
        Assert.True(good.State.Difficulty > easy.State.Difficulty);
        Assert.InRange(easy.State.Difficulty, 1.0, 10.0);
        Assert.InRange(again.State.Difficulty, 1.0, 10.0);

        Assert.Equal(1, good.State.Reps);
        Assert.Equal(0, good.State.Lapses);
        Assert.Equal(1, again.State.Lapses);
        Assert.Equal(now, good.State.LastReviewAt);
        Assert.True(good.ScheduledDays >= 1.0);
        Assert.True(easy.ScheduledDays > good.ScheduledDays);
    }

    [Fact]
    public void RetrievabilityCurve_StartsAt100PercentAndEquals90PercentAtOneStability()
    {
        const double stability = 10.0;

        Assert.Equal(100.00m, FsrsScheduler.ComputeRetrievabilityPercent(stability, elapsedDays: 0));
        Assert.Equal(90.00m, FsrsScheduler.ComputeRetrievabilityPercent(stability, elapsedDays: stability));

        var atHalf = FsrsScheduler.ComputeRetrievabilityPercent(stability, elapsedDays: 5.0);
        var atDouble = FsrsScheduler.ComputeRetrievabilityPercent(stability, elapsedDays: 20.0);
        Assert.True(atHalf > 90.00m && atHalf < 100.00m);
        Assert.True(atDouble < 90.00m && atDouble > 0m);
    }

    [Fact]
    public void NextInterval_MatchesTargetRetentionOnRetrievabilityCurve()
    {
        const double stability = 12.5;

        var intervalAt90 = FsrsScheduler.NextIntervalDays(stability, desiredRetention: 0.90);
        var intervalAt80 = FsrsScheduler.NextIntervalDays(stability, desiredRetention: 0.80);

        // At R=0.90, interval equals stability
        Assert.Equal(stability, intervalAt90, precision: 4);
        // Lower desired retention allows a longer interval
        Assert.True(intervalAt80 > intervalAt90);

        // Evaluating retrievability at intervalAt80 yields ~80%
        var rAtInterval = FsrsScheduler.ComputeRetrievability(stability, intervalAt80);
        Assert.Equal(0.80, rAtInterval, precision: 4);
    }

    [Fact]
    public void SameDayReview_AppliesShortTermStabilityUpdate()
    {
        var t0 = new DateTimeOffset(2026, 4, 1, 10, 0, 0, TimeSpan.Zero);
        var first = FsrsScheduler.Review(FsrsCardState.New, FsrsRating.Good, t0);

        // Same-day review 2 hours later (elapsedDays < 1)
        var t1 = t0.AddHours(2);
        var secondGood = FsrsScheduler.Review(first.State, FsrsRating.Good, t1);
        var secondAgain = FsrsScheduler.Review(first.State, FsrsRating.Again, t1);

        Assert.True(secondGood.State.Stability > first.State.Stability);
        Assert.True(secondAgain.State.Stability < first.State.Stability);
        Assert.Equal(2, secondGood.State.Reps);
        Assert.Equal(1, secondAgain.State.Lapses);
    }

    [Fact]
    public void MultiDayRecallAndLapse_IncreaseOrDecreaseStabilityAppropriately()
    {
        var t0 = new DateTimeOffset(2026, 4, 1, 10, 0, 0, TimeSpan.Zero);
        var first = FsrsScheduler.Review(FsrsCardState.New, FsrsRating.Good, t0);

        var t1 = t0.AddDays(3);
        var recalled = FsrsScheduler.Review(first.State, FsrsRating.Good, t1);
        var lapsed = FsrsScheduler.Review(first.State, FsrsRating.Again, t1);

        Assert.True(recalled.State.Stability > first.State.Stability * 2.0);
        Assert.Equal(FsrsCardStatus.Review, recalled.State.Status);

        Assert.True(lapsed.State.Stability < first.State.Stability);
        Assert.Equal(FsrsCardStatus.Relearning, lapsed.State.Status);
        Assert.Equal(1, lapsed.State.Lapses);
    }

    [Fact]
    public void SeedFromLegacySm2_MapsIntervalAndEaseNonDestructively()
    {
        var seededEasy = FsrsScheduler.SeedFromLegacySm2(intervalDays: 14m, easeFactor: 2.60m);
        var seededHard = FsrsScheduler.SeedFromLegacySm2(intervalDays: 2m, easeFactor: 1.50m);

        Assert.Equal(14.0, seededEasy.Stability, precision: 4);
        Assert.Equal(2.0, seededHard.Stability, precision: 4);
        Assert.True(seededHard.Difficulty > seededEasy.Difficulty);
        Assert.InRange(seededEasy.Difficulty, 1.0, 10.0);
        Assert.InRange(seededHard.Difficulty, 1.0, 10.0);
    }
}
