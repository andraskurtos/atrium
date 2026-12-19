using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Atrium.Api.Auth;
using Atrium.Api.Calendar;
using Atrium.Api.Notes;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class ClientGeneratedIdTests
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

    [Fact]
    public async Task NoteCreate_WithClientSuppliedId_StoresExactId_ReplayIsIdempotent_AndOmittedIdKeepsServerId()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var noteId = Guid.NewGuid();
        var createRes = await client.PostAsJsonAsync("/api/notes", new
        {
            id = noteId,
            title = "Offline Note",
            content = "Captured offline",
        });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(created);
        Assert.Equal(noteId, created.Id);
        Assert.Equal("Offline Note", created.Title);

        var fetched = await client.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{noteId}");
        Assert.NotNull(fetched);
        Assert.Equal(noteId, fetched.Id);

        // Replaying the same create with the same id returns the existing note, no duplicate or overwrite
        var replayRes = await client.PostAsJsonAsync("/api/notes", new
        {
            id = noteId,
            title = "Different Title On Replay",
            content = "Should not overwrite",
        });
        Assert.Equal(HttpStatusCode.OK, replayRes.StatusCode);
        var replayed = await replayRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(replayed);
        Assert.Equal(noteId, replayed.Id);
        Assert.Equal("Offline Note", replayed.Title);
        Assert.Equal("Captured offline", replayed.Content);

        var tree = await client.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(tree);
        var only = Assert.Single(tree.Notes);
        Assert.Equal(noteId, only.Id);

        // Omitting the id preserves server-generated ids
        var serverRes = await client.PostAsJsonAsync("/api/notes", new { title = "Server Id Note" });
        Assert.Equal(HttpStatusCode.Created, serverRes.StatusCode);
        var serverNote = await serverRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(serverNote);
        Assert.NotEqual(Guid.Empty, serverNote.Id);
        Assert.NotEqual(noteId, serverNote.Id);
    }

    [Fact]
    public async Task FolderCreate_WithClientSuppliedId_StoresExactId_ReplayIsIdempotent_AndOmittedIdKeepsServerId()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var folderId = Guid.NewGuid();
        var createRes = await client.PostAsJsonAsync("/api/notes/folders", new
        {
            id = folderId,
            name = "Offline Folder",
        });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(created);
        Assert.Equal(folderId, created.Id);
        Assert.Equal("Offline Folder", created.Name);

        var replayRes = await client.PostAsJsonAsync("/api/notes/folders", new
        {
            id = folderId,
            name = "Renamed On Replay",
        });
        Assert.Equal(HttpStatusCode.OK, replayRes.StatusCode);
        var replayed = await replayRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(replayed);
        Assert.Equal(folderId, replayed.Id);
        Assert.Equal("Offline Folder", replayed.Name);

        var tree = await client.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(tree);
        var only = Assert.Single(tree.Folders);
        Assert.Equal(folderId, only.Id);

        // Omitting the id preserves server-generated ids
        var serverRes = await client.PostAsJsonAsync("/api/notes/folders", new { name = "Server Folder" });
        Assert.Equal(HttpStatusCode.Created, serverRes.StatusCode);
        var serverFolder = await serverRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(serverFolder);
        Assert.NotEqual(Guid.Empty, serverFolder.Id);
        Assert.NotEqual(folderId, serverFolder.Id);
    }

    [Fact]
    public async Task CalendarEventCreate_WithClientSuppliedId_StoresExactId_ReplayIsIdempotent_AndOmittedIdKeepsServerId()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var calendars = await client.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        Assert.NotNull(calendars);
        var calendar = calendars[0];

        var eventId = Guid.NewGuid();
        var start = new DateTimeOffset(2026, 12, 20, 9, 0, 0, TimeSpan.Zero);
        var end = new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero);

        var createRes = await client.PostAsJsonAsync("/api/events", new
        {
            id = eventId,
            calendarId = calendar.Id,
            title = "Offline Event",
            startAt = start,
            endAt = end,
        });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(created);
        Assert.Equal(eventId, created.Id);
        Assert.Equal("Offline Event", created.Title);

        var fetched = await client.GetFromJsonAsync<CalendarEventDto>($"/api/events/{eventId}");
        Assert.NotNull(fetched);
        Assert.Equal(eventId, fetched.Id);

        var replayRes = await client.PostAsJsonAsync("/api/events", new
        {
            id = eventId,
            calendarId = calendar.Id,
            title = "Different Event Title",
            startAt = start,
            endAt = end,
        });
        Assert.Equal(HttpStatusCode.OK, replayRes.StatusCode);
        var replayed = await replayRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(replayed);
        Assert.Equal(eventId, replayed.Id);
        Assert.Equal("Offline Event", replayed.Title);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>("/api/events");
        Assert.NotNull(events);
        var only = Assert.Single(events);
        Assert.Equal(eventId, only.Id);

        // Omitting the id preserves server-generated ids
        var serverRes = await client.PostAsJsonAsync("/api/events", new
        {
            calendarId = calendar.Id,
            title = "Server Event",
            startAt = start,
            endAt = end,
        });
        Assert.Equal(HttpStatusCode.Created, serverRes.StatusCode);
        var serverEvent = await serverRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(serverEvent);
        Assert.NotEqual(Guid.Empty, serverEvent.Id);
        Assert.NotEqual(eventId, serverEvent.Id);
    }

    [Fact]
    public async Task ClientSuppliedId_OwnedByAnotherUser_IsRejectedWithoutLeakingOrOverwriting()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        var ownerCalendars = await ownerClient.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        Assert.NotNull(ownerCalendars);
        var ownerCalendar = ownerCalendars[0];
        var start = new DateTimeOffset(2026, 12, 20, 11, 0, 0, TimeSpan.Zero);
        var end = new DateTimeOffset(2026, 12, 20, 12, 0, 0, TimeSpan.Zero);

        // Owner creates a note, folder, and event with fixed client ids
        var noteId = Guid.NewGuid();
        var folderId = Guid.NewGuid();
        var eventId = Guid.NewGuid();

        var ownerNoteRes = await ownerClient.PostAsJsonAsync("/api/notes", new
        {
            id = noteId,
            title = "Owner Secret Note",
            content = "Owner Secret Content",
        });
        Assert.Equal(HttpStatusCode.Created, ownerNoteRes.StatusCode);

        var ownerFolderRes = await ownerClient.PostAsJsonAsync("/api/notes/folders", new
        {
            id = folderId,
            name = "Owner Secret Folder",
        });
        Assert.Equal(HttpStatusCode.Created, ownerFolderRes.StatusCode);

        var ownerEventRes = await ownerClient.PostAsJsonAsync("/api/events", new
        {
            id = eventId,
            calendarId = ownerCalendar.Id,
            title = "Owner Secret Event",
            startAt = start,
            endAt = end,
        });
        Assert.Equal(HttpStatusCode.Created, ownerEventRes.StatusCode);

        // Member attempts to reuse owner's ids -> 409, no leaked payload, no overwrite
        var memberNoteRes = await memberClient.PostAsJsonAsync("/api/notes", new
        {
            id = noteId,
            title = "Member Hijack Note",
            content = "Member hijack content",
        });
        Assert.Equal(HttpStatusCode.Conflict, memberNoteRes.StatusCode);
        var memberNoteBody = await memberNoteRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("Owner Secret", memberNoteBody, StringComparison.Ordinal);

        var memberFolderRes = await memberClient.PostAsJsonAsync("/api/notes/folders", new
        {
            id = folderId,
            name = "Member Hijack Folder",
        });
        Assert.Equal(HttpStatusCode.Conflict, memberFolderRes.StatusCode);
        var memberFolderBody = await memberFolderRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("Owner Secret", memberFolderBody, StringComparison.Ordinal);

        var memberEventRes = await memberClient.PostAsJsonAsync("/api/events", new
        {
            id = eventId,
            title = "Member Hijack Event",
            startAt = start,
            endAt = end,
        });
        Assert.Equal(HttpStatusCode.Conflict, memberEventRes.StatusCode);
        var memberEventBody = await memberEventRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("Owner Secret", memberEventBody, StringComparison.Ordinal);

        // Owner's items are unchanged and member sees none of them
        var ownerNote = await ownerClient.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{noteId}");
        Assert.NotNull(ownerNote);
        Assert.Equal("Owner Secret Note", ownerNote.Title);

        var ownerTree = await ownerClient.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(ownerTree);
        Assert.Equal("Owner Secret Folder", Assert.Single(ownerTree.Folders).Name);

        var ownerEvent = await ownerClient.GetFromJsonAsync<CalendarEventDto>($"/api/events/{eventId}");
        Assert.NotNull(ownerEvent);
        Assert.Equal("Owner Secret Event", ownerEvent.Title);

        var memberTree = await memberClient.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(memberTree);
        Assert.Empty(memberTree.Notes);
        Assert.Empty(memberTree.Folders);

        var memberEvents = await memberClient.GetFromJsonAsync<List<CalendarEventDto>>("/api/events");
        Assert.NotNull(memberEvents);
        Assert.Empty(memberEvents);
    }

    [Fact]
    public async Task ClientSuppliedId_ReusedAcrossEntityKinds_IsRejectedWithConflict()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var folderId = Guid.NewGuid();
        var folderRes = await client.PostAsJsonAsync("/api/notes/folders", new
        {
            id = folderId,
            name = "Folder With Id",
        });
        Assert.Equal(HttpStatusCode.Created, folderRes.StatusCode);

        // Same id used for a note of the same user -> conflict, no duplicate/overwrite
        var noteRes = await client.PostAsJsonAsync("/api/notes", new
        {
            id = folderId,
            title = "Note Reusing Folder Id",
        });
        Assert.Equal(HttpStatusCode.Conflict, noteRes.StatusCode);

        // Same id used for a calendar event of the same user -> conflict
        var calendars = await client.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        var calendar = calendars![0];
        var eventRes = await client.PostAsJsonAsync("/api/events", new
        {
            id = folderId,
            calendarId = calendar.Id,
            title = "Event Reusing Folder Id",
            startAt = new DateTimeOffset(2026, 12, 20, 13, 0, 0, TimeSpan.Zero),
            endAt = new DateTimeOffset(2026, 12, 20, 14, 0, 0, TimeSpan.Zero),
        });
        Assert.Equal(HttpStatusCode.Conflict, eventRes.StatusCode);

        var tree = await client.GetFromJsonAsync<NotesTreeResponse>("/api/notes/tree");
        Assert.NotNull(tree);
        Assert.Empty(tree.Notes);
        Assert.Equal(folderId, Assert.Single(tree.Folders).Id);
    }
}
