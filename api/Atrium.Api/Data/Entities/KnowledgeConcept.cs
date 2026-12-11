namespace Atrium.Api.Data.Entities;

public sealed class KnowledgeConcept
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string CanonicalName { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string AliasesJson { get; set; } = "[]";
    public string Domain { get; set; } = "General";
    public string Summary { get; set; } = string.Empty;
    public decimal MasteryScore { get; set; }
    public decimal? MasteryOverride { get; set; }
    public decimal Confidence { get; set; } = 0.500m;
    public int ExposureCount { get; set; } = 1;
    public bool IsManuallyEdited { get; set; }
    public bool IsManual { get; set; }
    public DateTimeOffset? LastReviewedAt { get; set; }
    public DateTimeOffset? NextReviewAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public ICollection<KnowledgeEdge> OutgoingEdges { get; } = [];
    public ICollection<KnowledgeEdge> IncomingEdges { get; } = [];
    public ICollection<KnowledgeSourceLink> SourceLinks { get; } = [];
}
