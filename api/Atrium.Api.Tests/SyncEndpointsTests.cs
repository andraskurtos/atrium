using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Calendar;
using Atrium.Api.Data;
using Atrium.Api.Notes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class SyncEndpointsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";

    private sealed record SyncFeedResponse(
        string Cursor,
        bool HasMore,
        List<SyncChange> Changes);

    private sealed record SyncChange(
        string EntityType,
        Guid Id,
        bool Deleted,
        DateTimeOffset UpdatedAt,
        int Version,
        JsonElement? Payload);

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

    private static async Task<SyncFeedResponse> GetFeedAsync(HttpClient client, string? since = null, int? limit = null)
    {
        var url = "/api/sync/changes";
        var query = new List<string>();
        if (since is not null) query.Add($"since={Uri.EscapeDataString(since)}");
        if (limit is not null) query.Add($"limit={limit.Value}");
        if (query.Count > 0) url += "?" + string.Join("&", query);

        var res = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var feed = await res.Content.ReadFromJsonAsync<SyncFeedResponse>();
        Assert.NotNull(feed);
        return feed;
    }

    [Fact]
    public async Task Changes_InitialRequest_ReturnsAllActiveEntitiesWithFullNoteDetail()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var folder = await (await client.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("University")))
            .Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(folder);

        const string content = """
            ---
            tags: [cs, graphs]
            ---

            BFS and DFS notes
            """;
        var note = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Algorithms", folder.Id, content)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note);

        var calendar = await (await client.PostAsJsonAsync(
            "/api/calendars",
            new CreateCalendarRequest("Work")))
            .Content.ReadFromJsonAsync<CalendarDto>();
        Assert.NotNull(calendar);

        var start = new DateTimeOffset(2026, 12, 20, 9, 0, 0, TimeSpan.Zero);
        var createdEvent = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(calendar.Id, "Standup", start, start.AddMinutes(30))))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(createdEvent);

        var feed = await GetFeedAsync(client);

        var calendars = await client.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        Assert.NotNull(calendars);
        Assert.Equal(2, calendars.Count);

        Assert.False(feed.HasMore);
        Assert.False(string.IsNullOrWhiteSpace(feed.Cursor));
        Assert.Equal(2 + 3, feed.Changes.Count);

        var folderChange = Assert.Single(feed.Changes, c => c.Id == folder.Id);
        Assert.Equal("noteFolder", folderChange.EntityType);
        Assert.False(folderChange.Deleted);
        Assert.Equal(1, folderChange.Version);
        Assert.NotNull(folderChange.Payload);
        Assert.Equal("University", folderChange.Payload!.Value.GetProperty("name").GetString());

        var noteChange = Assert.Single(feed.Changes, c => c.Id == note.Id);
        Assert.Equal("note", noteChange.EntityType);
        Assert.False(noteChange.Deleted);
        Assert.Equal(1, noteChange.Version);
        Assert.NotNull(noteChange.Payload);
        Assert.Equal("Algorithms", noteChange.Payload!.Value.GetProperty("title").GetString());
        Assert.Equal(content, noteChange.Payload.Value.GetProperty("content").GetString());
        Assert.Equal(folder.Id, noteChange.Payload.Value.GetProperty("folderId").GetGuid());
        Assert.Equal("general", noteChange.Payload.Value.GetProperty("linkKind").GetString());
        var tags = noteChange.Payload.Value.GetProperty("tags").EnumerateArray().Select(t => t.GetString()).ToList();
        Assert.Equal(["cs", "graphs"], tags);

        foreach (var cal in calendars)
        {
            var calChange = Assert.Single(feed.Changes, c => c.Id == cal.Id);
            Assert.Equal("calendar", calChange.EntityType);
            Assert.False(calChange.Deleted);
            Assert.Equal(0, calChange.Version);
            Assert.Equal(cal.Name, calChange.Payload!.Value.GetProperty("name").GetString());
        }
        var calendarChange = Assert.Single(feed.Changes, c => c.Id == calendar.Id);
        Assert.Equal("Work", calendarChange.Payload!.Value.GetProperty("name").GetString());

        var eventChange = Assert.Single(feed.Changes, c => c.Id == createdEvent.Id);
        Assert.Equal("calendarEvent", eventChange.EntityType);
        Assert.False(eventChange.Deleted);
        Assert.Equal(1, eventChange.Version);
        Assert.Equal("Standup", eventChange.Payload!.Value.GetProperty("title").GetString());
        Assert.Equal(calendar.Id, eventChange.Payload.Value.GetProperty("calendarId").GetGuid());

        // Unauthenticated requests are rejected.
        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/sync/changes")).StatusCode);
    }

    [Fact]
    public async Task Changes_CursorResume_SkipsUnchangedRowsAndTieBreaksEqualTimestamps()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        async Task<NoteDetailDto> CreateNoteAsync(string title)
        {
            var note = await (await client.PostAsJsonAsync(
                "/api/notes",
                new CreateNoteRequest(title, null, $"Body of {title}")))
                .Content.ReadFromJsonAsync<NoteDetailDto>();
            Assert.NotNull(note);
            return note;
        }

        var noteA = await CreateNoteAsync("A");
        var noteB = await CreateNoteAsync("B");
        var noteC = await CreateNoteAsync("C");
        var unchanged = await CreateNoteAsync("D");

        var initial = await GetFeedAsync(client);
        Assert.Contains(initial.Changes, c => c.Id == unchanged.Id);
        Assert.Contains(initial.Changes, c => c.Id == noteA.Id);
        Assert.Contains(initial.Changes, c => c.Id == noteB.Id);
        Assert.Contains(initial.Changes, c => c.Id == noteC.Id);

        // Simulate two edits sharing an exact timestamp and a later edit.
        var sharedTimestamp = DateTimeOffset.UtcNow.AddMinutes(5);
        var laterTimestamp = sharedTimestamp.AddMinutes(1);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var entities = await db.Notes
                .Where(n => n.Id == noteA.Id || n.Id == noteB.Id || n.Id == noteC.Id)
                .ToListAsync();
            foreach (var entity in entities)
            {
                entity.Version = 2;
                entity.UpdatedAt = entity.Id == noteC.Id ? laterTimestamp : sharedTimestamp;
            }

            await db.SaveChangesAsync();
        }

        var collected = new List<SyncChange>();
        var cursor = initial.Cursor;
        string? lastCursor = null;
        var pages = 0;
        while (true)
        {
            var page = await GetFeedAsync(client, since: cursor, limit: 1);
            pages++;
            Assert.True(pages <= 10, "Feed paging did not terminate.");
            if (page.Changes.Count == 0)
            {
                Assert.False(page.HasMore);
                Assert.Equal(cursor, page.Cursor);
                break;
            }

            collected.AddRange(page.Changes);
            cursor = page.Cursor;
            lastCursor = page.Cursor;
        }

        Assert.NotNull(lastCursor);
        var resumedNotes = collected.Where(c => c.EntityType == "note").ToList();
        var expectedOrder = new[] { noteA.Id, noteB.Id }
            .OrderBy(id => id)
            .Append(noteC.Id)
            .ToList();
        Assert.Equal(expectedOrder, resumedNotes.Select(c => c.Id).ToList());
        Assert.Equal(3, resumedNotes.Count);
        Assert.All(resumedNotes, c => Assert.Equal(2, c.Version));
        Assert.All(resumedNotes, c => Assert.False(c.Deleted));
        Assert.DoesNotContain(collected, c => c.Id == unchanged.Id);

        // Malformed cursors are rejected.
        var bad = await client.GetAsync("/api/sync/changes?since=not-a-valid-cursor");
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task Changes_DeletedEntities_ArriveAsTombstonesAndDisappearFromInitialFeed()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var calendars = await client.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        Assert.NotNull(calendars);
        var calendar = Assert.Single(calendars, c => c.IsDefault);

        var folder = await (await client.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("Project")))
            .Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(folder);

        var foldedNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Folded", folder.Id, "Folded body")))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(foldedNote);

        var standaloneNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Standalone", null, "Standalone body")))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(standaloneNote);

        var start = new DateTimeOffset(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);
        var createdEvent = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(calendar.Id, "Dentist", start, start.AddHours(1))))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(createdEvent);

        var initial = await GetFeedAsync(client);
        var since = initial.Cursor;
        Assert.False(string.IsNullOrWhiteSpace(since));

        // Deleting the folder cascades soft-deletes to the folder and its nested note.
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/notes/folders/{folder.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/notes/{standaloneNote.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/events/{createdEvent.Id}")).StatusCode);

        var feed = await GetFeedAsync(client, since: since);
        Assert.False(feed.HasMore);

        var expected = new (Guid Id, string EntityType)[]
        {
            (folder.Id, "noteFolder"),
            (foldedNote.Id, "note"),
            (standaloneNote.Id, "note"),
            (createdEvent.Id, "calendarEvent"),
        };
        Assert.Equal(expected.Length, feed.Changes.Count);
        foreach (var (id, entityType) in expected)
        {
            var change = Assert.Single(feed.Changes, c => c.Id == id);
            Assert.Equal(entityType, change.EntityType);
            Assert.True(change.Deleted);
            Assert.Null(change.Payload);
            Assert.True(change.Version >= 1);
            Assert.True(change.UpdatedAt > initial.Changes.Max(c => c.UpdatedAt).AddSeconds(-1));
        }

        // A fresh (initial) feed never contains tombstones, including ones that pre-date it.
        var fresh = await GetFeedAsync(client);
        Assert.All(fresh.Changes, c => Assert.False(c.Deleted));
        Assert.DoesNotContain(fresh.Changes, c => expected.Any(e => e.Id == c.Id));
    }

    [Fact]
    public async Task Changes_Paging_ReturnsBoundedPagesAndTerminalCursor()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);

        const int insertedNotes = 205;
        var baseTime = DateTimeOffset.UtcNow.AddMinutes(1);
        var insertedIds = new List<Guid>(insertedNotes);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            for (var i = 0; i < insertedNotes; i++)
            {
                var id = Guid.NewGuid();
                insertedIds.Add(id);
                var at = baseTime.AddSeconds(i);
                db.Notes.Add(new Atrium.Api.Data.Entities.Note
                {
                    Id = id,
                    UserId = session.User.Id,
                    FolderId = null,
                    Title = $"Bulk {i}",
                    Content = $"Body {i}",
                    ContentHash = $"hash-{i}",
                    Version = 1,
                    AllowAgentRead = true,
                    NoteKind = "markdown",
                    CreatedAt = at,
                    UpdatedAt = at,
                });
            }

            await db.SaveChangesAsync();
        }

        var first = await GetFeedAsync(client);
        Assert.True(first.HasMore);
        Assert.Equal(EnvPageSize, first.Changes.Count);

        var second = await GetFeedAsync(client, since: first.Cursor);
        Assert.False(second.HasMore);
        Assert.Equal(insertedNotes + 1 - EnvPageSize, second.Changes.Count);

        var terminal = await GetFeedAsync(client, since: second.Cursor);
        Assert.False(terminal.HasMore);
        Assert.Empty(terminal.Changes);
        Assert.Equal(second.Cursor, terminal.Cursor);

        var allIds = first.Changes.Concat(second.Changes).Select(c => c.Id).ToList();
        Assert.Equal(allIds.Count, allIds.Distinct().Count());
        Assert.Equal(insertedNotes + 1, allIds.Count);
        foreach (var id in insertedIds)
        {
            Assert.Contains(id, allIds);
        }
    }

    private const int EnvPageSize = 200;

    [Fact]
    public async Task Changes_AreScopedToAuthenticatedUser()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        var ownerCalendars = await ownerClient.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        Assert.NotNull(ownerCalendars);
        var ownerCalendar = Assert.Single(ownerCalendars, c => c.IsDefault);

        var ownerFolder = await (await ownerClient.PostAsJsonAsync(
            "/api/notes/folders",
            new CreateNoteFolderRequest("Owner folder")))
            .Content.ReadFromJsonAsync<NoteFolderDto>();
        Assert.NotNull(ownerFolder);

        var ownerNote = await (await ownerClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Owner note", ownerFolder.Id, "Owner body")))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(ownerNote);

        var start = new DateTimeOffset(2026, 12, 22, 9, 0, 0, TimeSpan.Zero);
        var ownerEvent = await (await ownerClient.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(ownerCalendar.Id, "Owner event", start, start.AddMinutes(15))))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(ownerEvent);

        var memberNote = await (await memberClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Member note", null, "Member body")))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(memberNote);

        var memberCalendars = await memberClient.GetFromJsonAsync<List<CalendarDto>>("/api/calendars");
        Assert.NotNull(memberCalendars);
        var memberCalendar = Assert.Single(memberCalendars);

        var ownerFeed = await GetFeedAsync(ownerClient);
        var ownerIds = ownerFeed.Changes.Select(c => c.Id).ToList();
        Assert.Equal(4, ownerFeed.Changes.Count);
        Assert.Contains(ownerFolder.Id, ownerIds);
        Assert.Contains(ownerNote.Id, ownerIds);
        Assert.Contains(ownerCalendar.Id, ownerIds);
        Assert.Contains(ownerEvent.Id, ownerIds);
        Assert.DoesNotContain(memberNote.Id, ownerIds);
        Assert.DoesNotContain(memberCalendar.Id, ownerIds);

        var memberFeed = await GetFeedAsync(memberClient);
        var memberIds = memberFeed.Changes.Select(c => c.Id).ToList();
        Assert.Equal(2, memberFeed.Changes.Count);
        Assert.Contains(memberNote.Id, memberIds);
        Assert.Contains(memberCalendar.Id, memberIds);
        Assert.DoesNotContain(ownerFolder.Id, memberIds);
        Assert.DoesNotContain(ownerNote.Id, memberIds);
        Assert.DoesNotContain(ownerCalendar.Id, memberIds);
        Assert.DoesNotContain(ownerEvent.Id, memberIds);

        // Subsequent changes stay isolated per user.
        var ownerSince = ownerFeed.Cursor;
        var memberSince = memberFeed.Cursor;
        var memberNote2 = await (await memberClient.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Member note 2", null, "More member body")))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(memberNote2);

        var ownerDelta = await GetFeedAsync(ownerClient, since: ownerSince);
        Assert.Empty(ownerDelta.Changes);
        var memberDelta = await GetFeedAsync(memberClient, since: memberSince);
        var memberDeltaChange = Assert.Single(memberDelta.Changes);
        Assert.Equal(memberNote2.Id, memberDeltaChange.Id);
        Assert.Equal("note", memberDeltaChange.EntityType);
    }
}
