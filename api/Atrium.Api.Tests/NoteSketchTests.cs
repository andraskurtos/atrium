using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Atrium.Api.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class NoteSketchTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";

    // Minimal valid 1x1 transparent PNG
    private static readonly byte[] SamplePngBytes1 = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    // Distinct valid 1x1 PNG (different bytes to verify preview replacement)
    private static readonly byte[] SamplePngBytes2 = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

    private static readonly string SamplePngBase64_1 = "data:image/png;base64," + Convert.ToBase64String(SamplePngBytes1);
    private static readonly string SamplePngBase64_2 = Convert.ToBase64String(SamplePngBytes2);

    private const string SampleStrokeJson =
        "{\"version\":1,\"activePageIndex\":0,\"pages\":[{\"id\":\"page-1\",\"width\":1200,\"height\":900,\"paper\":\"dots\",\"strokes\":[]}]}";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        public List<string> RecordedBodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : string.Empty;
            RecordedBodies.Add(body);
            return responder(request, body);
        }
    }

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
        var dto = await res.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(dto);
        return dto.Secret;
    }

    [Fact]
    public async Task NoteSketches_CrudPreviewReplacementAndCrossUserIsolation_Work()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var secondClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, secondClient);

        var noteRes = await ownerClient.PostAsJsonAsync("/api/notes", new CreateNoteRequest("Physics", null, "Body"));
        Assert.Equal(HttpStatusCode.Created, noteRes.StatusCode);
        var note = await noteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note);

        // Reject orphan sketch with neither NoteId nor LearnSessionId
        var orphanRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(null, null, "Orphan", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.BadRequest, orphanRes.StatusCode);

        // Reject invalid PNG magic bytes
        var badPngRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(note.Id, null, "Bad", SampleStrokeJson, Convert.ToBase64String(Encoding.UTF8.GetBytes("not a png")), 1));
        Assert.Equal(HttpStatusCode.BadRequest, badPngRes.StatusCode);

        // Reject invalid JSON
        var badJsonRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(note.Id, null, "BadJson", "{not-json", null, 1));
        Assert.Equal(HttpStatusCode.BadRequest, badJsonRes.StatusCode);

        // Create sketch with PNG preview
        var createRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(note.Id, null, "Free Body Diagram", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(created);
        Assert.Equal(note.Id, created.NoteId);
        Assert.Equal("Free Body Diagram", created.Title);
        Assert.Equal($"/api/notes/sketches/{created.Id}/preview", created.PreviewUrl);

        // Fetch sketch
        var getRes = await ownerClient.GetAsync($"/api/notes/sketches/{created.Id}");
        Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
        var fetched = await getRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(fetched);
        Assert.Equal(SampleStrokeJson, fetched.StrokeJson);

        // Stream preview PNG + check Cache-Control header
        var previewRes = await ownerClient.GetAsync(created.PreviewUrl);
        Assert.Equal(HttpStatusCode.OK, previewRes.StatusCode);
        Assert.Equal("image/png", previewRes.Content.Headers.ContentType?.MediaType);
        Assert.Contains("no-cache", previewRes.Headers.CacheControl?.ToString() ?? string.Empty, StringComparison.OrdinalIgnoreCase);
        var bytes1 = await previewRes.Content.ReadAsByteArrayAsync();
        Assert.Equal(SamplePngBytes1, bytes1);

        // Record original preview storage key to verify cleanup on replacement
        string oldStorageKey;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var sketchRow = await db.NoteSketches.Include(s => s.PreviewAttachment).SingleAsync(s => s.Id == created.Id);
            Assert.NotNull(sketchRow.PreviewAttachment);
            oldStorageKey = sketchRow.PreviewAttachment.StorageKey;
        }

        // Cross-user isolation: second user gets 404 on fetch, update, preview, delete
        Assert.Equal(HttpStatusCode.NotFound, (await secondClient.GetAsync($"/api/notes/sketches/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await secondClient.GetAsync($"/api/notes/sketches/{created.Id}/preview")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await secondClient.PutAsJsonAsync(
            $"/api/notes/sketches/{created.Id}",
            new UpdateNoteSketchRequest("Hacked", SampleStrokeJson, null, 1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await secondClient.DeleteAsync($"/api/notes/sketches/{created.Id}")).StatusCode);

        // Update sketch & replace preview PNG
        var updateRes = await ownerClient.PutAsJsonAsync(
            $"/api/notes/sketches/{created.Id}",
            new UpdateNoteSketchRequest("Updated FBD", SampleStrokeJson, SamplePngBase64_2, 2));
        Assert.Equal(HttpStatusCode.OK, updateRes.StatusCode);
        var updated = await updateRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(updated);
        Assert.Equal("Updated FBD", updated.Title);
        Assert.Equal(2, updated.PageCount);

        var previewRes2 = await ownerClient.GetAsync(updated.PreviewUrl);
        Assert.Equal(HttpStatusCode.OK, previewRes2.StatusCode);
        var bytes2 = await previewRes2.Content.ReadAsByteArrayAsync();
        Assert.Equal(SamplePngBytes2, bytes2);

        // Old preview file must be deleted from storage
        string newStorageKey;
        using (var scope = factory.Services.CreateScope())
        {
            var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorage>();
            Assert.Null(await storage.OpenReadAsync(oldStorageKey, CancellationToken.None));
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var sketchRow = await db.NoteSketches.Include(s => s.PreviewAttachment).SingleAsync(s => s.Id == created.Id);
            Assert.NotNull(sketchRow.PreviewAttachment);
            newStorageKey = sketchRow.PreviewAttachment.StorageKey;
        }

        // Delete sketch and verify preview file is removed
        var deleteRes = await ownerClient.DeleteAsync($"/api/notes/sketches/{created.Id}");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ownerClient.GetAsync($"/api/notes/sketches/{created.Id}")).StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorage>();
            Assert.Null(await storage.OpenReadAsync(newStorageKey, CancellationToken.None));
        }
    }

    [Fact]
    public async Task NoteSketchPreview_PatPrivacyEnforcement_RespectsScopeAndFolderHierarchy()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);

        var patWithRead = await CreatePatAsync(ownerClient, "Reader", "notes:read");
        var patNoNotes = await CreatePatAsync(ownerClient, "CalendarOnly", "calendar:read");

        // 1. Public folder + agent-readable note -> 200 with notes:read, 403 without notes:read
        var publicFolderRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("Public", null, AllowAgentRead: true));
        Assert.Equal(HttpStatusCode.Created, publicFolderRes.StatusCode);
        var publicFolder = await publicFolderRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(publicFolder);

        var publicNoteRes = await ownerClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Public Note", publicFolder.Id, "Hello", AllowAgentRead: true));
        Assert.Equal(HttpStatusCode.Created, publicNoteRes.StatusCode);
        var publicNote = await publicNoteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(publicNote);

        var publicSketchRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(publicNote.Id, null, "Public Sketch", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.Created, publicSketchRes.StatusCode);
        var publicSketch = await publicSketchRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(publicSketch);

        using var patReadClient = factory.CreateClient();
        patReadClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", patWithRead);
        using var patNoScopeClient = factory.CreateClient();
        patNoScopeClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", patNoNotes);

        var okRes = await patReadClient.GetAsync(publicSketch.PreviewUrl);
        Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
        Assert.Equal(SamplePngBytes1, await okRes.Content.ReadAsByteArrayAsync());

        var forbidRes = await patNoScopeClient.GetAsync(publicSketch.PreviewUrl);
        Assert.Equal(HttpStatusCode.Forbidden, forbidRes.StatusCode);

        // 2. Private note (AllowAgentRead = false) -> 404 for PAT
        var privateNoteRes = await ownerClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Secret Note", publicFolder.Id, "Secret", AllowAgentRead: false));
        Assert.Equal(HttpStatusCode.Created, privateNoteRes.StatusCode);
        var privateNote = await privateNoteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(privateNote);

        var privateSketchRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(privateNote.Id, null, "Secret Sketch", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.Created, privateSketchRes.StatusCode);
        var privateSketch = await privateSketchRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(privateSketch);

        Assert.Equal(HttpStatusCode.NotFound, (await patReadClient.GetAsync(privateSketch.PreviewUrl)).StatusCode);

        // 3. Agent-readable note inside a private ancestor folder -> 404 for PAT
        var privateRootRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("Private Root", null, AllowAgentRead: false));
        Assert.Equal(HttpStatusCode.Created, privateRootRes.StatusCode);
        var privateRoot = await privateRootRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(privateRoot);

        var childFolderRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("Nested Child", privateRoot.Id, AllowAgentRead: true));
        Assert.Equal(HttpStatusCode.Created, childFolderRes.StatusCode);
        var childFolder = await childFolderRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(childFolder);

        var nestedNoteRes = await ownerClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Nested Note", childFolder.Id, "Inside private ancestor", AllowAgentRead: true));
        Assert.Equal(HttpStatusCode.Created, nestedNoteRes.StatusCode);
        var nestedNote = await nestedNoteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(nestedNote);

        var nestedSketchRes = await ownerClient.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(nestedNote.Id, null, "Nested Sketch", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.Created, nestedSketchRes.StatusCode);
        var nestedSketch = await nestedSketchRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(nestedSketch);

        Assert.Equal(HttpStatusCode.NotFound, (await patReadClient.GetAsync(nestedSketch.PreviewUrl)).StatusCode);
    }

    [Fact]
    public async Task HandwrittenNoteCreation_CreatesPrimarySketchAndReturnsInTreeAndDetail()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Invalid NoteKind rejected with 400
        var invalidRes = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Bad Kind", null, string.Empty, NoteKind: "whiteboard"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidRes.StatusCode);

        // Create handwritten note
        var createRes = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Calculus Scratch", null, string.Empty, NoteKind: NoteKinds.Handwritten));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(created);
        Assert.Equal(NoteKinds.Handwritten, created.NoteKind);
        Assert.NotNull(created.PrimarySketchId);

        // Verify GET /api/notes/{id}
        var detail = await client.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{created.Id}");
        Assert.NotNull(detail);
        Assert.Equal(NoteKinds.Handwritten, detail.NoteKind);
        Assert.Equal(created.PrimarySketchId, detail.PrimarySketchId);

        // Verify GET /api/notes/tree
        var tree = await client.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(tree);
        var summary = Assert.Single(tree.Notes, n => n.Id == created.Id);
        Assert.Equal(NoteKinds.Handwritten, summary.NoteKind);
        Assert.Equal(created.PrimarySketchId, summary.PrimarySketchId);

        // Verify initial NoteSketch exists with portrait dots page
        var sketch = await client.GetFromJsonAsync<NoteSketchDto>($"/api/notes/sketches/{created.PrimarySketchId}");
        Assert.NotNull(sketch);
        Assert.Equal(created.Id, sketch.NoteId);
        Assert.Equal(1, sketch.PageCount);
        Assert.Contains("\"height\":1550", sketch.StrokeJson, StringComparison.Ordinal);
        Assert.Contains("\"paper\":\"dots\"", sketch.StrokeJson, StringComparison.Ordinal);

        // Upload preview then delete note -> preview file cleaned up
        var updateSketchRes = await client.PutAsJsonAsync(
            $"/api/notes/sketches/{sketch.Id}",
            new UpdateNoteSketchRequest("Calculus Scratch", sketch.StrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.OK, updateSketchRes.StatusCode);

        string previewStorageKey;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var row = await db.NoteSketches.Include(s => s.PreviewAttachment).SingleAsync(s => s.Id == sketch.Id);
            Assert.NotNull(row.PreviewAttachment);
            previewStorageKey = row.PreviewAttachment.StorageKey;
        }

        var delNoteRes = await client.DeleteAsync($"/api/notes/{created.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delNoteRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorage>();
            Assert.Null(await storage.OpenReadAsync(previewStorageKey, CancellationToken.None));
        }
    }

    [Fact]
    public async Task LearnSessionScratchpad_UpsertsWithoutDuplicatesAndCleansUpOnDelete()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var sessionRes = await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(
                new LearnScopeDto([], [], [], [], "Linear Algebra", false),
                "Eigenvalues"));
        Assert.Equal(HttpStatusCode.Created, sessionRes.StatusCode);
        var session = await sessionRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        // Initially 204 NoContent
        var initialGet = await client.GetAsync($"/api/learn/sessions/{session.Id}/scratchpad");
        Assert.Equal(HttpStatusCode.NoContent, initialGet.StatusCode);

        // First PUT creates scratchpad
        var put1 = await client.PutAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/scratchpad",
            new UpdateNoteSketchRequest("Scratchpad", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.OK, put1.StatusCode);
        var first = await put1.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(first);
        Assert.Equal(session.Id, first.LearnSessionId);
        Assert.NotNull(first.PreviewUrl);

        // Second PUT updates in place (same ID, no duplicates)
        var put2 = await client.PutAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/scratchpad",
            new UpdateNoteSketchRequest("Scratchpad v2", SampleStrokeJson, SamplePngBase64_2, 2));
        Assert.Equal(HttpStatusCode.OK, put2.StatusCode);
        var second = await put2.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(second);
        Assert.Equal(first.Id, second.Id);
        Assert.Equal("Scratchpad v2", second.Title);
        Assert.Equal(2, second.PageCount);

        // GET returns updated scratchpad
        var afterGet = await client.GetFromJsonAsync<NoteSketchDto>($"/api/learn/sessions/{session.Id}/scratchpad");
        Assert.NotNull(afterGet);
        Assert.Equal(first.Id, afterGet.Id);

        // Verify a PAT with notes:read cannot read a LearnSession scratchpad preview via /api/attachments/{id}
        var patWithRead = await CreatePatAsync(client, "ScratchpadProbe", "notes:read");
        using var patClient = factory.CreateClient();
        patClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", patWithRead);

        string previewStorageKey;
        Guid previewAttachmentId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var sketches = await db.NoteSketches
                .Include(s => s.PreviewAttachment)
                .Where(s => s.LearnSessionId == session.Id)
                .ToListAsync();
            var single = Assert.Single(sketches);
            Assert.NotNull(single.PreviewAttachment);
            Assert.False(single.PreviewAttachment.AllowAgentRead);
            previewStorageKey = single.PreviewAttachment.StorageKey;
            previewAttachmentId = single.PreviewAttachment.Id;
        }

        Assert.Equal(HttpStatusCode.NotFound, (await patClient.GetAsync($"/api/attachments/{previewAttachmentId}")).StatusCode);

        // Also creating a sketch via POST /api/notes/sketches with LearnSessionId must mark preview AllowAgentRead = false
        var session2Res = await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(
                new LearnScopeDto([], [], [], [], "Topology", false),
                "Open Sets"));
        Assert.Equal(HttpStatusCode.Created, session2Res.StatusCode);
        var session2 = await session2Res.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session2);
        var createdSessionSketchRes = await client.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(null, session2.Id, "Scratchpad", SampleStrokeJson, SamplePngBase64_1, 1));
        Assert.Equal(HttpStatusCode.Created, createdSessionSketchRes.StatusCode);
        var createdSessionSketch = await createdSessionSketchRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(createdSessionSketch);
        Guid session2AttachmentId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var row = await db.NoteSketches.Include(s => s.PreviewAttachment).SingleAsync(s => s.Id == createdSessionSketch.Id);
            Assert.NotNull(row.PreviewAttachment);
            Assert.False(row.PreviewAttachment.AllowAgentRead);
            session2AttachmentId = row.PreviewAttachment.Id;
        }
        Assert.Equal(HttpStatusCode.NotFound, (await patClient.GetAsync($"/api/attachments/{session2AttachmentId}")).StatusCode);

        // Delete LearnSession -> cleans up scratchpad row & preview file on disk
        var deleteRes = await client.DeleteAsync($"/api/learn/sessions/{session.Id}");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.NoteSketches.AnyAsync(s => s.Id == first.Id));
            var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorage>();
            Assert.Null(await storage.OpenReadAsync(previewStorageKey, CancellationToken.None));
        }
    }

    [Fact]
    public async Task TranscribeHandwriting_RequiresVisionModelAndCallsOpenAiWithImage()
    {
        var handler = new FakeOpenAiHandler((_, _) =>
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(
                    JsonSerializer.Serialize(
                        new
                        {
                            choices = new[]
                            {
                                new
                                {
                                    message = new
                                    {
                                        content = "## Derivation\n\n$$E = mc^2$$\n\n> [Diagram: triangle]",
                                    },
                                },
                            },
                        },
                        JsonOptions),
                    Encoding.UTF8,
                    "application/json"),
            });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // 1. Without any Vision model configured -> 400 BadRequest
        var noVisionRes = await client.PostAsJsonAsync(
            "/api/ai/transcribe-handwriting",
            new TranscribeHandwritingRequest(null, null, SamplePngBase64_1));
        Assert.Equal(HttpStatusCode.BadRequest, noVisionRes.StatusCode);
        var errBody = await noVisionRes.Content.ReadAsStringAsync();
        Assert.Contains("Vision", errBody, StringComparison.OrdinalIgnoreCase);

        // 2. Configure provider + non-vision default + vision default
        var providerRes = await client.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("MockVision", "https://mock.ai.local/v1", "sk-vision-key"));
        Assert.Equal(HttpStatusCode.Created, providerRes.StatusCode);
        var provider = await providerRes.Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(provider);

        var textModelRes = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider.Id, "text-only", "Text Only", SupportsVision: false));
        Assert.Equal(HttpStatusCode.Created, textModelRes.StatusCode);
        var textModel = await textModelRes.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(textModel);

        var visionModelRes = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider.Id, "gpt-4o-vision", "GPT-4o Vision", SupportsVision: true));
        Assert.Equal(HttpStatusCode.Created, visionModelRes.StatusCode);
        var visionModel = await visionModelRes.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(visionModel);

        var defaultsRes = await client.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(textModel.Id, visionModel.Id, "duckduckgo", null, null, false));
        Assert.Equal(HttpStatusCode.OK, defaultsRes.StatusCode);

        // 3. Transcribe via ImageBase64
        var okRes = await client.PostAsJsonAsync(
            "/api/ai/transcribe-handwriting",
            new TranscribeHandwritingRequest(null, null, SamplePngBase64_1));
        Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
        var transcribed = await okRes.Content.ReadFromJsonAsync<TranscribeHandwritingResponse>();
        Assert.NotNull(transcribed);
        Assert.Contains("$$E = mc^2$$", transcribed.Markdown, StringComparison.Ordinal);
        Assert.Equal("GPT-4o Vision", transcribed.ModelDisplayName);
        Assert.Single(handler.RecordedBodies);
        Assert.Contains("data:image/png;base64,", handler.RecordedBodies[0], StringComparison.Ordinal);

        // 4. Transcribe via SketchId
        var noteRes = await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest("Board", null, string.Empty));
        var note = await noteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note);
        var sketchRes = await client.PostAsJsonAsync(
            "/api/notes/sketches",
            new CreateNoteSketchRequest(note.Id, null, "Eq", SampleStrokeJson, SamplePngBase64_2, 1));
        var sketch = await sketchRes.Content.ReadFromJsonAsync<NoteSketchDto>();
        Assert.NotNull(sketch);

        var fromSketchRes = await client.PostAsJsonAsync(
            "/api/ai/transcribe-handwriting",
            new TranscribeHandwritingRequest(sketch.Id, 0, null));
        Assert.Equal(HttpStatusCode.OK, fromSketchRes.StatusCode);
        var fromSketch = await fromSketchRes.Content.ReadFromJsonAsync<TranscribeHandwritingResponse>();
        Assert.NotNull(fromSketch);
        Assert.Equal("GPT-4o Vision", fromSketch.ModelDisplayName);
        Assert.Equal(2, handler.RecordedBodies.Count);
    }
}
