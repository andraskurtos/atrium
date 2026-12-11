using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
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

    private static ClaimsPrincipal BuildAgentPrincipal(Guid userId, params string[] scopes)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, userId.ToString()),
            new(AuthConstants.AuthTypeClaim, AuthConstants.PatAuthType),
        };
        foreach (var scope in scopes)
        {
            claims.Add(new Claim(AuthConstants.ScopeClaim, scope));
        }

        return new ClaimsPrincipal(new ClaimsIdentity(claims, "pat-test"));
    }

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

    [Fact]
    public async Task Explainers_EnforceAgentScopes_ForUniversityAndGeneralExplainers()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);

        using var scope = factory.Services.CreateScope();
        var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
        var human = BuildHumanPrincipal(session.User.Id);
        var notesAgent = BuildAgentPrincipal(session.User.Id, "notes:read", "notes:write");
        var uniAgent = BuildAgentPrincipal(session.User.Id, "university:read", "university:write");

        var courseRes = await writeService.CreateCourseAsync(
            human, false, "Linear Algebra", "MATH101", "2026/27 Fall",
            null, null, null, null, CancellationToken.None);
        Assert.True(courseRes.IsSuccess, courseRes.Error);

        var uniExplainer = await writeService.CreateExplainerAsync(
            uniAgent, true, courseRes.Value!.Id, null, null,
            "Eigenvalues", null, "<div>Eigen v1</div>", CancellationToken.None);
        Assert.True(uniExplainer.IsSuccess, uniExplainer.Error);

        var generalExplainer = await writeService.CreateExplainerAsync(
            notesAgent, true, null, null, null,
            "SQL Indexes", null, "<div>B-Tree v1</div>", CancellationToken.None);
        Assert.True(generalExplainer.IsSuccess, generalExplainer.Error);

        // notesAgent can read/patch/update general explainer, but is forbidden from university explainer
        var notesReadGeneral = await writeService.GetExplainerAsync(notesAgent, true, generalExplainer.Value!.Id, CancellationToken.None);
        Assert.True(notesReadGeneral.IsSuccess, notesReadGeneral.Error);

        var notesPatchGeneral = await writeService.PatchExplainerAsync(
            notesAgent, true, generalExplainer.Value.Id,
            [new ExplainerPatchOperation("B-Tree v1", "B-Tree v2")],
            null, null, null, CancellationToken.None);
        Assert.True(notesPatchGeneral.IsSuccess, notesPatchGeneral.Error);

        var notesReadUni = await writeService.GetExplainerAsync(notesAgent, true, uniExplainer.Value!.Id, CancellationToken.None);
        Assert.Equal(403, notesReadUni.StatusCode);

        var notesPatchUni = await writeService.PatchExplainerAsync(
            notesAgent, true, uniExplainer.Value.Id,
            [new ExplainerPatchOperation("Eigen v1", "hacked")],
            null, null, null, CancellationToken.None);
        Assert.Equal(403, notesPatchUni.StatusCode);

        var notesUpdateUni = await writeService.UpdateExplainerAsync(
            notesAgent, true, uniExplainer.Value.Id, null, null, "<div>hacked</div>", null, CancellationToken.None);
        Assert.Equal(403, notesUpdateUni.StatusCode);

        // uniAgent can read/patch university explainer, but is forbidden from general explainer
        var uniReadUni = await writeService.GetExplainerAsync(uniAgent, true, uniExplainer.Value.Id, CancellationToken.None);
        Assert.True(uniReadUni.IsSuccess, uniReadUni.Error);

        var uniReadGeneral = await writeService.GetExplainerAsync(uniAgent, true, generalExplainer.Value.Id, CancellationToken.None);
        Assert.Equal(403, uniReadGeneral.StatusCode);

        var uniPatchGeneral = await writeService.PatchExplainerAsync(
            uniAgent, true, generalExplainer.Value.Id,
            [new ExplainerPatchOperation("B-Tree v2", "hacked")],
            null, null, null, CancellationToken.None);
        Assert.Equal(403, uniPatchGeneral.StatusCode);

        var uniUpdateGeneral = await writeService.UpdateExplainerAsync(
            uniAgent, true, generalExplainer.Value.Id, null, null, "<div>hacked</div>", null, CancellationToken.None);
        Assert.Equal(403, uniUpdateGeneral.StatusCode);
    }

    [Fact]
    public async Task Explainers_EnforceCrossUserIsolation_OnEndpointsAndService()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        var ownerSession = await SetupOwnerAsync(ownerClient);

        // Invite and register a second user
        var inviteRes = await ownerClient.PostAsJsonAsync(
            "/api/account/invites",
            new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        using var memberClient = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
        {
            HandleCookies = false,
        });
        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "maya", "maya@atrium.local", "Maya", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var memberSession = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(memberSession);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", memberSession.AccessToken);

        Guid courseId;
        Guid uniExplainerId;
        Guid generalExplainerId;
        using (var scope = factory.Services.CreateScope())
        {
            var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var ownerPrincipal = BuildHumanPrincipal(ownerSession.User.Id);
            var memberPrincipal = BuildHumanPrincipal(memberSession.User.Id);

            var courseRes = await writeService.CreateCourseAsync(
                ownerPrincipal, false, "Compilers", "CS401", "2026/27 Fall",
                null, null, null, null, CancellationToken.None);
            Assert.True(courseRes.IsSuccess, courseRes.Error);
            courseId = courseRes.Value!.Id;

            var uniEx = await writeService.CreateExplainerAsync(
                ownerPrincipal, false, courseId, null, null,
                "LR(1) Parsing", null, "<div>v1</div>", CancellationToken.None);
            Assert.True(uniEx.IsSuccess, uniEx.Error);
            uniExplainerId = uniEx.Value!.Id;

            // Create v2 so v1 is in revision history
            var uniExV2 = await writeService.UpdateExplainerAsync(
                ownerPrincipal, false, uniExplainerId, null, null, "<div>v2</div>", null, CancellationToken.None);
            Assert.True(uniExV2.IsSuccess, uniExV2.Error);

            var genEx = await writeService.CreateExplainerAsync(
                ownerPrincipal, false, null, null, null,
                "Raft Consensus", null, "<div>Raft</div>", CancellationToken.None);
            Assert.True(genEx.IsSuccess, genEx.Error);
            generalExplainerId = genEx.Value!.Id;

            // Member cannot read, patch, or update Owner's explainers via KnowledgeWriteService
            Assert.Equal(404, (await writeService.GetExplainerAsync(memberPrincipal, false, uniExplainerId, CancellationToken.None)).StatusCode);
            Assert.Equal(404, (await writeService.PatchExplainerAsync(memberPrincipal, false, uniExplainerId, [new ExplainerPatchOperation("v2", "x")], null, null, null, CancellationToken.None)).StatusCode);
            Assert.Equal(404, (await writeService.UpdateExplainerAsync(memberPrincipal, false, generalExplainerId, null, null, "<div>x</div>", null, CancellationToken.None)).StatusCode);
        }

        // Member cannot access Owner's explainers via HTTP endpoints
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/university/courses/{courseId}/explainers")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/university/explainers/{uniExplainerId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PostAsJsonAsync($"/api/university/explainers/{uniExplainerId}/restore", new RestoreExplainerRevisionRequest(1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/university/explainers/{uniExplainerId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/university/explainers/{generalExplainerId}")).StatusCode);

        var memberGeneral = await memberClient.GetFromJsonAsync<List<UniversityExplainerSummaryDto>>("/api/explainers/general");
        Assert.NotNull(memberGeneral);
        Assert.Empty(memberGeneral);
    }

    [Fact]
    public async Task PatchExplainer_RejectsEmptyResultHtml_AndExcessivePatchCount()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);

        using var scope = factory.Services.CreateScope();
        var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
        var principal = BuildHumanPrincipal(session.User.Id);

        var created = await writeService.CreateExplainerAsync(
            principal, false, null, null, null,
            "Test Explainer", null, "<div>hello</div>", CancellationToken.None);
        Assert.True(created.IsSuccess, created.Error);

        // Replacing entire content with whitespace must fail cleanly
        var emptyPatch = await writeService.PatchExplainerAsync(
            principal, false, created.Value!.Id,
            [new ExplainerPatchOperation("<div>hello</div>", "   \n  ")],
            null, null, null, CancellationToken.None);
        Assert.False(emptyPatch.IsSuccess);
        Assert.Equal(400, emptyPatch.StatusCode);

        // Excessive patch count (>50) must be rejected
        var tooManyPatches = Enumerable.Range(0, 51)
            .Select(_ => new ExplainerPatchOperation("hello", "hello"))
            .ToList();
        var batchRes = await writeService.PatchExplainerAsync(
            principal, false, created.Value.Id,
            tooManyPatches,
            null, null, null, CancellationToken.None);
        Assert.False(batchRes.IsSuccess);
        Assert.Equal(400, batchRes.StatusCode);
    }

    [Fact]
    public async Task LearningExplainers_CanBeListedByCurriculum_ExcludedFromGeneral_AndScopedForAgents()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);

        var c1Res = await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Systems Rust",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "Ownership",
                        Topics: [new CreateCurriculumTopicInput("Borrow Checker")])
                ]));
        Assert.Equal(HttpStatusCode.Created, c1Res.StatusCode);
        var c1 = await c1Res.Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(c1);
        var topicId = c1.Modules[0].Topics[0].Id;

        var c2Res = await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Linear Algebra"));
        Assert.Equal(HttpStatusCode.Created, c2Res.StatusCode);
        var c2 = await c2Res.Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(c2);

        Guid c1CurrExplainerId;
        Guid c1TopicExplainerId;
        Guid generalExplainerId;

        using (var scope = factory.Services.CreateScope())
        {
            var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var human = BuildHumanPrincipal(session.User.Id);
            var learningAgent = BuildAgentPrincipal(session.User.Id, "learning:read", "learning:write");
            var notesAgent = BuildAgentPrincipal(session.User.Id, "notes:read", "notes:write");

            var currEx = await writeService.CreateExplainerAsync(
                learningAgent,
                true,
                null,
                null,
                null,
                "Memory Model Overview",
                "Curriculum-level visual",
                "<div>Rust memory</div>",
                CancellationToken.None,
                learningCurriculumId: c1.Id);
            Assert.True(currEx.IsSuccess, currEx.Error);
            Assert.Equal(c1.Id, currEx.Value!.LearningCurriculumId);
            Assert.Null(currEx.Value.LearningTopicId);
            c1CurrExplainerId = currEx.Value.Id;

            var topicEx = await writeService.CreateExplainerAsync(
                learningAgent,
                true,
                null,
                null,
                null,
                "Lifetimes Playground",
                "Interactive region explorer",
                "<div>Borrow rules v1</div>",
                CancellationToken.None,
                learningTopicId: topicId);
            Assert.True(topicEx.IsSuccess, topicEx.Error);
            Assert.Equal(c1.Id, topicEx.Value!.LearningCurriculumId);
            Assert.Equal(topicId, topicEx.Value.LearningTopicId);
            c1TopicExplainerId = topicEx.Value.Id;

            var c2Ex = await writeService.CreateExplainerAsync(
                human,
                false,
                null,
                null,
                null,
                "SVD Decomposition",
                null,
                "<div>Matrix SVD</div>",
                CancellationToken.None,
                learningCurriculumId: c2.Id);
            Assert.True(c2Ex.IsSuccess, c2Ex.Error);

            var genEx = await writeService.CreateExplainerAsync(
                notesAgent,
                true,
                null,
                null,
                null,
                "General Note Diagram",
                null,
                "<div>General v1</div>",
                CancellationToken.None);
            Assert.True(genEx.IsSuccess, genEx.Error);
            generalExplainerId = genEx.Value!.Id;

            // Scope enforcement: learningAgent can access learning explainers, not general; notesAgent cannot access learning explainers
            Assert.True((await writeService.GetExplainerAsync(learningAgent, true, c1TopicExplainerId, CancellationToken.None)).IsSuccess);
            Assert.True((await writeService.PatchExplainerAsync(
                learningAgent,
                true,
                c1TopicExplainerId,
                [new ExplainerPatchOperation("Borrow rules v1", "Borrow rules v2")],
                null,
                null,
                null,
                CancellationToken.None)).IsSuccess);
            Assert.Equal(403, (await writeService.GetExplainerAsync(learningAgent, true, generalExplainerId, CancellationToken.None)).StatusCode);
            Assert.Equal(403, (await writeService.GetExplainerAsync(notesAgent, true, c1TopicExplainerId, CancellationToken.None)).StatusCode);
            Assert.Equal(403, (await writeService.CreateExplainerAsync(
                notesAgent, true, null, null, null, "Blocked", null, "<div>x</div>", CancellationToken.None, learningCurriculumId: c1.Id)).StatusCode);
        }

        // Curriculum endpoint returns only explainers belonging to c1
        var c1List = await client.GetFromJsonAsync<List<UniversityExplainerSummaryDto>>(
            $"/api/learning/curriculums/{c1.Id}/explainers");
        Assert.NotNull(c1List);
        Assert.Equal(2, c1List.Count);
        Assert.Contains(c1List, e => e.Id == c1CurrExplainerId && e.LearningCurriculumId == c1.Id && e.LearningTopicId == null);
        Assert.Contains(c1List, e => e.Id == c1TopicExplainerId && e.LearningCurriculumId == c1.Id && e.LearningTopicId == topicId);

        // /api/explainers/general must exclude learning curriculum/topic explainers
        var generalList = await client.GetFromJsonAsync<List<UniversityExplainerSummaryDto>>(
            "/api/explainers/general");
        Assert.NotNull(generalList);
        Assert.Single(generalList);
        Assert.Equal(generalExplainerId, generalList[0].Id);
        Assert.Null(generalList[0].LearningCurriculumId);
        Assert.Null(generalList[0].LearningTopicId);

        // Missing curriculum returns 404
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/learning/curriculums/{Guid.NewGuid()}/explainers")).StatusCode);
    }
}
