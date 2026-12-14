namespace Atrium.Api.Data.Entities;

public sealed class KnowledgeConceptTombstone
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string CanonicalName { get; set; } = string.Empty;
    public DateTimeOffset DeletedAt { get; set; }

    public User User { get; set; } = null!;
}
