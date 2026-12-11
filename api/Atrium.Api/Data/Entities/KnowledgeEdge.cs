namespace Atrium.Api.Data.Entities;

public sealed class KnowledgeEdge
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid SourceConceptId { get; set; }
    public Guid TargetConceptId { get; set; }
    public string RelationType { get; set; } = string.Empty;
    public string? Rationale { get; set; }
    public decimal Weight { get; set; } = 1.00m;
    public bool IsManual { get; set; }
    public bool IsSuppressed { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public KnowledgeConcept SourceConcept { get; set; } = null!;
    public KnowledgeConcept TargetConcept { get; set; } = null!;
}
