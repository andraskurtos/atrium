namespace Atrium.Api.Data.Entities;

public sealed class TopicMasteryState
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string TargetKind { get; set; } = string.Empty;
    public Guid TargetId { get; set; }
    public decimal MasteryPercent { get; set; }
    public int AttemptCount { get; set; }
    public DateTimeOffset? LastAssessedAt { get; set; }
    public DateTimeOffset? NextReviewAt { get; set; }
    public decimal IntervalDays { get; set; }
    public decimal EaseFactor { get; set; } = 2.50m;
    public double FsrsStability { get; set; }
    public double FsrsDifficulty { get; set; }
    public string FsrsState { get; set; } = "new";
    public int FsrsReps { get; set; }
    public int FsrsLapses { get; set; }
    public DateTimeOffset? FsrsLastReviewAt { get; set; }
    public string WeakConceptsJson { get; set; } = "[]";
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
}
