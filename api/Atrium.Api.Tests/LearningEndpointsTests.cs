using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Attachments;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class LearningEndpointsTests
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
            new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "partner", "partner@atrium.local", "Partner", MemberPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<AttachmentDto> UploadTextArtifactAsync(
        HttpClient client,
        string fileName,
        string content,
        Guid? noteId = null,
        Guid? learningCurriculumId = null,
        Guid? learningTopicId = null,
        bool? allowAgentRead = null)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(content));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form.Add(file, "file", fileName);
        form.Add(new StringContent(AttachmentKinds.Artifact), "kind");
        if (noteId.HasValue) form.Add(new StringContent(noteId.Value.ToString()), "noteId");
        if (learningCurriculumId.HasValue) form.Add(new StringContent(learningCurriculumId.Value.ToString()), "learningCurriculumId");
        if (learningTopicId.HasValue) form.Add(new StringContent(learningTopicId.Value.ToString()), "learningTopicId");
        if (allowAgentRead.HasValue) form.Add(new StringContent(allowAgentRead.Value ? "true" : "false"), "allowAgentRead");

        var res = await client.PostAsync("/api/attachments", form);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var dto = await res.Content.ReadFromJsonAsync<AttachmentDto>();
        Assert.NotNull(dto);
        return dto;
    }

    [Fact]
    public async Task Curriculums_Modules_Topics_FullCrud_AndUserIsolation()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        // Create curriculum
        var createCurrRes = await ownerClient.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Linear Algebra Mastery",
                "Self-directed foundations for ML",
                "Understand eigenvalues and SVD deeply",
                "#2f7d6d"));
        Assert.Equal(HttpStatusCode.Created, createCurrRes.StatusCode);
        var createdCurr = await createCurrRes.Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(createdCurr);
        Assert.Equal("Linear Algebra Mastery", createdCurr.Title);
        Assert.Equal("active", createdCurr.Status);
        Assert.Equal("#2f7d6d", createdCurr.Color);

        // List curriculums
        var list = await ownerClient.GetFromJsonAsync<List<LearningCurriculumSummaryDto>>("/api/learning/curriculums?status=active");
        Assert.NotNull(list);
        Assert.Single(list);
        Assert.Equal(createdCurr.Id, list[0].Id);

        // Update curriculum
        var updCurrRes = await ownerClient.PutAsJsonAsync(
            $"/api/learning/curriculums/{createdCurr.Id}",
            new UpdateCurriculumRequest(Title: "Linear Algebra & Geometry", Status: "active"));
        Assert.Equal(HttpStatusCode.OK, updCurrRes.StatusCode);
        var updatedCurr = await updCurrRes.Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(updatedCurr);
        Assert.Equal("Linear Algebra & Geometry", updatedCurr.Title);

        // Create module & update module
        var createModRes = await ownerClient.PostAsJsonAsync(
            $"/api/learning/curriculums/{createdCurr.Id}/modules",
            new CreateLearningModuleRequest("Vector Spaces", "Span, basis, and rank"));
        Assert.Equal(HttpStatusCode.Created, createModRes.StatusCode);
        var mod = await createModRes.Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);

        var updModRes = await ownerClient.PutAsJsonAsync(
            $"/api/learning/modules/{mod.Id}",
            new UpdateLearningModuleRequest(Title: "Vector Spaces & Subspaces", SortOrder: 1));
        Assert.Equal(HttpStatusCode.OK, updModRes.StatusCode);
        var updatedMod = await updModRes.Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(updatedMod);
        Assert.Equal("Vector Spaces & Subspaces", updatedMod.Title);
        Assert.Equal(1, updatedMod.SortOrder);

        // Create topic & update topic
        var createTopicRes = await ownerClient.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest(
                "Basis and Dimension",
                "Linear independence and spanning sets",
                ExternalLinks: [new TopicExternalLinkDto("3Blue1Brown", "https://example.com/3b1b")],
                TargetMasteryPercent: 85));
        Assert.Equal(HttpStatusCode.Created, createTopicRes.StatusCode);
        var topic = await createTopicRes.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topic);
        Assert.Equal("not_started", topic.Status);
        Assert.Equal(85, topic.TargetMasteryPercent);
        Assert.Single(topic.ExternalLinks);

        var updTopicRes = await ownerClient.PutAsJsonAsync(
            $"/api/learning/topics/{topic.Id}",
            new UpdateLearningTopicRequest(Status: "learning", Description: "Updated notes on basis"));
        Assert.Equal(HttpStatusCode.OK, updTopicRes.StatusCode);
        var updatedTopic = await updTopicRes.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(updatedTopic);
        Assert.Equal("learning", updatedTopic.Status);

        // Seed mastery state for topic to verify GET /api/learning/curriculums/{id} surfaces mastery fields
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.TopicMasteryStates.Add(new TopicMasteryState
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                TargetKind = "learning_topic",
                TargetId = topic.Id,
                MasteryPercent = 88.50m,
                AttemptCount = 2,
                LastAssessedAt = now,
                NextReviewAt = now.AddDays(5),
                IntervalDays = 5.00m,
                EaseFactor = 2.50m,
                WeakConceptsJson = "[\"nullspace\"]",
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        // Link a note & upload a text artifact to the topic (plus a curriculum-level note)
        var topicNote = await (await ownerClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                "Basis Proofs",
                null,
                "Every basis of a finite-dimensional space has the same size.",
                AllowAgentRead: true,
                LearningTopicId: topic.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(topicNote);
        Assert.Equal(NoteLinkKinds.LearningTopic, topicNote.LinkKind);
        Assert.Equal(createdCurr.Id, topicNote.LearningCurriculumId);
        Assert.Equal(topic.Id, topicNote.LearningTopicId);

        var currNote = await (await ownerClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                "Curriculum Study Log",
                null,
                "Weekly reading checklist",
                AllowAgentRead: true,
                LearningCurriculumId: createdCurr.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(currNote);
        Assert.Equal(NoteLinkKinds.LearningCurriculum, currNote.LinkKind);
        Assert.Equal(createdCurr.Id, currNote.LearningCurriculumId);
        Assert.Null(currNote.LearningTopicId);

        var topicArtifact = await UploadTextArtifactAsync(
            ownerClient,
            "basis-exercises.txt",
            "Exercise 1: Show standard basis spans R^n.",
            learningTopicId: topic.Id);

        var topicAttachments = await ownerClient.GetFromJsonAsync<List<AttachmentDto>>(
            $"/api/attachments?learningTopicId={topic.Id}");
        Assert.NotNull(topicAttachments);
        var singleAtt = Assert.Single(topicAttachments);
        Assert.Equal(topicArtifact.Id, singleAtt.Id);

        // Verify GET /api/learning/curriculums/{id} returns note/artifact counts and mastery fields
        var detail = await ownerClient.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{createdCurr.Id}");
        Assert.NotNull(detail);
        Assert.Equal(1, detail.ModuleCount);
        Assert.Equal(1, detail.TopicCount);
        Assert.Equal(2, detail.NoteCount);
        Assert.Equal(1, detail.ArtifactCount);
        Assert.Equal(100.00m, detail.MasteryPercent);

        var detailMod = Assert.Single(detail.Modules);
        var detailTopic = Assert.Single(detailMod.Topics);
        Assert.Equal(1, detailTopic.NoteCount);
        Assert.Equal(1, detailTopic.ArtifactCount);
        Assert.Equal(100.00m, detailTopic.MasteryPercent);
        Assert.Equal(100.00m, detailTopic.EffectiveMasteryPercent);
        Assert.Equal(2, detailTopic.AttemptCount);
        Assert.NotNull(detailTopic.LastAssessedAt);
        Assert.NotNull(detailTopic.NextReviewAt);
        Assert.Equal(["nullspace"], detailTopic.WeakConcepts);

        // Verify second user receives 404 across all endpoints
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/learning/curriculums/{createdCurr.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PutAsJsonAsync($"/api/learning/curriculums/{createdCurr.Id}", new UpdateCurriculumRequest(Title: "Hijack"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/learning/curriculums/{createdCurr.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PostAsJsonAsync($"/api/learning/curriculums/{createdCurr.Id}/modules", new CreateLearningModuleRequest("X"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PutAsJsonAsync($"/api/learning/modules/{mod.Id}", new UpdateLearningModuleRequest(Title: "X"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/learning/modules/{mod.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PostAsJsonAsync($"/api/learning/modules/{mod.Id}/topics", new CreateLearningTopicRequest("X"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PutAsJsonAsync($"/api/learning/topics/{topic.Id}", new UpdateLearningTopicRequest(Title: "X"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/learning/topics/{topic.Id}")).StatusCode);

        var memberList = await memberClient.GetFromJsonAsync<List<LearningCurriculumSummaryDto>>("/api/learning/curriculums");
        Assert.NotNull(memberList);
        Assert.Empty(memberList);

        // Topic & module delete
        Assert.Equal(HttpStatusCode.NoContent, (await ownerClient.DeleteAsync($"/api/learning/topics/{topic.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await ownerClient.DeleteAsync($"/api/learning/modules/{mod.Id}")).StatusCode);
    }

    [Fact]
    public async Task Topics_RejectCircularAndSelfPrerequisites()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Graph Theory")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);

        var mod = await (await client.PostAsJsonAsync(
            $"/api/learning/curriculums/{curr.Id}/modules",
            new CreateLearningModuleRequest("Core")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);

        // Valid DAG: A -> B -> C (B requires A, C requires B)
        var topicA = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Topic A")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topicA);

        var topicBRes = await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Topic B", PrerequisiteTopicIds: [topicA.Id]));
        Assert.Equal(HttpStatusCode.Created, topicBRes.StatusCode);
        var topicB = await topicBRes.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topicB);
        Assert.Equal([topicA.Id], topicB.PrerequisiteTopicIds);

        var topicCRes = await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Topic C", PrerequisiteTopicIds: [topicB.Id]));
        Assert.Equal(HttpStatusCode.Created, topicCRes.StatusCode);
        var topicC = await topicCRes.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topicC);
        Assert.Equal([topicB.Id], topicC.PrerequisiteTopicIds);

        // Deleting topicB removes its dangling reference from topicC's prerequisites
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/topics/{topicB.Id}")).StatusCode);
        var afterTopicBDelete = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{curr.Id}");
        Assert.NotNull(afterTopicBDelete);
        var refreshedC = afterTopicBDelete.Modules.Single().Topics.Single(t => t.Id == topicC.Id);
        Assert.Empty(refreshedC.PrerequisiteTopicIds);

        // Re-add B with prerequisite A and C with prerequisite B for cycle tests
        topicB = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Topic B", PrerequisiteTopicIds: [topicA.Id])))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topicB);
        var updCRes = await client.PutAsJsonAsync(
            $"/api/learning/topics/{topicC.Id}",
            new UpdateLearningTopicRequest(PrerequisiteTopicIds: [topicB.Id]));
        Assert.Equal(HttpStatusCode.OK, updCRes.StatusCode);

        // Self-prerequisite: A -> [A] returns 400 with cycle/prerequisite error
        var selfLoopRes = await client.PutAsJsonAsync(
            $"/api/learning/topics/{topicA.Id}",
            new UpdateLearningTopicRequest(PrerequisiteTopicIds: [topicA.Id]));
        Assert.Equal(HttpStatusCode.BadRequest, selfLoopRes.StatusCode);
        var selfLoopBody = await selfLoopRes.Content.ReadAsStringAsync();
        Assert.Contains("prerequisite", selfLoopBody, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("cycle", selfLoopBody, StringComparison.OrdinalIgnoreCase);

        // Direct cycle: A -> B -> A returns 400
        var twoCycleRes = await client.PutAsJsonAsync(
            $"/api/learning/topics/{topicA.Id}",
            new UpdateLearningTopicRequest(PrerequisiteTopicIds: [topicB.Id]));
        Assert.Equal(HttpStatusCode.BadRequest, twoCycleRes.StatusCode);
        var twoCycleBody = await twoCycleRes.Content.ReadAsStringAsync();
        Assert.Contains("cycle", twoCycleBody, StringComparison.OrdinalIgnoreCase);

        // 3-node cycle: A -> B -> C -> A returns 400
        var threeCycleRes = await client.PutAsJsonAsync(
            $"/api/learning/topics/{topicA.Id}",
            new UpdateLearningTopicRequest(PrerequisiteTopicIds: [topicC.Id]));
        Assert.Equal(HttpStatusCode.BadRequest, threeCycleRes.StatusCode);
        var threeCycleBody = await threeCycleRes.Content.ReadAsStringAsync();
        Assert.Contains("cycle", threeCycleBody, StringComparison.OrdinalIgnoreCase);

        // Cross-curriculum prerequisite is rejected with 400
        var otherCurr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Other")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(otherCurr);
        var otherMod = await (await client.PostAsJsonAsync(
            $"/api/learning/curriculums/{otherCurr.Id}/modules",
            new CreateLearningModuleRequest("Other Mod")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(otherMod);
        var otherTopic = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{otherMod.Id}/topics",
            new CreateLearningTopicRequest("Foreign Topic")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(otherTopic);

        var crossCurrRes = await client.PutAsJsonAsync(
            $"/api/learning/topics/{topicA.Id}",
            new UpdateLearningTopicRequest(PrerequisiteTopicIds: [otherTopic.Id]));
        Assert.Equal(HttpStatusCode.BadRequest, crossCurrRes.StatusCode);

        // Verify Topic A prerequisites remained untouched
        var detail = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{curr.Id}");
        Assert.NotNull(detail);
        var persistedA = detail.Modules.Single().Topics.Single(t => t.Id == topicA.Id);
        Assert.Empty(persistedA.PrerequisiteTopicIds);
    }

    [Fact]
    public async Task LearningLinkedNotes_RespectPatScopes_AndAllowAgentRead()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Distributed Systems")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);

        var mod = await (await client.PostAsJsonAsync(
            $"/api/learning/curriculums/{curr.Id}/modules",
            new CreateLearningModuleRequest("Consensus")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);

        var topicPrivate = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Paxos Notes")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topicPrivate);

        var topicPublic = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Raft Overview")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topicPublic);

        var privateNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                "Private Paxos Scratchpad",
                null,
                "Confidential research notes",
                AllowAgentRead: false,
                LearningTopicId: topicPrivate.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(privateNote);

        var publicNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                "Raft Leader Election",
                null,
                "Randomized election timeouts avoid split votes.",
                AllowAgentRead: true,
                LearningTopicId: topicPublic.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(publicNote);

        var privateNoteAttachment = await UploadTextArtifactAsync(
            client,
            "private-paxos.txt",
            "Private appendix",
            noteId: privateNote.Id);

        var privateTopicAttachment = await UploadTextArtifactAsync(
            client,
            "paxos-slides.txt",
            "Slides for private topic",
            learningTopicId: topicPrivate.Id);

        var publicTopicAttachment = await UploadTextArtifactAsync(
            client,
            "raft-paper.txt",
            "In Search of an Understandable Consensus Algorithm",
            learningTopicId: topicPublic.Id);

        var hiddenDirectAttachment = await UploadTextArtifactAsync(
            client,
            "raft-hidden-draft.txt",
            "Unpublished consensus draft",
            learningTopicId: topicPublic.Id,
            allowAgentRead: false);

        // Human sees all notes and artifacts across both topics
        var humanDetail = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{curr.Id}");
        Assert.NotNull(humanDetail);
        Assert.Equal(2, humanDetail.NoteCount);
        Assert.Equal(3, humanDetail.ArtifactCount);

        // PAT with notes:read + learning:read
        var readPat = await (await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Learning Reader", ["notes:read", "learning:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(readPat);

        using var readPatClient = factory.CreateClient();
        readPatClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", readPat.Secret);

        // GET /api/learning/curriculums & /api/learning/curriculums/{id} enforce AllowAgentRead privacy
        var readPatList = await readPatClient.GetFromJsonAsync<List<LearningCurriculumSummaryDto>>("/api/learning/curriculums");
        Assert.NotNull(readPatList);
        var readPatSummary = Assert.Single(readPatList);
        Assert.Equal(1, readPatSummary.NoteCount);
        Assert.Equal(1, readPatSummary.ArtifactCount);

        var readPatDetail = await readPatClient.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{curr.Id}");
        Assert.NotNull(readPatDetail);
        Assert.Equal(1, readPatDetail.NoteCount);
        Assert.Equal(1, readPatDetail.ArtifactCount);
        var patDetailPrivateTopic = readPatDetail.Modules.Single().Topics.Single(t => t.Id == topicPrivate.Id);
        Assert.Equal(0, patDetailPrivateTopic.NoteCount);
        Assert.Equal(0, patDetailPrivateTopic.ArtifactCount);
        var patDetailPublicTopic = readPatDetail.Modules.Single().Topics.Single(t => t.Id == topicPublic.Id);
        Assert.Equal(1, patDetailPublicTopic.NoteCount);
        Assert.Equal(1, patDetailPublicTopic.ArtifactCount);

        // /api/notes/tree sees ONLY the readable note in LearningCurriculums (not in general Notes, and never privateNote)
        var patTree = await readPatClient.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(patTree);
        Assert.Empty(patTree.Notes);
        Assert.NotNull(patTree.LearningCurriculums);
        var treeCurr = Assert.Single(patTree.LearningCurriculums);
        var treeMod = Assert.Single(treeCurr.Modules);
        Assert.Equal(2, treeMod.Topics.Count);

        var treePrivateTopic = treeMod.Topics.Single(t => t.Id == topicPrivate.Id);
        Assert.Empty(treePrivateTopic.Notes);
        Assert.Empty(treePrivateTopic.Artifacts);

        var treePublicTopic = treeMod.Topics.Single(t => t.Id == topicPublic.Id);
        var visibleNote = Assert.Single(treePublicTopic.Notes);
        Assert.Equal(publicNote.Id, visibleNote.Id);
        var visibleAtt = Assert.Single(treePublicTopic.Artifacts);
        Assert.Equal(publicTopicAttachment.Id, visibleAtt.Id);

        // PAT gets 404 on private note and its attachments, 200 on readable note and public topic attachment
        Assert.Equal(HttpStatusCode.NotFound, (await readPatClient.GetAsync($"/api/notes/{privateNote.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await readPatClient.GetAsync(privateNoteAttachment.Url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await readPatClient.GetAsync(privateTopicAttachment.Url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await readPatClient.GetAsync(hiddenDirectAttachment.Url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await readPatClient.GetAsync($"/api/attachments/{privateTopicAttachment.Id}/text")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await readPatClient.GetAsync($"/api/notes/{publicNote.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await readPatClient.GetAsync(publicTopicAttachment.Url)).StatusCode);

        var patTopicAttList = await readPatClient.GetFromJsonAsync<List<AttachmentDto>>($"/api/attachments?learningTopicId={topicPublic.Id}");
        Assert.NotNull(patTopicAttList);
        Assert.Single(patTopicAttList);
        Assert.Equal(publicTopicAttachment.Id, patTopicAttList[0].Id);

        var patPrivateTopicAttList = await readPatClient.GetFromJsonAsync<List<AttachmentDto>>($"/api/attachments?learningTopicId={topicPrivate.Id}");
        Assert.NotNull(patPrivateTopicAttList);
        Assert.Empty(patPrivateTopicAttList);

        var patSearchNotes = await readPatClient.GetFromJsonAsync<List<NoteSummaryDto>>("/api/notes?q=notes");
        Assert.NotNull(patSearchNotes);
        Assert.DoesNotContain(patSearchNotes, n => n.Id == privateNote.Id);

        var patKnowledgeSearch = await readPatClient.GetAsync("/api/knowledge/search?q=Confidential");
        Assert.Equal(HttpStatusCode.OK, patKnowledgeSearch.StatusCode);
        var patKnowledgeJson = await patKnowledgeSearch.Content.ReadAsStringAsync();
        Assert.DoesNotContain(privateNote.Title, patKnowledgeJson, StringComparison.Ordinal);

        // PAT with notes:read ONLY (no learning:read) cannot call /api/learning/curriculums and sees empty LearningCurriculums
        var notesOnlyPat = await (await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Notes Only", ["notes:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(notesOnlyPat);

        using var notesOnlyClient = factory.CreateClient();
        notesOnlyClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", notesOnlyPat.Secret);

        Assert.Equal(HttpStatusCode.Forbidden, (await notesOnlyClient.GetAsync("/api/learning/curriculums")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await notesOnlyClient.GetAsync($"/api/learning/curriculums/{curr.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await notesOnlyClient.GetAsync($"/api/notes/{publicNote.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await notesOnlyClient.GetAsync(publicTopicAttachment.Url)).StatusCode);

        var notesOnlyTree = await notesOnlyClient.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(notesOnlyTree);
        Assert.NotNull(notesOnlyTree.LearningCurriculums);
        Assert.Empty(notesOnlyTree.LearningCurriculums);
        Assert.Empty(notesOnlyTree.Notes);

        // PAT without learning:write cannot POST/PUT learning curriculums, modules, or topics
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await readPatClient.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Blocked"))).StatusCode);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await readPatClient.PutAsJsonAsync($"/api/learning/curriculums/{curr.Id}", new UpdateCurriculumRequest(Title: "Blocked"))).StatusCode);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await readPatClient.PutAsJsonAsync($"/api/learning/modules/{mod.Id}", new UpdateLearningModuleRequest(Title: "Blocked"))).StatusCode);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await readPatClient.PutAsJsonAsync($"/api/learning/topics/{topicPublic.Id}", new UpdateLearningTopicRequest(Title: "Blocked"))).StatusCode);

        // PAT with learning:read + learning:write (WITHOUT notes:read): PUT responses must hide notes (NoteCount == 0) & private artifacts
        var writePat = await (await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Learning Writer", ["learning:read", "learning:write"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(writePat);

        using var writePatClient = factory.CreateClient();
        writePatClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", writePat.Secret);
        var patCreateRes = await writePatClient.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Agent Created"));
        Assert.Equal(HttpStatusCode.Created, patCreateRes.StatusCode);

        var writeCurrPut = await writePatClient.PutAsJsonAsync(
            $"/api/learning/curriculums/{curr.Id}",
            new UpdateCurriculumRequest(Description: "Updated by agent without notes:read"));
        Assert.Equal(HttpStatusCode.OK, writeCurrPut.StatusCode);
        var writeCurrPutDto = await writeCurrPut.Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(writeCurrPutDto);
        Assert.Equal(0, writeCurrPutDto.NoteCount);
        Assert.Equal(1, writeCurrPutDto.ArtifactCount);
        Assert.Equal(0, writeCurrPutDto.Modules.Single().Topics.Single(t => t.Id == topicPrivate.Id).ArtifactCount);

        var writeModPut = await writePatClient.PutAsJsonAsync(
            $"/api/learning/modules/{mod.Id}",
            new UpdateLearningModuleRequest(Description: "Updated module"));
        Assert.Equal(HttpStatusCode.OK, writeModPut.StatusCode);
        var writeModPutDto = await writeModPut.Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(writeModPutDto);
        Assert.Equal(0, writeModPutDto.Topics.Single(t => t.Id == topicPrivate.Id).NoteCount);
        Assert.Equal(0, writeModPutDto.Topics.Single(t => t.Id == topicPrivate.Id).ArtifactCount);
        Assert.Equal(0, writeModPutDto.Topics.Single(t => t.Id == topicPublic.Id).NoteCount);
        Assert.Equal(1, writeModPutDto.Topics.Single(t => t.Id == topicPublic.Id).ArtifactCount);

        var writeTopicPublicPut = await writePatClient.PutAsJsonAsync(
            $"/api/learning/topics/{topicPublic.Id}",
            new UpdateLearningTopicRequest(Description: "Updated public topic"));
        Assert.Equal(HttpStatusCode.OK, writeTopicPublicPut.StatusCode);
        var writeTopicPublicDto = await writeTopicPublicPut.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(writeTopicPublicDto);
        Assert.Equal(0, writeTopicPublicDto.NoteCount);
        Assert.Equal(1, writeTopicPublicDto.ArtifactCount);

        var writeTopicPrivatePut = await writePatClient.PutAsJsonAsync(
            $"/api/learning/topics/{topicPrivate.Id}",
            new UpdateLearningTopicRequest(Description: "Updated private topic"));
        Assert.Equal(HttpStatusCode.OK, writeTopicPrivatePut.StatusCode);
        var writeTopicPrivateDto = await writeTopicPrivatePut.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(writeTopicPrivateDto);
        Assert.Equal(0, writeTopicPrivateDto.NoteCount);
        Assert.Equal(0, writeTopicPrivateDto.ArtifactCount);

        // PAT with notes:read + learning:read + learning:write: PUT responses must only count AllowAgentRead notes/artifacts
        var fullPat = await (await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Full Learning Agent", ["notes:read", "learning:read", "learning:write"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(fullPat);

        using var fullPatClient = factory.CreateClient();
        fullPatClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", fullPat.Secret);

        var fullCurrPut = await (await fullPatClient.PutAsJsonAsync(
            $"/api/learning/curriculums/{curr.Id}",
            new UpdateCurriculumRequest(Description: "Updated by full agent")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(fullCurrPut);
        Assert.Equal(1, fullCurrPut.NoteCount);
        Assert.Equal(1, fullCurrPut.ArtifactCount);

        var fullModPut = await (await fullPatClient.PutAsJsonAsync(
            $"/api/learning/modules/{mod.Id}",
            new UpdateLearningModuleRequest(Description: "Updated module by full agent")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(fullModPut);
        Assert.Equal(0, fullModPut.Topics.Single(t => t.Id == topicPrivate.Id).NoteCount);
        Assert.Equal(0, fullModPut.Topics.Single(t => t.Id == topicPrivate.Id).ArtifactCount);
        Assert.Equal(1, fullModPut.Topics.Single(t => t.Id == topicPublic.Id).NoteCount);
        Assert.Equal(1, fullModPut.Topics.Single(t => t.Id == topicPublic.Id).ArtifactCount);

        var fullTopicPrivatePut = await (await fullPatClient.PutAsJsonAsync(
            $"/api/learning/topics/{topicPrivate.Id}",
            new UpdateLearningTopicRequest(Description: "Updated private topic by full agent")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(fullTopicPrivatePut);
        Assert.Equal(0, fullTopicPrivatePut.NoteCount);
        Assert.Equal(0, fullTopicPrivatePut.ArtifactCount);

        var fullTopicPublicPut = await (await fullPatClient.PutAsJsonAsync(
            $"/api/learning/topics/{topicPublic.Id}",
            new UpdateLearningTopicRequest(Description: "Updated public topic by full agent")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(fullTopicPublicPut);
        Assert.Equal(1, fullTopicPublicPut.NoteCount);
        Assert.Equal(1, fullTopicPublicPut.ArtifactCount);

        // PAT cannot DELETE (HumanJwtOnlyPolicy)
        Assert.Equal(HttpStatusCode.Unauthorized, (await writePatClient.DeleteAsync($"/api/learning/curriculums/{curr.Id}")).StatusCode);
    }

    [Fact]
    public async Task DeleteCurriculum_PreservesLinkedNotesWithNullLink()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Category Theory")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);

        var mod = await (await client.PostAsJsonAsync(
            $"/api/learning/curriculums/{curr.Id}/modules",
            new CreateLearningModuleRequest("Functors")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);

        var topic = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Natural Transformations")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topic);

        var topicNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Nat Trans Notes", null, "Commutative squares", LearningTopicId: topic.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(topicNote);

        var currNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Reading List", null, "Mac Lane", LearningCurriculumId: curr.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(currNote);

        // Delete curriculum -> 204
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/curriculums/{curr.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/learning/curriculums/{curr.Id}")).StatusCode);

        // Linked notes remain intact with null learning links
        var preservedTopicNote = await client.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{topicNote.Id}");
        Assert.NotNull(preservedTopicNote);
        Assert.Null(preservedTopicNote.LearningCurriculumId);
        Assert.Null(preservedTopicNote.LearningTopicId);
        Assert.Equal(NoteLinkKinds.General, preservedTopicNote.LinkKind);
        Assert.Equal("Commutative squares", preservedTopicNote.Content);

        var preservedCurrNote = await client.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{currNote.Id}");
        Assert.NotNull(preservedCurrNote);
        Assert.Null(preservedCurrNote.LearningCurriculumId);
        Assert.Null(preservedCurrNote.LearningTopicId);
        Assert.Equal(NoteLinkKinds.General, preservedCurrNote.LinkKind);

        var tree = await client.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(tree);
        Assert.NotNull(tree.LearningCurriculums);
        Assert.Empty(tree.LearningCurriculums);
        Assert.Equal(2, tree.Notes.Count);
    }

    [Fact]
    public async Task NestedCreate_CrossModuleMove_DeleteModulePrereqCleanup_AndMasteryDecay()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // 1. Nested curriculum creation with TempKey & PrerequisiteTempKeys
        var nestedCreateRes = await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Compilers",
                "From lexing to codegen",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "Frontend",
                        Topics:
                        [
                            new CreateCurriculumTopicInput("Lexing", TempKey: "lex"),
                            new CreateCurriculumTopicInput("Parsing", TempKey: "parse", PrerequisiteTempKeys: ["lex"]),
                        ]),
                    new CreateCurriculumModuleInput(
                        "Backend",
                        Topics:
                        [
                            new CreateCurriculumTopicInput("IR & Codegen", TempKey: "ir", PrerequisiteTempKeys: ["parse"]),
                        ]),
                ]));
        Assert.Equal(HttpStatusCode.Created, nestedCreateRes.StatusCode);
        var created = await nestedCreateRes.Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(created);
        Assert.Equal(2, created.ModuleCount);
        Assert.Equal(3, created.TopicCount);

        var mod1 = created.Modules[0];
        var mod2 = created.Modules[1];
        var lexTopic = mod1.Topics[0];
        var parseTopic = mod1.Topics[1];
        var irTopic = mod2.Topics[0];
        Assert.Equal([lexTopic.Id], parseTopic.PrerequisiteTopicIds);
        Assert.Equal([parseTopic.Id], irTopic.PrerequisiteTopicIds);

        // Reject cyclic & unknown TempKeys on nested creation
        var cyclicNestedRes = await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Broken Cycle",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "M1",
                        Topics:
                        [
                            new CreateCurriculumTopicInput("A", TempKey: "a", PrerequisiteTempKeys: ["b"]),
                            new CreateCurriculumTopicInput("B", TempKey: "b", PrerequisiteTempKeys: ["a"]),
                        ]),
                ]));
        Assert.Equal(HttpStatusCode.BadRequest, cyclicNestedRes.StatusCode);

        var unknownKeyNestedRes = await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Unknown Key",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "M1",
                        Topics: [new CreateCurriculumTopicInput("A", PrerequisiteTempKeys: ["missing"])]),
                ]));
        Assert.Equal(HttpStatusCode.BadRequest, unknownKeyNestedRes.StatusCode);

        // 2. Cross-module move via UpdateLearningTopicRequest.ModuleId
        var movedRes = await client.PutAsJsonAsync(
            $"/api/learning/topics/{parseTopic.Id}",
            new UpdateLearningTopicRequest(ModuleId: mod2.Id));
        Assert.Equal(HttpStatusCode.OK, movedRes.StatusCode);
        var movedTopic = await movedRes.Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(movedTopic);
        Assert.Equal(mod2.Id, movedTopic.ModuleId);

        // Reject cross-curriculum move (400) and nonexistent target module (404)
        var otherCurr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Other Curriculum")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(otherCurr);
        var otherMod = await (await client.PostAsJsonAsync(
            $"/api/learning/curriculums/{otherCurr.Id}/modules",
            new CreateLearningModuleRequest("Other Mod")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(otherMod);

        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await client.PutAsJsonAsync($"/api/learning/topics/{parseTopic.Id}", new UpdateLearningTopicRequest(ModuleId: otherMod.Id))).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await client.PutAsJsonAsync($"/api/learning/topics/{parseTopic.Id}", new UpdateLearningTopicRequest(ModuleId: Guid.NewGuid()))).StatusCode);

        // 3. DeleteModuleAsync cleans up deleted topic IDs from remaining topics' prerequisites
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/modules/{mod1.Id}")).StatusCode);

        // 4. Overdue mastery decay in GET /api/learning/curriculums/{id} and ComputeEffectiveMasteryPercent
        var fixedNow = new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
        Assert.Equal(90.00m, LearningService.ComputeEffectiveMasteryPercent(90.00m, fixedNow.AddDays(3), fixedNow));
        Assert.Equal(
            Math.Round(90.00m * (decimal)Math.Exp(-0.4), 2, MidpointRounding.AwayFromZero),
            LearningService.ComputeEffectiveMasteryPercent(90.00m, fixedNow.AddDays(-10), fixedNow));
        Assert.Equal(31.50m, LearningService.ComputeEffectiveMasteryPercent(90.00m, fixedNow.AddDays(-100), fixedNow));

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.TopicMasteryStates.Add(new TopicMasteryState
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                TargetKind = "learning_topic",
                TargetId = parseTopic.Id,
                MasteryPercent = 90.00m,
                AttemptCount = 3,
                LastAssessedAt = now.AddDays(-15),
                NextReviewAt = now.AddDays(-10),
                IntervalDays = 5.00m,
                EaseFactor = 2.50m,
                WeakConceptsJson = "[]",
                UpdatedAt = now.AddDays(-15),
            });
            await db.SaveChangesAsync();
        }

        var refreshed = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{created.Id}");
        Assert.NotNull(refreshed);
        var remainingMod = Assert.Single(refreshed.Modules);
        Assert.Equal(mod2.Id, remainingMod.Id);
        var refreshedParse = remainingMod.Topics.Single(t => t.Id == parseTopic.Id);
        Assert.Empty(refreshedParse.PrerequisiteTopicIds);
        Assert.NotNull(refreshedParse.MasteryPercent);
        Assert.NotNull(refreshedParse.EffectiveMasteryPercent);
        Assert.Equal(refreshedParse.MasteryPercent, refreshedParse.EffectiveMasteryPercent);
        Assert.InRange(refreshedParse.EffectiveMasteryPercent!.Value, 70.00m, 85.00m);
    }

    [Fact]
    public async Task LearningValidation_RejectsInvalidColorsStatusesMasteryTargetsAndLinks()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Invalid curriculum fields
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("   "))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Valid", Color: "red"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Valid", Color: "#12345"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Valid", Status: "paused"))).StatusCode);

        var curr = await (await client.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Valid")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);

        // Invalid module fields
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/learning/curriculums/{curr.Id}/modules", new CreateLearningModuleRequest("  "))).StatusCode);
        var mod = await (await client.PostAsJsonAsync($"/api/learning/curriculums/{curr.Id}/modules", new CreateLearningModuleRequest("Mod 1")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);

        // Invalid topic fields
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/learning/modules/{mod.Id}/topics", new CreateLearningTopicRequest(""))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/learning/modules/{mod.Id}/topics", new CreateLearningTopicRequest("T", Status: "done"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/learning/modules/{mod.Id}/topics", new CreateLearningTopicRequest("T", TargetMasteryPercent: -1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/learning/modules/{mod.Id}/topics", new CreateLearningTopicRequest("T", TargetMasteryPercent: 101))).StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await client.PostAsJsonAsync(
                $"/api/learning/modules/{mod.Id}/topics",
                new CreateLearningTopicRequest("T", ExternalLinks: [new TopicExternalLinkDto("Bad", "javascript:alert(1)")]))).StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await client.PostAsJsonAsync(
                $"/api/learning/modules/{mod.Id}/topics",
                new CreateLearningTopicRequest("T", ExternalLinks: [new TopicExternalLinkDto("Bad", "not-a-url")]))).StatusCode);

        var tooManyLinks = Enumerable.Range(1, 51)
            .Select(i => new TopicExternalLinkDto($"Link {i}", $"https://example.com/{i}"))
            .ToList();
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await client.PostAsJsonAsync(
                $"/api/learning/modules/{mod.Id}/topics",
                new CreateLearningTopicRequest("T", ExternalLinks: tooManyLinks))).StatusCode);
    }
}
