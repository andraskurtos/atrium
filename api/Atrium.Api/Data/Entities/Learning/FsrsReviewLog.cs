namespace Atrium.Api.Data.Entities;

public sealed class FsrsReviewLog
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string TargetKind { get; set; } = string.Empty;
    public Guid TargetId { get; set; }
    public DateTimeOffset ReviewedAt { get; set; }
    public int Rating { get; set; }
    public double ElapsedDays { get; set; }
    public double ScheduledDays { get; set; }
    public double StabilityBefore { get; set; }
    public double StabilityAfter { get; set; }
    public double DifficultyBefore { get; set; }
    public double DifficultyAfter { get; set; }
    public string SourceKind { get; set; } = string.Empty;
    public Guid? SourceId { get; set; }

    public User User { get; set; } = null!;
}
