namespace Atrium.Api.Data.Entities;

public sealed class RecipeIngredient
{
    public Guid Id { get; set; }
    public Guid RecipeId { get; set; }
    public Guid IngredientId { get; set; }
    public decimal? Quantity { get; set; }
    public string? Unit { get; set; }
    public string? Preparation { get; set; }
    public string? GroupName { get; set; }
    public int SortOrder { get; set; }

    public Recipe Recipe { get; set; } = null!;
    public Ingredient Ingredient { get; set; } = null!;
}
