namespace Atrium.Api.Data.Entities;

public sealed class KnowledgeSourceLink
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ConceptId { get; set; }
    public string SourceKind { get; set; } = string.Empty;
    public Guid SourceId { get; set; }
    public string SourceLabel { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }

    public User User { get; set; } = null!;
    public KnowledgeConcept Concept { get; set; } = null!;
}
