using Atrium.Api.Data.Entities;

namespace Atrium.Api.Learning;

public enum FsrsRating
{
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

public static class FsrsCardStatus
{
    public const string New = "new";
    public const string Learning = "learning";
    public const string Review = "review";
    public const string Relearning = "relearning";
}

public sealed record FsrsCardState(
    double Stability,
    double Difficulty,
    string Status,
    int Reps,
    int Lapses,
    DateTimeOffset? LastReviewAt)
{
    public static readonly FsrsCardState New = new(0d, 0d, FsrsCardStatus.New, 0, 0, null);
}

public sealed record FsrsReviewResult(
    FsrsCardState State,
    double ElapsedDays,
    double ScheduledDays,
    DateTimeOffset NextReviewAt,
    double StabilityBefore,
    double DifficultyBefore);

/// <summary>
/// Pure-C# FSRS-5 spaced repetition scheduler using the 19 standard default weights.
/// </summary>
public static class FsrsScheduler
{
    public const double DefaultDesiredRetention = 0.90;
    public const double MinStability = 0.1;
    public const double MaxIntervalDays = 3650.0;

    private const double Decay = -0.5;
    private const double Factor = 19.0 / 81.0;

    // Standard FSRS-5 19 default weights (w[0..18]).
    private static readonly double[] W =
    [
        0.40255,   // w[0]: initial stability for Again
        1.18385,   // w[1]: initial stability for Hard
        3.173,     // w[2]: initial stability for Good
        15.69105,  // w[3]: initial stability for Easy
        7.1949,    // w[4]: initial difficulty baseline
        0.5345,    // w[5]: initial difficulty slope
        1.4604,    // w[6]: difficulty delta scale
        0.0046,    // w[7]: mean reversion weight
        1.54575,   // w[8]: recall stability gain
        0.1192,    // w[9]: recall stability decay exponent
        1.01925,   // w[10]: retrievability sensitivity on recall
        1.9395,    // w[11]: lapse stability factor
        0.11,      // w[12]: lapse difficulty exponent
        0.29605,   // w[13]: lapse stability exponent
        2.2698,    // w[14]: lapse retrievability sensitivity
        0.2315,    // w[15]: hard penalty
        2.9898,    // w[16]: easy bonus
        0.51655,   // w[17]: same-day short-term stability scale
        0.6621,    // w[18]: same-day short-term stability offset
    ];

    public static FsrsRating MapScoreToRating(decimal scorePercent) => scorePercent switch
    {
        < 60m => FsrsRating.Again,
        < 80m => FsrsRating.Hard,
        < 95m => FsrsRating.Good,
        _ => FsrsRating.Easy,
    };

    public static double ComputeRetrievability(double stability, double elapsedDays)
    {
        if (stability <= 0d)
        {
            return 0d;
        }

        if (elapsedDays <= 0d)
        {
            return 1d;
        }

        var r = Math.Pow(1.0 + Factor * elapsedDays / stability, Decay);
        return Math.Clamp(r, 0d, 1d);
    }

    public static decimal ComputeRetrievabilityPercent(double stability, double elapsedDays)
    {
        var r = ComputeRetrievability(stability, elapsedDays);
        return Math.Round((decimal)(r * 100.0), 2, MidpointRounding.AwayFromZero);
    }

    public static decimal ComputeCurrentMasteryPercent(
        double stability,
        DateTimeOffset? lastReviewAt,
        DateTimeOffset now)
    {
        if (stability <= 0d || !lastReviewAt.HasValue)
        {
            return 0m;
        }

        var elapsedDays = Math.Max(0d, (now - lastReviewAt.Value).TotalDays);
        return ComputeRetrievabilityPercent(stability, elapsedDays);
    }

    public static bool IsAssessed(TopicMasteryState? state) =>
        state is not null && (state.AttemptCount > 0 || state.LastAssessedAt.HasValue);

    public static decimal ComputeMasteryPercent(TopicMasteryState? state, DateTimeOffset asOf)
    {
        if (!IsAssessed(state))
        {
            return 0m;
        }

        var lastReviewAt = state!.FsrsLastReviewAt ?? state.LastAssessedAt;
        if (!lastReviewAt.HasValue)
        {
            return 0m;
        }

        var stability = state.FsrsStability;
        if (stability <= 0d)
        {
            stability = SeedFromLegacySm2(state.IntervalDays, state.EaseFactor).Stability;
        }

        return ComputeCurrentMasteryPercent(stability, lastReviewAt, asOf);
    }

    public static double NextIntervalDays(double stability, double desiredRetention = DefaultDesiredRetention)
    {
        var retention = Math.Clamp(desiredRetention, 0.50, 0.99);
        if (stability <= 0d)
        {
            return 1.0;
        }

        var raw = (stability / Factor) * (Math.Pow(retention, 1.0 / Decay) - 1.0);
        return Math.Clamp(raw, 1.0, MaxIntervalDays);
    }

    public static (double Stability, double Difficulty) SeedFromLegacySm2(decimal intervalDays, decimal easeFactor)
    {
        var stability = intervalDays > 0m
            ? Math.Max(0.4, (double)intervalDays)
            : W[0];

        var clampedEase = Math.Clamp((double)easeFactor, 1.3, 2.8);
        var normalized = (clampedEase - 1.3) / (2.8 - 1.3);
        var difficulty = Math.Clamp(10.0 - normalized * 8.0, 1.0, 10.0);

        return (Math.Round(stability, 4), Math.Round(difficulty, 4));
    }

    public static FsrsReviewResult Review(
        FsrsCardState current,
        FsrsRating rating,
        DateTimeOffset now,
        double desiredRetention = DefaultDesiredRetention)
    {
        ArgumentNullException.ThrowIfNull(current);

        var grade = (int)rating;
        var isFirstReview = current.Reps == 0 || current.Stability <= 0d || !current.LastReviewAt.HasValue;

        var stabilityBefore = current.Stability;
        var difficultyBefore = current.Difficulty;
        var elapsedDays = isFirstReview
            ? 0d
            : Math.Max(0d, (now - current.LastReviewAt!.Value).TotalDays);

        double newStability;
        double newDifficulty;
        string newStatus;
        var newLapses = current.Lapses + (rating == FsrsRating.Again ? 1 : 0);
        var newReps = current.Reps + 1;

        if (isFirstReview)
        {
            newStability = InitialStability(grade);
            newDifficulty = InitialDifficulty(grade);
            newStatus = rating == FsrsRating.Again ? FsrsCardStatus.Learning : FsrsCardStatus.Review;
        }
        else
        {
            newDifficulty = NextDifficulty(current.Difficulty, grade);

            if (elapsedDays < 1.0)
            {
                newStability = ShortTermStability(current.Stability, grade);
            }
            else
            {
                var retrievability = ComputeRetrievability(current.Stability, elapsedDays);
                newStability = rating == FsrsRating.Again
                    ? NextForgetStability(newDifficulty, current.Stability, retrievability)
                    : NextRecallStability(newDifficulty, current.Stability, retrievability, rating);
            }

            newStatus = rating == FsrsRating.Again ? FsrsCardStatus.Relearning : FsrsCardStatus.Review;
        }

        newStability = Math.Max(MinStability, newStability);
        var scheduledDays = rating == FsrsRating.Again
            ? 1.0
            : NextIntervalDays(newStability, desiredRetention);

        var nextReviewAt = now.AddDays(scheduledDays);

        var nextState = new FsrsCardState(
            Stability: Math.Round(newStability, 6),
            Difficulty: Math.Round(newDifficulty, 6),
            Status: newStatus,
            Reps: newReps,
            Lapses: newLapses,
            LastReviewAt: now);

        return new FsrsReviewResult(
            State: nextState,
            ElapsedDays: Math.Round(elapsedDays, 6),
            ScheduledDays: Math.Round(scheduledDays, 6),
            NextReviewAt: nextReviewAt,
            StabilityBefore: stabilityBefore,
            DifficultyBefore: difficultyBefore);
    }

    private static double InitialStability(int grade) => W[grade - 1];

    private static double InitialDifficulty(int grade)
    {
        var d = W[4] - Math.Exp(W[5] * (grade - 1)) + 1.0;
        return Math.Clamp(d, 1.0, 10.0);
    }

    private static double NextDifficulty(double currentDifficulty, int grade)
    {
        var d = currentDifficulty > 0d ? currentDifficulty : InitialDifficulty(3);
        var deltaD = -W[6] * (grade - 3);
        var damped = d + deltaD * (10.0 - d) / 9.0;
        var reverted = W[7] * InitialDifficulty(4) + (1.0 - W[7]) * damped;
        return Math.Clamp(reverted, 1.0, 10.0);
    }

    private static double ShortTermStability(double stability, int grade)
    {
        return stability * Math.Exp(W[17] * (grade - 3 + W[18]));
    }

    private static double NextRecallStability(double difficulty, double stability, double retrievability, FsrsRating rating)
    {
        var hardPenalty = rating == FsrsRating.Hard ? W[15] : 1.0;
        var easyBonus = rating == FsrsRating.Easy ? W[16] : 1.0;

        var gain = Math.Exp(W[8])
            * (11.0 - difficulty)
            * Math.Pow(stability, -W[9])
            * (Math.Exp(W[10] * (1.0 - retrievability)) - 1.0)
            * hardPenalty
            * easyBonus;

        return stability * (gain + 1.0);
    }

    private static double NextForgetStability(double difficulty, double stability, double retrievability)
    {
        var s = W[11]
            * Math.Pow(difficulty, -W[12])
            * (Math.Pow(stability + 1.0, W[13]) - 1.0)
            * Math.Exp(W[14] * (1.0 - retrievability));

        return Math.Clamp(s, MinStability, stability);
    }
}
