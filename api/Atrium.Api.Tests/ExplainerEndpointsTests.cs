using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.University;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class ExplainerEndpointsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";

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

    private static ClaimsPrincipal BuildHumanPrincipal(Guid userId) =>
        new(new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, userId.ToString()),
            new Claim(AuthConstants.AuthTypeClaim, AuthConstants.JwtAuthType),
        ],
        "test"));

    [Fact]
    public async Task Explainers_AllowMultiplePerItem_PatchUpdateRestoreAndDelete()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);

        // Create a course, activity, and lecture item via KnowledgeWriteService
        Guid courseId;
        Guid itemId;
        Guid explainer1Id;
        Guid explainer2Id;

        using (var scope = factory.Services.CreateScope())
        {
            var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var principal = BuildHumanPrincipal(session.User.Id);

            var courseRes = await writeService.CreateCourseAsync(
                principal,
                false,
                "Algorithms",
                "CS201",
                "2026/27 Fall",
                null,
                null,
                null,
                null,
                CancellationToken.None);
            Assert.True(courseRes.IsSuccess, courseRes.Error);
            courseId = courseRes.Value!.Id;

            var actRes = await writeService.CreateActivityAsync(
                principal,
                false,
                courseId,
                "lecture",
                "Lectures",
                null,
                null,
                null,
                null,
                CancellationToken.None);
            Assert.True(actRes.IsSuccess, actRes.Error);

            var itemRes = await writeService.CreateActivityItemAsync(
                principal,
                false,
                actRes.Value!.Id,
                "Lecture 4: Shortest Paths",
                null,
                null,
                null,
                null,
                null,
                false,
                null,
                CancellationToken.None);
            Assert.True(itemRes.IsSuccess, itemRes.Error);
            itemId = itemRes.Value!.Id;

            // Create two separate explainers for the same lecture item
            var ex1 = await writeService.CreateExplainerAsync(
                principal,
                false,
                courseId,
                itemId,
                null,
                "Dijkstra Interactive Graph",
                "Step through priority queue relaxation.",
                "<div class=\"card\"><h1>Dijkstra</h1><p>Initial v1</p></div>",
                CancellationToken.None);
            Assert.True(ex1.IsSuccess, ex1.Error);
            Assert.Equal(1, ex1.Value!.Version);
            explainer1Id = ex1.Value.Id;

            var ex2 = await writeService.CreateExplainerAsync(
                principal,
                false,
                courseId,
                itemId,
                null,
                "Bellman-Ford Negative Cycles",
                "Compare edge relaxation passes.",
                "<div class=\"card\"><h1>Bellman-Ford</h1></div>",
                CancellationToken.None);
            Assert.True(ex2.IsSuccess, ex2.Error);
            explainer2Id = ex2.Value!.Id;

            // Patch explainer 1 -> v2
            var patched = await writeService.PatchExplainerAsync(
                principal,
                false,
                explainer1Id,
                [new ExplainerPatchOperation("Initial v1", "Patched v2")],
                null,
                null,
                null,
                CancellationToken.None);
            Assert.True(patched.IsSuccess, patched.Error);
            Assert.Equal(2, patched.Value!.Version);
            Assert.Contains("Patched v2", patched.Value.HtmlContent, StringComparison.Ordinal);
            Assert.Single(patched.Value.Revisions);
            Assert.Equal(1, patched.Value.Revisions[0].Version);

            // Missing find target fails cleanly without mutating
            var badPatch = await writeService.PatchExplainerAsync(
                principal,
                false,
                explainer1Id,
                [new ExplainerPatchOperation("DOES_NOT_EXIST", "nope")],
                null,
                null,
                null,
                CancellationToken.None);
            Assert.False(badPatch.IsSuccess);
            Assert.Equal(400, badPatch.StatusCode);

            // Full update -> v3
            var updated = await writeService.UpdateExplainerAsync(
                principal,
                false,
                explainer1Id,
                "Dijkstra Visualizer Pro",
                null,
                "<div class=\"card\"><h1>Dijkstra Pro</h1><p>Rewritten v3</p></div>",
                null,
                CancellationToken.None);
            Assert.True(updated.IsSuccess, updated.Error);
            Assert.Equal(3, updated.Value!.Version);
            Assert.Equal(2, updated.Value.Revisions.Count);
        }

        // List explainers for the course via HTTP endpoint
        var list = await client.GetFromJsonAsync<List<UniversityExplainerSummaryDto>>(
            $"/api/university/courses/{courseId}/explainers");
        Assert.NotNull(list);
        Assert.Equal(2, list.Count);
        Assert.Contains(list, e => e.Id == explainer1Id && e.Version == 3 && e.UniversityActivityItemId == itemId);
        Assert.Contains(list, e => e.Id == explainer2Id && e.Version == 1 && e.UniversityActivityItemId == itemId);

        // Restore v1 via HTTP endpoint -> becomes v4 with v1's content
        var restoreRes = await client.PostAsJsonAsync(
            $"/api/university/explainers/{explainer1Id}/restore",
            new RestoreExplainerRevisionRequest(1));
        Assert.Equal(HttpStatusCode.OK, restoreRes.StatusCode);
        var restored = await restoreRes.Content.ReadFromJsonAsync<UniversityExplainerDetailDto>();
        Assert.NotNull(restored);
        Assert.Equal(4, restored.Version);
        Assert.Contains("Initial v1", restored.HtmlContent, StringComparison.Ordinal);
        Assert.Equal("Dijkstra Interactive Graph", restored.Title);

        // Delete explainer 2
        var deleteRes = await client.DeleteAsync($"/api/university/explainers/{explainer2Id}");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);

        var afterDelete = await client.GetAsync($"/api/university/explainers/{explainer2Id}");
        Assert.Equal(HttpStatusCode.NotFound, afterDelete.StatusCode);
    }

    [Fact]
    public async Task GeneralExplainers_CanBeCreatedWithoutCourse_ListedAndDeleted()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);

        Guid generalId;
        using (var scope = factory.Services.CreateScope())
        {
            var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var principal = BuildHumanPrincipal(session.User.Id);

            var created = await writeService.CreateExplainerAsync(
                principal,
                false,
                courseId: null,
                universityActivityItemId: null,
                chatThreadId: null,
                "How Transformer Attention Works",
                "Interactive Q/K/V matrix explorer.",
                "<div class=\"card\"><h1>Attention</h1></div>",
                CancellationToken.None);

            Assert.True(created.IsSuccess, created.Error);
            Assert.Null(created.Value!.CourseId);
            Assert.Null(created.Value.UniversityActivityItemId);
            generalId = created.Value.Id;
        }

        var generalList = await client.GetFromJsonAsync<List<UniversityExplainerSummaryDto>>(
            "/api/explainers/general");
        Assert.NotNull(generalList);
        Assert.Single(generalList);
        Assert.Equal(generalId, generalList[0].Id);
        Assert.Null(generalList[0].CourseId);

        var deleteRes = await client.DeleteAsync($"/api/university/explainers/{generalId}");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);
    }
}
