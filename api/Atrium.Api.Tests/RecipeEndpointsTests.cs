using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Atrium.Api.Auth;
using Atrium.Api.Notes;
using Atrium.Api.Recipes;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class RecipeEndpointsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";

    private static async Task<AuthSessionResponse> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<AuthSessionResponse> CreateInvitedMemberAsync(
        HttpClient ownerClient,
        HttpClient memberClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync(
            "/api/account/invites",
            new CreateInviteRequest("Roommate", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "roommate", "roommate@atrium.local", "Roommate", MemberPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    [Fact]
    public async Task CreateAndUpdateRecipe_TracksCanonicalIngredientsAndSyncsMarkdown()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var createRes = await client.PostAsJsonAsync(
            "/api/recipes",
            new CreateRecipeRequest(
                Title: "Weeknight Chili",
                Content: "## Instructions\n1. Saute aromatics.\n2. Simmer 25 minutes.",
                IsShared: false,
                Servings: 4,
                PrepMinutes: 15,
                CookMinutes: 30,
                Ingredients:
                [
                    new RecipeIngredientInput(Name: "Kidney Beans", Category: "Pantry", Quantity: 400, Unit: "g", Preparation: "drained"),
                    new RecipeIngredientInput(Name: "Tomato Paste", Category: "Pantry", Quantity: 2, Unit: "tbsp"),
                    new RecipeIngredientInput(Name: "  tomato  ", Category: "Produce", Quantity: 3, Unit: "pcs", Preparation: "diced"),
                    // Same ingredient twice in one recipe (e.g. garnish) should be allowed via surrogate PK
                    new RecipeIngredientInput(Name: "TOMATO", Quantity: 1, Unit: "pcs", Preparation: "sliced for serving"),
                ]));

        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var recipe = await createRes.Content.ReadFromJsonAsync<RecipeDetailDto>();
        Assert.NotNull(recipe);
        Assert.Equal("Weeknight Chili", recipe.Title);
        Assert.Equal(4, recipe.Ingredients.Count);
        Assert.Equal(4, recipe.Servings);

        // Canonical ingredient table should have 3 distinct declarations (tomato deduplicated)
        var catalog = await client.GetFromJsonAsync<List<IngredientDto>>("/api/ingredients");
        Assert.NotNull(catalog);
        Assert.Equal(3, catalog.Count);
        Assert.Contains(catalog, i => i.NormalizedName == "kidney beans" && i.UsageCount == 1);
        Assert.Contains(catalog, i => i.NormalizedName == "tomato paste" && i.UsageCount == 1);
        Assert.Contains(catalog, i => i.NormalizedName == "tomato" && i.UsageCount == 2);

        // Markdown note has synced ingredients block AND preserved instructions
        Assert.Contains(RecipeMarkdownSync.StartMarker, recipe.Content, StringComparison.Ordinal);
        Assert.Contains("- 400 g Kidney Beans (drained)", recipe.Content, StringComparison.Ordinal);
        Assert.Contains("- 2 tbsp Tomato Paste", recipe.Content, StringComparison.Ordinal);
        Assert.Contains("## Instructions", recipe.Content, StringComparison.Ordinal);
        Assert.Contains("Simmer 25 minutes.", recipe.Content, StringComparison.Ordinal);

        // Tree places recipe under Recipes section and NOT in general notes
        var tree = await client.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(tree);
        Assert.DoesNotContain(tree.Notes, n => n.Id == recipe.NoteId);
        Assert.NotNull(tree.Recipes);
        Assert.Single(tree.Recipes);
        Assert.Equal(recipe.Id, tree.Recipes[0].Id);
        Assert.Equal(4, tree.Recipes[0].IngredientCount);

        // Editing the markdown note directly via PUT /api/notes/{id} preserves DB as source of truth
        var notePutRes = await client.PutAsJsonAsync(
            $"/api/notes/{recipe.NoteId}",
            new UpdateNoteRequest(
                Content: $"{RecipeMarkdownSync.StartMarker}\n## Ingredients\n- TAMPERED\n{RecipeMarkdownSync.EndMarker}\n\n## Instructions\n1. Updated step."));
        Assert.Equal(HttpStatusCode.OK, notePutRes.StatusCode);
        var updatedNote = await notePutRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(updatedNote);
        Assert.Equal(NoteLinkKinds.Recipe, updatedNote.LinkKind);
        Assert.Contains("- 400 g Kidney Beans (drained)", updatedNote.Content, StringComparison.Ordinal);
        Assert.DoesNotContain("TAMPERED", updatedNote.Content, StringComparison.Ordinal);
        Assert.Contains("1. Updated step.", updatedNote.Content, StringComparison.Ordinal);

        // Updating ingredients via PUT /api/recipes/{id} updates both DB and markdown
        var recipePutRes = await client.PutAsJsonAsync(
            $"/api/recipes/{recipe.Id}",
            new UpdateRecipeRequest(
                Ingredients:
                [
                    new RecipeIngredientInput(Name: "kidney beans", Quantity: 800, Unit: "g", Preparation: "rinsed"),
                ]));
        Assert.Equal(HttpStatusCode.OK, recipePutRes.StatusCode);
        var updatedRecipe = await recipePutRes.Content.ReadFromJsonAsync<RecipeDetailDto>();
        Assert.NotNull(updatedRecipe);
        Assert.Single(updatedRecipe.Ingredients);
        Assert.Contains("- 800 g Kidney Beans (rinsed)", updatedRecipe.Content, StringComparison.Ordinal);
        Assert.Contains("1. Updated step.", updatedRecipe.Content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task HouseholdSharing_SharedIngredientsAlwaysVisible_SharedRecipesAreReadOnlyForMembers()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();

        await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        // Owner creates a private recipe
        var privateRes = await ownerClient.PostAsJsonAsync(
            "/api/recipes",
            new CreateRecipeRequest(
                Title: "Secret Sauce",
                Content: "## Instructions\nMix.",
                IsShared: false,
                Ingredients: [new RecipeIngredientInput(Name: "Garlic", Quantity: 3, Unit: "clove")]));
        Assert.Equal(HttpStatusCode.Created, privateRes.StatusCode);
        var privateRecipe = await privateRes.Content.ReadFromJsonAsync<RecipeDetailDto>();
        Assert.NotNull(privateRecipe);

        // Shared ingredient declarations ARE visible to the member for suggestions
        var memberCatalog = await memberClient.GetFromJsonAsync<List<IngredientDto>>("/api/ingredients?q=garl");
        Assert.NotNull(memberCatalog);
        Assert.Single(memberCatalog);
        Assert.Equal("garlic", memberCatalog[0].NormalizedName);

        // Private recipe is NOT visible to member
        var memberRecipesBefore = await memberClient.GetFromJsonAsync<List<RecipeSummaryDto>>("/api/recipes");
        Assert.NotNull(memberRecipesBefore);
        Assert.Empty(memberRecipesBefore);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/recipes/{privateRecipe.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/notes/{privateRecipe.NoteId}")).StatusCode);

        // Owner toggles isShared = true
        var shareRes = await ownerClient.PutAsJsonAsync(
            $"/api/recipes/{privateRecipe.Id}",
            new UpdateRecipeRequest(IsShared: true));
        Assert.Equal(HttpStatusCode.OK, shareRes.StatusCode);

        // Member now sees the shared recipe in /api/recipes, /api/notes/tree, and /api/notes/{noteId}
        var memberRecipesAfter = await memberClient.GetFromJsonAsync<List<RecipeSummaryDto>>("/api/recipes");
        Assert.NotNull(memberRecipesAfter);
        Assert.Single(memberRecipesAfter);
        Assert.False(memberRecipesAfter[0].IsOwner);
        Assert.True(memberRecipesAfter[0].IsShared);

        var memberNoteRes = await memberClient.GetAsync($"/api/notes/{privateRecipe.NoteId}");
        Assert.Equal(HttpStatusCode.OK, memberNoteRes.StatusCode);

        // Member CANNOT edit or delete the shared recipe (403 Forbidden)
        var memberEditRes = await memberClient.PutAsJsonAsync(
            $"/api/recipes/{privateRecipe.Id}",
            new UpdateRecipeRequest(Title: "Hijacked"));
        Assert.Equal(HttpStatusCode.Forbidden, memberEditRes.StatusCode);

        var memberDeleteRes = await memberClient.DeleteAsync($"/api/recipes/{privateRecipe.Id}");
        Assert.Equal(HttpStatusCode.Forbidden, memberDeleteRes.StatusCode);
    }

    [Fact]
    public async Task AgentPatScopes_EnforceNotesReadAndNotesWriteForRecipes()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);

        // Mint read-only PAT (notes:read)
        var roTokenRes = await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Recipe Reader", ["notes:read"]));
        Assert.Equal(HttpStatusCode.Created, roTokenRes.StatusCode);
        var roToken = await roTokenRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(roToken);

        // Mint read+write PAT (notes:read, notes:write)
        var rwTokenRes = await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Recipe Writer", ["notes:read", "notes:write"]));
        Assert.Equal(HttpStatusCode.Created, rwTokenRes.StatusCode);
        var rwToken = await rwTokenRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(rwToken);

        using var roClient = factory.CreateClient();
        roClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", roToken.Secret);

        using var rwClient = factory.CreateClient();
        rwClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", rwToken.Secret);

        // Read-only agent cannot create recipes
        var forbiddenRes = await roClient.PostAsJsonAsync(
            "/api/recipes",
            new CreateRecipeRequest(Title: "Agent Pasta"));
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenRes.StatusCode);

        // Read+write agent CAN create a recipe with tracked ingredients
        var createdRes = await rwClient.PostAsJsonAsync(
            "/api/recipes",
            new CreateRecipeRequest(
                Title: "Agent Pasta",
                Content: "## Instructions\nBoil pasta and toss with pesto.",
                Ingredients: [new RecipeIngredientInput(Name: "Spaghetti", Quantity: 250, Unit: "g")]));
        Assert.Equal(HttpStatusCode.Created, createdRes.StatusCode);

        // Read-only agent CAN read it
        var listed = await roClient.GetFromJsonAsync<List<RecipeSummaryDto>>("/api/recipes");
        Assert.NotNull(listed);
        Assert.Single(listed);
        Assert.Equal("Agent Pasta", listed[0].Title);
    }

    [Fact]
    public async Task Recipes_RejectUnsafeSourceUrlSchemes()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var badUrlRes = await client.PostAsJsonAsync(
            "/api/recipes",
            new CreateRecipeRequest(
                Title: "Bad URL Recipe",
                SourceUrl: "javascript:alert(1)"));
        Assert.Equal(HttpStatusCode.BadRequest, badUrlRes.StatusCode);

        var okUrlRes = await client.PostAsJsonAsync(
            "/api/recipes",
            new CreateRecipeRequest(
                Title: "Good URL Recipe",
                SourceUrl: "https://example.com/recipe"));
        Assert.Equal(HttpStatusCode.Created, okUrlRes.StatusCode);
    }
}
