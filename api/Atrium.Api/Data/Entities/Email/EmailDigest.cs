namespace Atrium.Api.Data.Entities;

public sealed class EmailDigest
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public DateOnly DateKey { get; set; }
    public string OverallSummary { get; set; } = string.Empty;
    public string ItemsJson { get; set; } = "[]";
    public string Trigger { get; set; } = "manual";
    public DateTimeOffset GeneratedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
}
