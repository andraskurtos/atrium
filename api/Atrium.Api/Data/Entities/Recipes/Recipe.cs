namespace Atrium.Api.Data.Entities;

public sealed class Recipe
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid NoteId { get; set; }
    public bool IsShared { get; set; }
    public int? Servings { get; set; }
    public int? PrepMinutes { get; set; }
    public int? CookMinutes { get; set; }
    public string? SourceUrl { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? DeletedAt { get; set; }

    public User User { get; set; } = null!;
    public Note Note { get; set; } = null!;
    public ICollection<RecipeIngredient> Ingredients { get; } = [];
}
