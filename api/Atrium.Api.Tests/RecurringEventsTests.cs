using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Calendar;
using Atrium.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class RecurringEventsTests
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

    [Fact]
    public async Task RecurringEvent_CreatesSeries_AndExpandsOccurrencesAcrossDateRange()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Monday Nov 2, 2026 09:00-09:45 UTC repeating Mon/Wed/Fri
        var createRes = await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Morning Standup",
                new DateTimeOffset(2026, 11, 2, 9, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 9, 45, 0, TimeSpan.Zero),
                Location: "Huddle Room",
                Description: "Daily team check-in",
                Timezone: "UTC",
                RecurrenceRule: "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR"));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var master = await createRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);
        Assert.True(master.IsRecurring);
        Assert.Equal(master.Id, master.SeriesMasterId);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-15T00:00:00Z");
        Assert.NotNull(events);
        Assert.Equal(6, events.Count);
        Assert.Equal([2, 4, 6, 9, 11, 13], events.Select(e => e.StartAt.Day).ToArray());
        Assert.All(events, e =>
        {
            Assert.True(e.IsRecurring);
            Assert.False(e.IsRecurrenceException);
            Assert.Equal(master.Id, e.SeriesMasterId);
            Assert.Equal(e.StartAt, e.OccurrenceStartAt);
            Assert.Equal("Morning Standup", e.Title);
            Assert.Equal("Huddle Room", e.Location);
            Assert.Equal(TimeSpan.FromMinutes(45), e.EndAt - e.StartAt);
        });
    }

    [Fact]
    public async Task RecurringEvent_EditSingleOccurrence_ModifiesOnlyThatInstance_EvenWhenMovedToAnotherDayAndCalendar()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var work = await (await client.PostAsJsonAsync(
            "/api/calendars",
            new CreateCalendarRequest("Work", null, "#2f6f55", "UTC")))
            .Content.ReadFromJsonAsync<CalendarDto>();
        Assert.NotNull(work);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Weekly Review",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 11, 0, 0, TimeSpan.Zero),
                Location: "Desk",
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        var secondOccurrenceStart = new DateTimeOffset(2026, 11, 9, 10, 0, 0, TimeSpan.Zero);

        // Move ONLY the 2nd occurrence (Nov 9 -> Nov 10 at 15:00) and change calendar to Work
        var editSingleRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                work.Id,
                "Weekly Review (Rescheduled)",
                new DateTimeOffset(2026, 11, 10, 15, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 10, 16, 30, 0, TimeSpan.Zero),
                Location: "Boardroom",
                Description: "Special quarterly edition",
                Scope: "single",
                OccurrenceStartAt: secondOccurrenceStart));
        Assert.Equal(HttpStatusCode.OK, editSingleRes.StatusCode);
        var edited = await editSingleRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(edited);
        Assert.True(edited.IsRecurring);
        Assert.True(edited.IsRecurrenceException);
        Assert.Equal(master.Id, edited.SeriesMasterId);
        Assert.Equal(secondOccurrenceStart, edited.OccurrenceStartAt);
        Assert.Equal(work.Id, edited.CalendarId);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(events);
        Assert.Equal(3, events.Count);

        // Occurrence #1 unchanged
        Assert.Equal("Weekly Review", events[0].Title);
        Assert.Equal(new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero), events[0].StartAt);
        Assert.Equal("Personal", events[0].CalendarName);
        Assert.False(events[0].IsRecurrenceException);

        // Occurrence #2 replaced by edited exception (Nov 9 slot is gone, Nov 10 appears)
        Assert.Equal("Weekly Review (Rescheduled)", events[1].Title);
        Assert.Equal(new DateTimeOffset(2026, 11, 10, 15, 0, 0, TimeSpan.Zero), events[1].StartAt);
        Assert.Equal("Work", events[1].CalendarName);
        Assert.Equal("Boardroom", events[1].Location);
        Assert.True(events[1].IsRecurrenceException);

        // Occurrence #3 unchanged
        Assert.Equal("Weekly Review", events[2].Title);
        Assert.Equal(new DateTimeOffset(2026, 11, 16, 10, 0, 0, TimeSpan.Zero), events[2].StartAt);
        Assert.Equal("Personal", events[2].CalendarName);
        Assert.False(events[2].IsRecurrenceException);
    }

    [Fact]
    public async Task RecurringEvent_EditWholeSeriesFromLaterOccurrence_UpdatesAllOccurrencesWithoutErasingEarlierOnes()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Piano Practice",
                new DateTimeOffset(2026, 11, 2, 18, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 18, 45, 0, TimeSpan.Zero),
                Location: "Living Room",
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        // User clicks "Edit whole series" while viewing the 2nd occurrence (Nov 9 18:00),
        // shifts time to 19:00-20:00, and updates title & location.
        var editSeriesRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Piano & Theory",
                new DateTimeOffset(2026, 11, 9, 19, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 9, 20, 0, 0, TimeSpan.Zero),
                Location: "Music Studio",
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Scope: "series",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 9, 18, 0, 0, TimeSpan.Zero)));
        Assert.Equal(HttpStatusCode.OK, editSeriesRes.StatusCode);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(events);
        Assert.Equal(3, events.Count);

        // All 3 dates (Nov 2, Nov 9, Nov 16) preserved and shifted to 19:00-20:00!
        Assert.Equal([2, 9, 16], events.Select(e => e.StartAt.Day).ToArray());
        Assert.All(events, e =>
        {
            Assert.Equal("Piano & Theory", e.Title);
            Assert.Equal("Music Studio", e.Location);
            Assert.Equal(19, e.StartAt.Hour);
            Assert.Equal(TimeSpan.FromHours(1), e.EndAt - e.StartAt);
        });
    }

    [Fact]
    public async Task RecurringEvent_DeleteSingleOccurrence_RemovesOnlyThatInstance_EvenWhenPreviouslyEdited()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Gym",
                new DateTimeOffset(2026, 11, 1, 7, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 1, 8, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=DAILY;COUNT=4")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        // Delete unedited 2nd occurrence (Nov 2)
        var del2 = await client.DeleteAsync(
            $"/api/events/{master.Id}?scope=single&occurrenceStartAt=2026-11-02T07:00:00Z");
        Assert.Equal(HttpStatusCode.NoContent, del2.StatusCode);

        // Edit 3rd occurrence (Nov 3) then delete that edited override as single occurrence
        var edited3 = await (await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Leg Day",
                new DateTimeOffset(2026, 11, 3, 8, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 3, 9, 0, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 3, 7, 0, 0, TimeSpan.Zero))))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(edited3);

        var del3 = await client.DeleteAsync($"/api/events/{edited3.Id}?scope=single");
        Assert.Equal(HttpStatusCode.NoContent, del3.StatusCode);

        // Only Nov 1 and Nov 4 should remain (Nov 3 must NOT resurrect!)
        var remaining = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-10T00:00:00Z");
        Assert.NotNull(remaining);
        Assert.Equal([1, 4], remaining.Select(e => e.StartAt.Day).ToArray());
    }

    [Fact]
    public async Task RecurringEvent_DeleteWholeSeries_FromOverrideOrMaster_RemovesEntireSeries()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Book Club",
                new DateTimeOffset(2026, 11, 5, 19, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 5, 20, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=4")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        // Create a single override on week 2
        var override2 = await (await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Book Club (Guest Author)",
                new DateTimeOffset(2026, 11, 12, 19, 30, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 12, 21, 0, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 12, 19, 0, 0, TimeSpan.Zero))))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(override2);

        // Delete the whole series using the override's ID with scope=series
        var delSeries = await client.DeleteAsync($"/api/events/{override2.Id}?scope=series");
        Assert.Equal(HttpStatusCode.NoContent, delSeries.StatusCode);

        var remaining = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-12-31T00:00:00Z");
        Assert.NotNull(remaining);
        Assert.Empty(remaining);
    }

    [Fact]
    public async Task RecurringEvent_Validation_RejectsInvalidRRuleAndMissingOccurrenceStart()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var badRRule = await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Bad Rule",
                new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 1, 10, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=NOT_A_FREQ"));
        Assert.Equal(HttpStatusCode.BadRequest, badRRule.StatusCode);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Good Rule",
                new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 1, 10, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=DAILY;COUNT=3")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        var missingOccOnDelete = await client.DeleteAsync($"/api/events/{master.Id}?scope=single");
        Assert.Equal(HttpStatusCode.BadRequest, missingOccOnDelete.StatusCode);

        var missingOccOnUpdate = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Edited",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 11, 0, 0, TimeSpan.Zero),
                Scope: "single"));
        Assert.Equal(HttpStatusCode.BadRequest, missingOccOnUpdate.StatusCode);
    }

    [Fact]
    public async Task RecurringEvent_ExportAndReimportIcs_PreservesRRuleExdateAndOverrides()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var personal = (await client.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))![0];
        var copyCal = await (await client.PostAsJsonAsync(
            "/api/calendars",
            new CreateCalendarRequest("Imported Copy", null, "#3b6ea5", "UTC")))
            .Content.ReadFromJsonAsync<CalendarDto>();
        Assert.NotNull(copyCal);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                personal.Id,
                "Sync",
                new DateTimeOffset(2026, 11, 1, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 1, 10, 30, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=DAILY;COUNT=4")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        // Delete Nov 2, edit Nov 3
        await client.DeleteAsync($"/api/events/{master.Id}?scope=single&occurrenceStartAt=2026-11-02T10:00:00Z");
        await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                personal.Id,
                "Sync (Extended)",
                new DateTimeOffset(2026, 11, 3, 11, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 3, 12, 0, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 3, 10, 0, 0, TimeSpan.Zero)));

        var exportRes = await client.GetAsync($"/api/calendars/{personal.Id}/export/ics");
        Assert.Equal(HttpStatusCode.OK, exportRes.StatusCode);
        var ics = await exportRes.Content.ReadAsStringAsync();
        Assert.Contains("RRULE:FREQ=DAILY;COUNT=4", ics, StringComparison.Ordinal);
        Assert.Contains("EXDATE:20261102T100000Z", ics, StringComparison.Ordinal);
        Assert.Contains("RECURRENCE-ID:20261103T100000Z", ics, StringComparison.Ordinal);

        // Re-import into copyCal and verify expanded occurrences match exactly
        using var content = new StringContent(ics, Encoding.UTF8, "text/calendar");
        var importRes = await client.PostAsync($"/api/calendars/{copyCal.Id}/import/ics", content);
        Assert.Equal(HttpStatusCode.OK, importRes.StatusCode);

        var importedEvents = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            $"/api/events?calendarId={copyCal.Id}&from=2026-11-01T00:00:00Z&to=2026-11-10T00:00:00Z");
        Assert.NotNull(importedEvents);
        Assert.Equal(3, importedEvents.Count);
        Assert.Equal([1, 3, 4], importedEvents.Select(e => e.StartAt.Day).ToArray());
        Assert.Equal("Sync (Extended)", importedEvents[1].Title);
        Assert.Equal(11, importedEvents[1].StartAt.Hour);
    }

    [Fact]
    public async Task RecurringEvent_ShiftWholeSeriesWithAdjacentOverrides_DoesNotCollideOnUniqueIndex()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Daily Check-in",
                new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 1, 9, 30, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=DAILY;COUNT=4")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        // Create adjacent single-occurrence overrides on Nov 2 and Nov 3
        var ov2 = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Check-in Day 2",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 10, 30, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 2, 9, 0, 0, TimeSpan.Zero)));
        Assert.Equal(HttpStatusCode.OK, ov2.StatusCode);

        var ov3 = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Check-in Day 3",
                new DateTimeOffset(2026, 11, 3, 11, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 3, 11, 30, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 3, 9, 0, 0, TimeSpan.Zero)));
        Assert.Equal(HttpStatusCode.OK, ov3.StatusCode);

        // Shift the entire series forward by +1 day (would collide Nov 2 -> Nov 3 without two-phase update)
        var shiftRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Daily Check-in (Shifted)",
                new DateTimeOffset(2026, 11, 2, 9, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 9, 30, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=DAILY;COUNT=4",
                Scope: "series",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero)));
        Assert.Equal(HttpStatusCode.OK, shiftRes.StatusCode);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-10T00:00:00Z");
        Assert.NotNull(events);
        Assert.Equal(4, events.Count);
        Assert.Contains(events, e => e.Title == "Daily Check-in (Shifted)" && e.StartAt.Day == 2);
        Assert.Contains(events, e => e.Title == "Daily Check-in (Shifted)" && e.StartAt.Day == 5);
        Assert.Contains(events, e => e.Title == "Check-in Day 2" && e.IsRecurrenceException);
        Assert.Contains(events, e => e.Title == "Check-in Day 3" && e.IsRecurrenceException);
    }

    [Fact]
    public async Task RecurringEvent_EditSeriesTitleFromRescheduledOverride_DoesNotShiftSeries()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Weekly Sync",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 11, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        var origSecond = new DateTimeOffset(2026, 11, 9, 10, 0, 0, TimeSpan.Zero);
        var movedSecondStart = new DateTimeOffset(2026, 11, 10, 15, 0, 0, TimeSpan.Zero);
        var movedSecondEnd = new DateTimeOffset(2026, 11, 10, 16, 0, 0, TimeSpan.Zero);

        var overrideRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Weekly Sync (Moved)",
                movedSecondStart,
                movedSecondEnd,
                Scope: "single",
                OccurrenceStartAt: origSecond));
        Assert.Equal(HttpStatusCode.OK, overrideRes.StatusCode);
        var overrideEvt = await overrideRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(overrideEvt);

        // User opens the moved override, switches scope to "series", and edits ONLY the title
        var editSeriesRes = await client.PutAsJsonAsync(
            $"/api/events/{overrideEvt.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Weekly Sync (Renamed)",
                movedSecondStart,
                movedSecondEnd,
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Scope: "series",
                OccurrenceStartAt: origSecond));
        Assert.Equal(HttpStatusCode.OK, editSeriesRes.StatusCode);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(events);
        Assert.Equal(3, events.Count);

        // Occurrences 1 & 3 must stay on Nov 2 10:00 and Nov 16 10:00 (not shifted by +1d 5h!)
        Assert.Equal(new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero), events[0].StartAt);
        Assert.Equal("Weekly Sync (Renamed)", events[0].Title);
        Assert.Equal(movedSecondStart, events[1].StartAt);
        Assert.Equal(new DateTimeOffset(2026, 11, 16, 10, 0, 0, TimeSpan.Zero), events[2].StartAt);
        Assert.Equal("Weekly Sync (Renamed)", events[2].Title);
    }

    [Fact]
    public async Task RecurringEvent_ImportIcsWithUnsupportedRRule_WarnsAndRemainsVisibleAsSingleEvent()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var personal = (await client.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))![0];
        const string ics = """
            BEGIN:VCALENDAR
            VERSION:2.0
            PRODID:-//Test//EN
            BEGIN:VEVENT
            UID:hourly-event@test.local
            DTSTART:20261105T090000Z
            DTEND:20261105T100000Z
            SUMMARY:Hourly Monitor
            RRULE:FREQ=HOURLY;INTERVAL=2
            END:VEVENT
            BEGIN:VEVENT
            UID:monthly-byday@test.local
            DTSTART:20261110T140000Z
            DTEND:20261110T150000Z
            SUMMARY:Second Tuesday Sync
            RRULE:FREQ=MONTHLY;BYDAY=2TU
            END:VEVENT
            END:VCALENDAR
            """;

        using var content = new StringContent(ics, Encoding.UTF8, "text/calendar");
        var importRes = await client.PostAsync($"/api/calendars/{personal.Id}/import/ics", content);
        Assert.Equal(HttpStatusCode.OK, importRes.StatusCode);
        var summary = await importRes.Content.ReadFromJsonAsync<IcsImportResponse>();
        Assert.NotNull(summary);
        Assert.Equal(2, summary.ImportedCount);
        Assert.Equal(2, summary.Warnings.Count);

        var events = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(events);
        Assert.Equal(2, events.Count);
        Assert.Contains(events, e => e.Title == "Hourly Monitor" && !e.IsRecurring);
        Assert.Contains(events, e => e.Title == "Second Tuesday Sync" && !e.IsRecurring);
    }

    [Fact]
    public async Task CreateEvent_SourceExceeding80Chars_ReturnsBadRequest()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Long Source Event",
                new DateTimeOffset(2026, 11, 1, 9, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 1, 10, 0, 0, TimeSpan.Zero),
                Source: new string('s', 81)));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task RecurringEvent_AlertLivesOnMaster_InstancesAndExceptionsInheritIt()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var firstStart = new DateTimeOffset(2026, 11, 2, 9, 0, 0, TimeSpan.Zero);
        var createRes = await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Alerted Standup",
                firstStart,
                firstStart.AddMinutes(30),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Alert: true,
                AlertLeadTime: 20));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var master = await createRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);
        Assert.True(master.Alert);
        Assert.Equal(20, master.AlertLeadTime);

        var occurrences = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(occurrences);
        Assert.Equal(3, occurrences.Count);
        Assert.All(occurrences, e =>
        {
            Assert.True(e.Alert);
            Assert.Equal(20, e.AlertLeadTime);
        });

        // Editing a single occurrence ignores per-occurrence alert overrides; it inherits the series values.
        var secondStart = new DateTimeOffset(2026, 11, 9, 9, 0, 0, TimeSpan.Zero);
        var singleRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Alerted Standup (moved)",
                new DateTimeOffset(2026, 11, 9, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 9, 10, 30, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: secondStart,
                Alert: false,
                AlertLeadTime: 5));
        Assert.Equal(HttpStatusCode.OK, singleRes.StatusCode);
        var editedOccurrence = await singleRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(editedOccurrence);
        Assert.True(editedOccurrence.IsRecurrenceException);
        Assert.True(editedOccurrence.Alert);
        Assert.Equal(20, editedOccurrence.AlertLeadTime);

        // Editing the whole series updates the master, and every instance reflects the new alert values.
        var seriesRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Alerted Standup",
                firstStart,
                firstStart.AddMinutes(30),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Scope: "series",
                Alert: false,
                AlertLeadTime: 60));
        Assert.Equal(HttpStatusCode.OK, seriesRes.StatusCode);
        var updatedMaster = await seriesRes.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(updatedMaster);
        Assert.False(updatedMaster.Alert);
        Assert.Equal(60, updatedMaster.AlertLeadTime);

        var afterSeriesEdit = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(afterSeriesEdit);
        Assert.All(afterSeriesEdit, e =>
        {
            Assert.False(e.Alert);
            Assert.Equal(60, e.AlertLeadTime);
        });
    }

    [Fact]
    public async Task RecurringEvent_DeleteWholeSeries_SoftDeletesMasterAndExceptionRows()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Book Club",
                new DateTimeOffset(2026, 11, 5, 19, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 5, 20, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=4")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        var override2 = await (await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Book Club (Guest Author)",
                new DateTimeOffset(2026, 11, 12, 19, 30, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 12, 21, 0, 0, TimeSpan.Zero),
                Scope: "single",
                OccurrenceStartAt: new DateTimeOffset(2026, 11, 12, 19, 0, 0, TimeSpan.Zero))))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(override2);
        Assert.True(override2.IsRecurrenceException);

        var deleteRes = await client.DeleteAsync($"/api/events/{master.Id}?scope=series");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/events/{master.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/events/{override2.Id}")).StatusCode);
        var listed = await client.GetFromJsonAsync<List<CalendarEventDto>>(
            "/api/events?from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z");
        Assert.NotNull(listed);
        Assert.Empty(listed);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var masterRow = await db.CalendarEvents.AsNoTracking().SingleAsync(e => e.Id == master.Id);
        var overrideRow = await db.CalendarEvents.AsNoTracking().SingleAsync(e => e.Id == override2.Id);
        Assert.NotNull(masterRow.DeletedAt);
        Assert.NotNull(overrideRow.DeletedAt);
        Assert.True(masterRow.UpdatedAt >= master.UpdatedAt);
        Assert.True(overrideRow.UpdatedAt >= override2.UpdatedAt);
    }

    [Fact]
    public async Task RecurringEvent_EditSeriesFromExceptionRow_UsesMasterVersionConsistently()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Weekly Sync",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 11, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);
        Assert.Equal(1, master.Version);

        var origSecond = new DateTimeOffset(2026, 11, 9, 10, 0, 0, TimeSpan.Zero);
        var overrideEvt = await (await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Weekly Sync (Override)",
                origSecond,
                origSecond.AddHours(1),
                Scope: "single",
                OccurrenceStartAt: origSecond)))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(overrideEvt);
        Assert.True(overrideEvt.IsRecurrenceException);

        // Bump the master version so the exception row and master diverge.
        var seriesEdit = await client.PutAsJsonAsync(
            $"/api/events/{overrideEvt.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Weekly Sync v2",
                origSecond,
                origSecond.AddHours(1),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Scope: "series",
                OccurrenceStartAt: origSecond));
        Assert.Equal(HttpStatusCode.OK, seriesEdit.StatusCode);
        var masterV2 = await seriesEdit.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(masterV2);
        Assert.Equal(master.Id, masterV2.Id);
        Assert.Equal(2, masterV2.Version);

        // A stale expectedVersion (matching neither target) returns the master copy.
        var staleRes = await client.PutAsJsonAsync(
            $"/api/events/{overrideEvt.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Stale edit",
                origSecond,
                origSecond.AddHours(1),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Scope: "series",
                OccurrenceStartAt: origSecond,
                ExpectedVersion: 1));
        Assert.Equal(HttpStatusCode.Conflict, staleRes.StatusCode);
        var staleBody = await staleRes.Content.ReadFromJsonAsync<CalendarEventConflictResponse>();
        Assert.NotNull(staleBody);
        Assert.Equal(master.Id, staleBody.CurrentEvent.Id);
        Assert.Equal(2, staleBody.CurrentEvent.Version);

        // Editing the series from the exception row checks and bumps the master version.
        var nextEdit = await client.PutAsJsonAsync(
            $"/api/events/{overrideEvt.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Weekly Sync v3",
                origSecond,
                origSecond.AddHours(1),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3",
                Scope: "series",
                OccurrenceStartAt: origSecond,
                ExpectedVersion: 2));
        Assert.Equal(HttpStatusCode.OK, nextEdit.StatusCode);
        var masterV3 = await nextEdit.Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(masterV3);
        Assert.Equal(master.Id, masterV3.Id);
        Assert.Equal(3, masterV3.Version);
        Assert.Equal("Weekly Sync v3", masterV3.Title);

        // Deleting the series from the exception row also checks the master version.
        var staleDelete = await client.DeleteAsync(
            $"/api/events/{overrideEvt.Id}?scope=series&expectedVersion=2");
        Assert.Equal(HttpStatusCode.Conflict, staleDelete.StatusCode);
        var staleDeleteBody = await staleDelete.Content.ReadFromJsonAsync<CalendarEventConflictResponse>();
        Assert.NotNull(staleDeleteBody);
        Assert.Equal(master.Id, staleDeleteBody.CurrentEvent.Id);
        Assert.Equal(3, staleDeleteBody.CurrentEvent.Version);

        var deleteSeries = await client.DeleteAsync(
            $"/api/events/{overrideEvt.Id}?scope=series&expectedVersion=3");
        Assert.Equal(HttpStatusCode.NoContent, deleteSeries.StatusCode);
    }

    [Fact]
    public async Task RecurringEvent_ClearingSeriesRecurrenceRule_SoftDeletesOverridesForSyncTombstones()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var master = await (await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                "Series",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 11, 0, 0, TimeSpan.Zero),
                RecurrenceRule: "FREQ=WEEKLY;COUNT=3")))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(master);

        var origSecond = new DateTimeOffset(2026, 11, 9, 10, 0, 0, TimeSpan.Zero);
        var overrideEvt = await (await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Series (edited occurrence)",
                origSecond.AddHours(2),
                origSecond.AddHours(3),
                Scope: "single",
                OccurrenceStartAt: origSecond)))
            .Content.ReadFromJsonAsync<CalendarEventDto>();
        Assert.NotNull(overrideEvt);

        var feedBefore = await client.GetFromJsonAsync<SyncFeedProbe>("/api/sync/changes");
        Assert.NotNull(feedBefore);
        Assert.False(string.IsNullOrEmpty(feedBefore.Cursor));

        // Clear the recurrence rule: the series becomes standalone and old overrides are tombstoned.
        var clearRes = await client.PutAsJsonAsync(
            $"/api/events/{master.Id}",
            new UpdateEventRequest(
                master.CalendarId,
                "Standalone now",
                new DateTimeOffset(2026, 11, 2, 10, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 11, 2, 11, 0, 0, TimeSpan.Zero),
                RecurrenceRule: null,
                Scope: "series"));
        Assert.Equal(HttpStatusCode.OK, clearRes.StatusCode);

        Assert.Equal(
            HttpStatusCode.NotFound,
            (await client.GetAsync($"/api/events/{overrideEvt.Id}")).StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var overrideRow = await db.CalendarEvents.AsNoTracking().SingleAsync(e => e.Id == overrideEvt.Id);
        Assert.NotNull(overrideRow.DeletedAt);
        Assert.True(overrideRow.UpdatedAt >= overrideEvt.UpdatedAt);

        var feedRes = await client.GetAsync(
            $"/api/sync/changes?since={Uri.EscapeDataString(feedBefore.Cursor)}");
        Assert.Equal(HttpStatusCode.OK, feedRes.StatusCode);
        using var doc = JsonDocument.Parse(await feedRes.Content.ReadAsStringAsync());
        var tombstone = doc.RootElement.GetProperty("changes").EnumerateArray().FirstOrDefault(c =>
            c.GetProperty("entityType").GetString() == "calendarEvent"
            && c.GetProperty("id").GetGuid() == overrideEvt.Id
            && c.GetProperty("deleted").GetBoolean());
        Assert.Equal(JsonValueKind.Object, tombstone.ValueKind);
        Assert.True(tombstone.GetProperty("deleted").GetBoolean());
    }

    private sealed record SyncFeedProbe(string Cursor, bool HasMore, JsonElement Changes);
}
