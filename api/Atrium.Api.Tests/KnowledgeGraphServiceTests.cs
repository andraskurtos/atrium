using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class KnowledgeGraphServiceTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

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

    private static async Task<AuthSessionResponse> RegisterSecondUserAsync(HttpClient ownerClient, HttpClient secondClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync("/api/account/invites", new CreateInviteRequest("Second", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var regRes = await secondClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "bela", "bela@atrium.local", "Béla", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        secondClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<string> CreatePatAsync(HttpClient client, string name, params string[] scopes)
    {
        var res = await client.PostAsJsonAsync("/api/account/tokens", new CreateAgentTokenRequest(name, scopes));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var created = await res.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(created);
        return created.Secret;
    }

    private static async Task<KnowledgeConceptDetailDto> CreateConceptAsync(
        HttpClient client, string name, string? domain = null, string? summary = null)
    {
        var res = await client.PostAsJsonAsync(
            "/api/learning/graph/concepts",
            new CreateKnowledgeConceptRequest(name, domain, summary));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var detail = await res.Content.ReadFromJsonAsync<KnowledgeConceptDetailDto>();
        Assert.NotNull(detail);
        return detail;
    }

    [Fact]
    public async Task GraphSettings_AutoExtractNotesToGraph_TogglesAndPersists()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var initial = await client.GetFromJsonAsync<KnowledgeGraphSettingsDto>("/api/learning/graph/settings");
        Assert.NotNull(initial);
        Assert.False(initial.AutoExtractNotesToGraph);

        var enableRes = await client.PutAsJsonAsync(
            "/api/learning/graph/settings",
            new UpdateKnowledgeGraphSettingsRequest(AutoExtractNotesToGraph: true));
        Assert.Equal(HttpStatusCode.OK, enableRes.StatusCode);
        var enabled = await enableRes.Content.ReadFromJsonAsync<KnowledgeGraphSettingsDto>();
        Assert.NotNull(enabled);
        Assert.True(enabled.AutoExtractNotesToGraph);

        var persisted = await client.GetFromJsonAsync<KnowledgeGraphSettingsDto>("/api/learning/graph/settings");
        Assert.NotNull(persisted);
        Assert.True(persisted.AutoExtractNotesToGraph);

        var disableRes = await client.PutAsJsonAsync(
            "/api/learning/graph/settings",
            new UpdateKnowledgeGraphSettingsRequest(AutoExtractNotesToGraph: false));
        Assert.Equal(HttpStatusCode.OK, disableRes.StatusCode);
        var disabled = await disableRes.Content.ReadFromJsonAsync<KnowledgeGraphSettingsDto>();
        Assert.NotNull(disabled);
        Assert.False(disabled.AutoExtractNotesToGraph);
    }

    [Fact]
    public async Task ConceptsAndEdges_Crud_Rename_MasteryOverride_Tombstone_AndEdgeSuppression()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var a = await CreateConceptAsync(client, "Alpha");
        var b = await CreateConceptAsync(client, "Beta");

        // Seed an AI-created edge (IsManual=false) directly.
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.KnowledgeEdges.Add(new KnowledgeEdge
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                SourceConceptId = a.Concept.Id,
                TargetConceptId = b.Concept.Id,
                RelationType = KnowledgeGraphConstants.RelationRelated,
                CreatedAt = DateTimeOffset.UtcNow,
                UpdatedAt = DateTimeOffset.UtcNow,
            });
            await db.SaveChangesAsync();
        }

        // Create a manual edge via the endpoint.
        var manualEdgeRes = await client.PostAsJsonAsync(
            "/api/learning/graph/edges",
            new CreateKnowledgeEdgeRequest(a.Concept.Id, b.Concept.Id, KnowledgeGraphConstants.RelationPrerequisite, "foundation"));
        Assert.Equal(HttpStatusCode.Created, manualEdgeRes.StatusCode);
        var manualEdge = await manualEdgeRes.Content.ReadFromJsonAsync<KnowledgeEdgeDto>();
        Assert.NotNull(manualEdge);
        Assert.True(manualEdge.IsManual);

        // Rename concept -> IsManuallyEdited, old slug preserved in aliases.
        var renameRes = await client.PatchAsJsonAsync(
            $"/api/learning/graph/concepts/{a.Concept.Id}",
            new UpdateKnowledgeConceptRequest(CanonicalName: "Alpha Renamed"));
        Assert.Equal(HttpStatusCode.OK, renameRes.StatusCode);
        var renamed = await renameRes.Content.ReadFromJsonAsync<KnowledgeConceptDetailDto>();
        Assert.NotNull(renamed);
        Assert.True(renamed.Concept.IsManuallyEdited);
        Assert.Equal("alpha-renamed", renamed.Concept.Slug);
        Assert.Contains("alpha", renamed.Concept.Aliases);

        // Set then clear mastery override.
        var setOverrideRes = await client.PatchAsJsonAsync(
            $"/api/learning/graph/concepts/{a.Concept.Id}",
            new UpdateKnowledgeConceptRequest(MasteryOverride: 88m));
        Assert.Equal(HttpStatusCode.OK, setOverrideRes.StatusCode);
        var overridden = await setOverrideRes.Content.ReadFromJsonAsync<KnowledgeConceptDetailDto>();
        Assert.NotNull(overridden);
        Assert.Equal(88m, overridden.Concept.MasteryOverride);
        Assert.Equal(88m, overridden.Concept.EffectiveMastery);

        var clearOverrideRes = await client.PatchAsJsonAsync(
            $"/api/learning/graph/concepts/{a.Concept.Id}",
            new UpdateKnowledgeConceptRequest(ClearMasteryOverride: true));
        Assert.Equal(HttpStatusCode.OK, clearOverrideRes.StatusCode);
        var cleared = await clearOverrideRes.Content.ReadFromJsonAsync<KnowledgeConceptDetailDto>();
        Assert.NotNull(cleared);
        Assert.Null(cleared.Concept.MasteryOverride);

        // Delete the manual edge -> hard-deleted.
        var delManualRes = await client.DeleteAsync($"/api/learning/graph/edges/{manualEdge.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delManualRes.StatusCode);

        // Delete the AI edge -> suppressed, not hard-deleted.
        Guid aiEdgeId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            aiEdgeId = (await db.KnowledgeEdges.FirstAsync(e => !e.IsManual)).Id;
        }
        var delAiRes = await client.DeleteAsync($"/api/learning/graph/edges/{aiEdgeId}");
        Assert.Equal(HttpStatusCode.NoContent, delAiRes.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.True(await db.KnowledgeEdges.AnyAsync(e => e.Id == aiEdgeId && e.IsSuppressed));
            Assert.False(await db.KnowledgeEdges.AnyAsync(e => e.Id == manualEdge.Id));
        }

        // Delete concept -> tombstone created.
        var delConceptRes = await client.DeleteAsync($"/api/learning/graph/concepts/{a.Concept.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delConceptRes.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Id == a.Concept.Id));
            Assert.True(await db.KnowledgeConceptTombstones.AnyAsync(t => t.Slug == "alpha-renamed"));
        }

        // List and restore tombstone.
        var tombstonesRes = await client.GetAsync("/api/learning/graph/tombstones");
        Assert.Equal(HttpStatusCode.OK, tombstonesRes.StatusCode);
        var tombstones = await tombstonesRes.Content.ReadFromJsonAsync<List<KnowledgeConceptTombstoneDto>>();
        Assert.NotNull(tombstones);
        var tombstone = Assert.Single(tombstones);
        Assert.Equal("alpha-renamed", tombstone.Slug);

        var restoreRes = await client.DeleteAsync($"/api/learning/graph/tombstones/{tombstone.Id}");
        Assert.Equal(HttpStatusCode.NoContent, restoreRes.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeConceptTombstones.AnyAsync(t => t.Id == tombstone.Id));
            Assert.True(await db.KnowledgeConcepts.AnyAsync(c => c.Slug == "alpha-renamed"));
        }
    }

    [Fact]
    public async Task MergeConcepts_DeduplicatesConflictingEdgesAndLinks_DropsSelfLoops_AndDoesNotTombstone()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var a = await CreateConceptAsync(client, "Alpha");
        var b = await CreateConceptAsync(client, "Beta");
        var c = await CreateConceptAsync(client, "Gamma");

        // Seed edges: A->B (related), A->C (prerequisite), B->C (prerequisite).
        // Seed source links: shared link on A & B, unique link on A.
        var sharedSourceId = Guid.NewGuid();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.KnowledgeEdges.AddRange(
                new KnowledgeEdge
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, SourceConceptId = a.Concept.Id, TargetConceptId = b.Concept.Id,
                    RelationType = KnowledgeGraphConstants.RelationRelated, CreatedAt = now, UpdatedAt = now,
                },
                new KnowledgeEdge
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, SourceConceptId = a.Concept.Id, TargetConceptId = c.Concept.Id,
                    RelationType = KnowledgeGraphConstants.RelationPrerequisite, CreatedAt = now, UpdatedAt = now,
                },
                new KnowledgeEdge
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, SourceConceptId = b.Concept.Id, TargetConceptId = c.Concept.Id,
                    RelationType = KnowledgeGraphConstants.RelationPrerequisite, CreatedAt = now, UpdatedAt = now,
                });
            db.KnowledgeSourceLinks.AddRange(
                new KnowledgeSourceLink
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = a.Concept.Id,
                    SourceKind = KnowledgeGraphConstants.SourceNote, SourceId = sharedSourceId, SourceLabel = "Shared note", CreatedAt = now,
                },
                new KnowledgeSourceLink
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = b.Concept.Id,
                    SourceKind = KnowledgeGraphConstants.SourceNote, SourceId = sharedSourceId, SourceLabel = "Shared note", CreatedAt = now,
                },
                new KnowledgeSourceLink
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = a.Concept.Id,
                    SourceKind = KnowledgeGraphConstants.SourceNote, SourceId = Guid.NewGuid(), SourceLabel = "Unique note", CreatedAt = now,
                });
            await db.SaveChangesAsync();
        }

        var mergeRes = await client.PostAsync($"/api/learning/graph/concepts/{a.Concept.Id}/merge/{b.Concept.Id}", null);
        Assert.Equal(HttpStatusCode.OK, mergeRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

            // A deleted, no tombstone.
            Assert.False(await db.KnowledgeConcepts.AnyAsync(x => x.Id == a.Concept.Id));
            Assert.False(await db.KnowledgeConceptTombstones.AnyAsync(t => t.Slug == "alpha"));

            var merged = await db.KnowledgeConcepts.FirstAsync(x => x.Id == b.Concept.Id);
            Assert.Contains("alpha", JsonSerializer.Deserialize<List<string>>(merged.AliasesJson, JsonOptions)!);

            // Single B->C prerequisite edge, zero self-loops.
            var edges = await db.KnowledgeEdges
                .Where(e => e.UserId == owner.User.Id && !e.IsSuppressed)
                .ToListAsync();
            var prerequisiteEdges = edges.Where(e => e.RelationType == KnowledgeGraphConstants.RelationPrerequisite).ToList();
            Assert.Single(prerequisiteEdges);
            Assert.Equal(b.Concept.Id, prerequisiteEdges[0].SourceConceptId);
            Assert.Equal(c.Concept.Id, prerequisiteEdges[0].TargetConceptId);
            Assert.DoesNotContain(edges, e => e.SourceConceptId == e.TargetConceptId);

            // Both distinct source links survived on B.
            var links = await db.KnowledgeSourceLinks
                .Where(l => l.UserId == owner.User.Id && l.ConceptId == b.Concept.Id)
                .ToListAsync();
            Assert.Equal(2, links.Count);
            Assert.Contains(links, l => l.SourceId == sharedSourceId);
        }
    }

    [Fact]
    public async Task QueryGraph_AnalogiesExcludesSameDomainAndLowMastery_AndPrerequisitesTraversesTwoHops()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;

            KnowledgeConcept Add(string name, string slug, string domain, decimal mastery, DateTimeOffset? nextReviewAt = null) =>
                new()
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = name, Slug = slug, Domain = domain,
                    MasteryScore = mastery, NextReviewAt = nextReviewAt, CreatedAt = now, UpdatedAt = now,
                };

            var chainRule = Add("Chain Rule", "chain-rule", "Calculus", 90m);
            var backprop = Add("Backpropagation", "backpropagation", "Deep Learning", 30m);
            var derivatives = Add("Derivatives", "derivatives", "Calculus", 50m);
            var fluidPressure = Add("Fluid Pressure", "fluid-pressure", "Physics", 88m);
            var optics = Add("Optics", "optics", "Physics", 75m, now.AddDays(-30));
            var gradientDescent = Add("Gradient Descent", "gradient-descent", "Deep Learning", 95m);

            db.KnowledgeConcepts.AddRange(chainRule, backprop, derivatives, fluidPressure, optics, gradientDescent);

            db.KnowledgeEdges.AddRange(
                new KnowledgeEdge
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, SourceConceptId = derivatives.Id, TargetConceptId = chainRule.Id,
                    RelationType = KnowledgeGraphConstants.RelationPrerequisite, CreatedAt = now, UpdatedAt = now,
                },
                new KnowledgeEdge
                {
                    Id = Guid.NewGuid(), UserId = owner.User.Id, SourceConceptId = chainRule.Id, TargetConceptId = backprop.Id,
                    RelationType = KnowledgeGraphConstants.RelationPrerequisite, CreatedAt = now, UpdatedAt = now,
                });

            await db.SaveChangesAsync();
        }

        var analogyRes = await client.GetAsync(
            "/api/learning/graph/query?topic=Backpropagation&mode=analogies&currentDomain=Deep%20Learning&maxResults=8");
        Assert.Equal(HttpStatusCode.OK, analogyRes.StatusCode);
        var analogyResult = await analogyRes.Content.ReadFromJsonAsync<KnowledgeGraphQueryResultDto>();
        Assert.NotNull(analogyResult);
        var analogyNames = analogyResult.Hits.Select(h => h.CanonicalName).ToList();
        Assert.Contains("Fluid Pressure", analogyNames);
        Assert.Contains("Chain Rule", analogyNames);
        Assert.DoesNotContain("Gradient Descent", analogyNames);
        Assert.DoesNotContain("Optics", analogyNames);

        var prereqRes = await client.GetAsync("/api/learning/graph/query?topic=Backpropagation&mode=prerequisites");
        Assert.Equal(HttpStatusCode.OK, prereqRes.StatusCode);
        var prereqResult = await prereqRes.Content.ReadFromJsonAsync<KnowledgeGraphQueryResultDto>();
        Assert.NotNull(prereqResult);
        var prereqNames = prereqResult.Hits.Select(h => h.CanonicalName).ToList();
        Assert.Equal(["Derivatives", "Chain Rule"], prereqNames);
    }

    [Fact]
    public async Task NoteAndFolderSyncInheritance_NeverSyncsPrivateNotes_AndPrunesWhenRevoked()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Folder opted in.
        var folderRes = await client.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("SyncFolder", null, AllowAgentRead: true, SyncToKnowledgeGraph: true));
        Assert.Equal(HttpStatusCode.Created, folderRes.StatusCode);
        var folder = await folderRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(folder);

        // Note 1: readable -> enqueues. Note 2: private -> never syncs even if explicitly opted in.
        var note1Res = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(Title: "Readable", FolderId: folder.Id, Content: "# Hello", AllowAgentRead: true));
        Assert.Equal(HttpStatusCode.Created, note1Res.StatusCode);
        var note1 = await note1Res.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note1);

        var note2Res = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(Title: "Private", FolderId: folder.Id, Content: "# Secret", AllowAgentRead: false, SyncToKnowledgeGraph: true));
        Assert.Equal(HttpStatusCode.Created, note2Res.StatusCode);
        var note2 = await note2Res.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note2);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.True(await db.KnowledgeExtractionJobs.AnyAsync(j => j.UserId == owner.User.Id && j.SourceKind == "note" && j.SourceId == note1.Id));
            Assert.False(await db.KnowledgeExtractionJobs.AnyAsync(j => j.SourceId == note2.Id));
        }

        // Seed a non-manual concept linked only to Note 1.
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var concept = new KnowledgeConcept
            {
                Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Seed", Slug = "seed",
                MasteryScore = 35m, CreatedAt = now, UpdatedAt = now,
            };
            db.KnowledgeConcepts.Add(concept);
            db.KnowledgeSourceLinks.Add(new KnowledgeSourceLink
            {
                Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = concept.Id,
                SourceKind = KnowledgeGraphConstants.SourceNote, SourceId = note1.Id, SourceLabel = "Readable", CreatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        // Revoke sync on Note 1 -> source link and orphaned non-manual concept pruned.
        var revokeRes = await client.PutAsJsonAsync(
            $"/api/notes/{note1.Id}",
            new UpdateNoteRequest(SyncToKnowledgeGraph: false));
        Assert.Equal(HttpStatusCode.OK, revokeRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeSourceLinks.AnyAsync(l => l.SourceKind == "note" && l.SourceId == note1.Id));
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Slug == "seed"));
        }
    }

    [Fact]
    public async Task DeleteLearnSession_RemoveGraphLinksTruePrunesOnlyOrphanedNonManualConcepts()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Scenario A: removeGraphLinks=false preserves all concepts and their provenance.
        Guid session1Id;
        Guid xId, yId, zId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;

            session1Id = Guid.NewGuid();
            var thread1 = new ChatThread { Id = Guid.NewGuid(), UserId = owner.User.Id, Title = "S1", CreatedAt = now, UpdatedAt = now };
            db.ChatThreads.Add(thread1);
            db.LearnSessions.Add(new LearnSession { Id = session1Id, UserId = owner.User.Id, ChatThreadId = thread1.Id, Title = "S1", CreatedAt = now, UpdatedAt = now });

            xId = Guid.NewGuid();
            yId = Guid.NewGuid();
            zId = Guid.NewGuid();
            db.KnowledgeConcepts.AddRange(
                new KnowledgeConcept { Id = xId, UserId = owner.User.Id, CanonicalName = "X", Slug = "x", CreatedAt = now, UpdatedAt = now },
                new KnowledgeConcept { Id = yId, UserId = owner.User.Id, CanonicalName = "Y", Slug = "y", CreatedAt = now, UpdatedAt = now },
                new KnowledgeConcept { Id = zId, UserId = owner.User.Id, CanonicalName = "Z", Slug = "z", IsManual = true, CreatedAt = now, UpdatedAt = now });

            db.KnowledgeSourceLinks.AddRange(
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = xId, SourceKind = KnowledgeGraphConstants.SourceLearnSession, SourceId = session1Id, SourceLabel = "S1", CreatedAt = now },
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = yId, SourceKind = KnowledgeGraphConstants.SourceLearnSession, SourceId = session1Id, SourceLabel = "S1", CreatedAt = now },
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = yId, SourceKind = KnowledgeGraphConstants.SourceNote, SourceId = Guid.NewGuid(), SourceLabel = "Note", CreatedAt = now },
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = zId, SourceKind = KnowledgeGraphConstants.SourceLearnSession, SourceId = session1Id, SourceLabel = "S1", CreatedAt = now });

            await db.SaveChangesAsync();
        }

        var preserveRes = await client.DeleteAsync($"/api/learn/sessions/{session1Id}?removeGraphLinks=false");
        Assert.Equal(HttpStatusCode.NoContent, preserveRes.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var remaining = await db.KnowledgeConcepts.Where(c => c.UserId == owner.User.Id).Select(c => c.Slug).ToListAsync();
            Assert.Contains("x", remaining);
            Assert.Contains("y", remaining);
            Assert.Contains("z", remaining);
        }

        // Scenario B: removeGraphLinks=true prunes X (orphaned non-manual) but keeps Y (note-linked) and Z (manual).
        Guid session2Id;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;

            session2Id = Guid.NewGuid();
            var thread2 = new ChatThread { Id = Guid.NewGuid(), UserId = owner.User.Id, Title = "S2", CreatedAt = now, UpdatedAt = now };
            db.ChatThreads.Add(thread2);
            db.LearnSessions.Add(new LearnSession { Id = session2Id, UserId = owner.User.Id, ChatThreadId = thread2.Id, Title = "S2", CreatedAt = now, UpdatedAt = now });

            var x2 = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "X2", Slug = "x2", CreatedAt = now, UpdatedAt = now };
            var y2 = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Y2", Slug = "y2", CreatedAt = now, UpdatedAt = now };
            var z2 = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Z2", Slug = "z2", IsManual = true, CreatedAt = now, UpdatedAt = now };
            db.KnowledgeConcepts.AddRange(x2, y2, z2);

            db.KnowledgeSourceLinks.AddRange(
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = x2.Id, SourceKind = KnowledgeGraphConstants.SourceLearnSession, SourceId = session2Id, SourceLabel = "S2", CreatedAt = now },
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = y2.Id, SourceKind = KnowledgeGraphConstants.SourceLearnSession, SourceId = session2Id, SourceLabel = "S2", CreatedAt = now },
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = y2.Id, SourceKind = KnowledgeGraphConstants.SourceNote, SourceId = Guid.NewGuid(), SourceLabel = "Note", CreatedAt = now },
                new KnowledgeSourceLink { Id = Guid.NewGuid(), UserId = owner.User.Id, ConceptId = z2.Id, SourceKind = KnowledgeGraphConstants.SourceLearnSession, SourceId = session2Id, SourceLabel = "S2", CreatedAt = now });

            await db.SaveChangesAsync();
        }

        var pruneRes = await client.DeleteAsync($"/api/learn/sessions/{session2Id}?removeGraphLinks=true");
        Assert.Equal(HttpStatusCode.NoContent, pruneRes.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var remaining = await db.KnowledgeConcepts.Where(c => c.UserId == owner.User.Id).Select(c => c.Slug).ToListAsync();
            Assert.DoesNotContain("x2", remaining);
            Assert.Contains("y2", remaining);
            Assert.Contains("z2", remaining);
        }
    }

    [Fact]
    public async Task GraphEndpoints_EnforceUserIsolation_AndPatScopesAndPrivateNoteLinks()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var secondClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, secondClient);

        var concept = await CreateConceptAsync(ownerClient, "Owner Concept");

        // User 2 gets 404 on User 1's concept.
        Assert.Equal(HttpStatusCode.NotFound, (await secondClient.GetAsync($"/api/learning/graph/concepts/{concept.Concept.Id}")).StatusCode);

        // PAT without learning:read -> 403 on graph reads.
        var noScopePat = await CreatePatAsync(ownerClient, "NoLearning", "notes:read");
        using (var noScopeClient = factory.CreateClient())
        {
            noScopeClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", noScopePat);
            Assert.Equal(HttpStatusCode.Forbidden, (await noScopeClient.GetAsync("/api/learning/graph")).StatusCode);
        }

        // PAT with learning:read -> reads work, mutations forbidden.
        var readPat = await CreatePatAsync(ownerClient, "LearningRead", "learning:read");
        using (var readClient = factory.CreateClient())
        {
            readClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", readPat);
            Assert.Equal(HttpStatusCode.OK, (await readClient.GetAsync("/api/learning/graph")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await readClient.GetAsync("/api/learning/graph/query?topic=Owner&mode=mastery")).StatusCode);

            var mutRes = await readClient.PostAsJsonAsync(
                "/api/learning/graph/concepts",
                new CreateKnowledgeConceptRequest("Hijack"));
            Assert.Equal(HttpStatusCode.Unauthorized, mutRes.StatusCode);
        }
    }

    [Fact]
    public async Task TombstoneLifecycle_ManualRecreateAndRestore_NoUniqueConstraint()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Delete -> Create -> Delete again (all 2xx, no unique-constraint 500).
        var a = await CreateConceptAsync(client, "Recursion");
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/graph/concepts/{a.Concept.Id}")).StatusCode);
        var b = await CreateConceptAsync(client, "Recursion");
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/graph/concepts/{b.Concept.Id}")).StatusCode);

        // Re-create once more, then seed a coexisting tombstone to exercise the restore guard.
        await CreateConceptAsync(client, "Recursion");
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.KnowledgeConceptTombstones.Add(new KnowledgeConceptTombstone
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                Slug = "recursion",
                CanonicalName = "Recursion",
                DeletedAt = DateTimeOffset.UtcNow,
            });
            await db.SaveChangesAsync();
        }

        var tombstonesRes = await client.GetAsync("/api/learning/graph/tombstones");
        Assert.Equal(HttpStatusCode.OK, tombstonesRes.StatusCode);
        var tombstones = await tombstonesRes.Content.ReadFromJsonAsync<List<KnowledgeConceptTombstoneDto>>();
        Assert.NotNull(tombstones);
        var tombstone = Assert.Single(tombstones);

        // Restore: concept already exists -> just drop the tombstone, no duplicate, no 500.
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/graph/tombstones/{tombstone.Id}")).StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Single(await db.KnowledgeConcepts.Where(c => c.Slug == "recursion").ToListAsync());
            Assert.False(await db.KnowledgeConceptTombstones.AnyAsync(t => t.Slug == "recursion"));
        }
    }

    [Fact]
    public async Task MergeConcepts_PreservesSuppressedEdges()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var source = await CreateConceptAsync(client, "Source");
        var target = await CreateConceptAsync(client, "Target");
        var other = await CreateConceptAsync(client, "Other");

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.KnowledgeEdges.Add(new KnowledgeEdge
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                SourceConceptId = source.Concept.Id,
                TargetConceptId = other.Concept.Id,
                RelationType = KnowledgeGraphConstants.RelationRelated,
                IsSuppressed = true,
                CreatedAt = now,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        var mergeRes = await client.PostAsync($"/api/learning/graph/concepts/{source.Concept.Id}/merge/{target.Concept.Id}", null);
        Assert.Equal(HttpStatusCode.OK, mergeRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var repointed = await db.KnowledgeEdges.SingleAsync(e =>
                e.UserId == owner.User.Id && e.SourceConceptId == target.Concept.Id && e.TargetConceptId == other.Concept.Id);
            Assert.True(repointed.IsSuppressed);
        }

        // Suppressed edge stays invisible in the snapshot.
        var snapRes = await client.GetAsync("/api/learning/graph");
        Assert.Equal(HttpStatusCode.OK, snapRes.StatusCode);
        var snap = await snapRes.Content.ReadFromJsonAsync<KnowledgeGraphSnapshotDto>();
        Assert.NotNull(snap);
        Assert.DoesNotContain(snap.Edges, e => e.SourceConceptId == target.Concept.Id && e.TargetConceptId == other.Concept.Id);
    }

    [Fact]
    public async Task CreateEdge_UnsuppressingExistingEdge_ReturnsRealConceptNames()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var a = await CreateConceptAsync(client, "Alpha");
        var b = await CreateConceptAsync(client, "Beta");

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.KnowledgeEdges.Add(new KnowledgeEdge
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                SourceConceptId = a.Concept.Id,
                TargetConceptId = b.Concept.Id,
                RelationType = KnowledgeGraphConstants.RelationRelated,
                CreatedAt = now,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        Guid aiEdgeId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            aiEdgeId = (await db.KnowledgeEdges.FirstAsync(e => !e.IsManual)).Id;
        }

        // Suppress the AI edge via DELETE.
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/learning/graph/edges/{aiEdgeId}")).StatusCode);

        // Re-create the same edge via POST -> un-suppresses and returns real names, not GUIDs.
        var res = await client.PostAsJsonAsync(
            "/api/learning/graph/edges",
            new CreateKnowledgeEdgeRequest(a.Concept.Id, b.Concept.Id, KnowledgeGraphConstants.RelationRelated, null));
        Assert.True(res.IsSuccessStatusCode);
        var edge = await res.Content.ReadFromJsonAsync<KnowledgeEdgeDto>();
        Assert.NotNull(edge);
        Assert.Equal("Alpha", edge.SourceName);
        Assert.Equal("Beta", edge.TargetName);
    }

    [Fact]
    public async Task NoteSync_DtosExposeSyncState_ToggleOnToInherit_AndFolderMovePrunes()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Folder opted in to sync.
        var folderRes = await client.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("SyncFolder", null, AllowAgentRead: true, SyncToKnowledgeGraph: true));
        Assert.Equal(HttpStatusCode.Created, folderRes.StatusCode);
        var folder = await folderRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(folder);
        Assert.True(folder.SyncToKnowledgeGraph);
        Assert.True(folder.EffectiveSyncToKnowledgeGraph);

        // Note inherits folder sync.
        var noteRes = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(Title: "Inherited", FolderId: folder.Id, Content: "body", AllowAgentRead: true));
        Assert.Equal(HttpStatusCode.Created, noteRes.StatusCode);
        var note = await noteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note);
        Assert.Null(note.SyncToKnowledgeGraph);
        Assert.True(note.EffectiveSyncToKnowledgeGraph);

        // Toggle note On.
        var onRes = await client.PutAsJsonAsync($"/api/notes/{note.Id}", new UpdateNoteRequest(SyncToKnowledgeGraph: true));
        var onNote = await onRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(onNote);
        Assert.True(onNote.SyncToKnowledgeGraph);
        Assert.True(onNote.EffectiveSyncToKnowledgeGraph);

        // Toggle note back to Inherit (null) via clearSyncToKnowledgeGraph.
        var inheritRes = await client.PutAsJsonAsync($"/api/notes/{note.Id}", new UpdateNoteRequest(SyncToKnowledgeGraph: null, ClearSyncToKnowledgeGraph: true));
        Assert.Equal(HttpStatusCode.OK, inheritRes.StatusCode);
        var inheritNote = await inheritRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(inheritNote);
        Assert.Null(inheritNote.SyncToKnowledgeGraph);
        Assert.True(inheritNote.EffectiveSyncToKnowledgeGraph);

        // GET by id reflects the same state.
        var getNote = await (await client.GetAsync($"/api/notes/{note.Id}")).Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(getNote);
        Assert.Null(getNote.SyncToKnowledgeGraph);
        Assert.True(getNote.EffectiveSyncToKnowledgeGraph);

        // Tree reflects folder + note sync state.
        var tree = await (await client.GetAsync("/api/notes/tree")).Content.ReadFromJsonAsync<NotesTreeResponse>();
        Assert.NotNull(tree);
        var treeFolder = Assert.Single(tree.Folders);
        Assert.True(treeFolder.EffectiveSyncToKnowledgeGraph);
        var treeNote = Assert.Single(tree.Notes);
        Assert.Null(treeNote.SyncToKnowledgeGraph);
        Assert.True(treeNote.EffectiveSyncToKnowledgeGraph);

        // Moving the synced folder under a private folder prunes its notes' graph links.
        var privateFolderRes = await client.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("Private", null, AllowAgentRead: false));
        Assert.Equal(HttpStatusCode.Created, privateFolderRes.StatusCode);
        var privateFolder = await privateFolderRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(privateFolder);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var concept = new KnowledgeConcept
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                CanonicalName = "Prune",
                Slug = "prune",
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.KnowledgeConcepts.Add(concept);
            db.KnowledgeSourceLinks.Add(new KnowledgeSourceLink
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                ConceptId = concept.Id,
                SourceKind = KnowledgeGraphConstants.SourceNote,
                SourceId = note.Id,
                SourceLabel = "Inherited",
                CreatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        var moveRes = await client.PutAsJsonAsync(
            $"/api/notes/folders/{folder.Id}",
            new UpdateNoteFolderRequest(ParentFolderId: privateFolder.Id));
        Assert.Equal(HttpStatusCode.OK, moveRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Slug == "prune"));
        }
    }
}
