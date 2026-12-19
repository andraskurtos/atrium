using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Learning;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class SyncEndpoints
{
    public const int DefaultPageSize = 200;

    public static IEndpointRouteBuilder MapSyncEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/sync").RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/changes", async (
            string? since,
            int? limit,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null)
            {
                return Results.Unauthorized();
            }

            var hasSince = !string.IsNullOrWhiteSpace(since);
            DateTimeOffset? sinceAt = null;
            var sinceId = Guid.Empty;
            if (hasSince)
            {
                if (!SyncCursor.TryDecode(since, out var decodedAt, out var decodedId))
                {
                    return Results.BadRequest(new { error = "Invalid sync cursor." });
                }

                sinceAt = decodedAt;
                sinceId = decodedId;
            }

            var pageSize = limit.HasValue
                ? Math.Clamp(limit.Value, 1, DefaultPageSize)
                : DefaultPageSize;
            var sinceTicks = sinceAt?.UtcDateTime.Ticks ?? 0L;

            bool IsAfter(DateTimeOffset updatedAt, Guid id)
            {
                if (!sinceAt.HasValue)
                {
                    return true;
                }

                var ticks = updatedAt.UtcDateTime.Ticks;
                return ticks > sinceTicks || (ticks == sinceTicks && id.CompareTo(sinceId) > 0);
            }

            var allFolders = await db.NoteFolders
                .AsNoTracking()
                .Where(f => f.UserId == userId.Value)
                .ToListAsync(ct);
            var activeFolders = allFolders.Where(f => f.DeletedAt == null).ToList();
            var folderMap = activeFolders.ToDictionary(f => f.Id);
            var effectiveFolderAccess = NoteEndpoints.ComputeEffectiveFolderAccess(folderMap);
            var globalAutoExtract = await NoteEndpoints.GetGlobalAutoExtractAsync(db, userId.Value, ct);

            var notes = await db.Notes
                .AsNoTracking()
                .Include(n => n.Tags)
                .Include(n => n.Recipe)
                    .ThenInclude(r => r!.User)
                .Where(n => n.UserId == userId.Value)
                .ToListAsync(ct);
            var activeNotes = notes.Where(n => n.DeletedAt == null).ToList();
            var linkLabels = await NoteEndpoints.BuildLinkLabelsAsync(db, userId.Value, activeNotes, ct);

            var calendars = await db.Calendars
                .AsNoTracking()
                .Where(c => c.UserId == userId.Value)
                .ToListAsync(ct);

            var events = await db.CalendarEvents
                .AsNoTracking()
                .Include(e => e.Calendar)
                .Where(e => e.UserId == userId.Value)
                .ToListAsync(ct);

            // Known scaling limitation: the feed materialises the user's rows and
            // filters/pages in memory. Revisit with cursor predicates at the query
            // layer if per-user data grows beyond the current bounded page size.
            var changes = new List<SyncChangeDto>();
            foreach (var folder in allFolders)
            {
                if (folder.DeletedAt is not null)
                {
                    changes.Add(new SyncChangeDto(
                        SyncEntityTypes.NoteFolder,
                        folder.Id,
                        true,
                        folder.UpdatedAt,
                        folder.Version,
                        null));
                    continue;
                }

                var effectiveAgent = effectiveFolderAccess.GetValueOrDefault(folder.Id, true);
                var effectiveSync = NoteEndpoints.ComputeEffectiveFolderGraphSync(
                    folder, folderMap, effectiveAgent, globalAutoExtract);
                changes.Add(new SyncChangeDto(
                    SyncEntityTypes.NoteFolder,
                    folder.Id,
                    false,
                    folder.UpdatedAt,
                    folder.Version,
                    NoteEndpoints.ToFolderDto(folder, effectiveAgent, effectiveSync)));
            }

            foreach (var note in notes)
            {
                if (note.DeletedAt is not null)
                {
                    changes.Add(new SyncChangeDto(
                        SyncEntityTypes.Note,
                        note.Id,
                        true,
                        note.UpdatedAt,
                        note.Version,
                        null));
                    continue;
                }

                var effectiveAgent = NoteEndpoints.IsNoteAgentReadable(note, effectiveFolderAccess);
                var effectiveSync = KnowledgeGraphService.ComputeEffectiveNoteGraphSync(
                    note, folderMap, globalAutoExtract, effectiveAgent);
                var label = linkLabels.GetValueOrDefault(note.Id) ?? NoteEndpoints.BuildRecipeLinkLabel(note, userId.Value);
                changes.Add(new SyncChangeDto(
                    SyncEntityTypes.Note,
                    note.Id,
                    false,
                    note.UpdatedAt,
                    note.Version,
                    NoteEndpoints.ToDetailDto(note, effectiveAgent, label, effectiveSync)));
            }

            foreach (var calendar in calendars)
            {
                changes.Add(new SyncChangeDto(
                    SyncEntityTypes.Calendar,
                    calendar.Id,
                    false,
                    calendar.UpdatedAt,
                    0,
                    CalendarEndpoints.ToCalendarDto(calendar)));
            }

            foreach (var evt in events)
            {
                if (evt.DeletedAt is not null)
                {
                    changes.Add(new SyncChangeDto(
                        SyncEntityTypes.CalendarEvent,
                        evt.Id,
                        true,
                        evt.UpdatedAt,
                        evt.Version,
                        null));
                    continue;
                }

                if (evt.Calendar is null)
                {
                    continue;
                }

                changes.Add(new SyncChangeDto(
                    SyncEntityTypes.CalendarEvent,
                    evt.Id,
                    false,
                    evt.UpdatedAt,
                    evt.Version,
                    CalendarEndpoints.ToEventDto(evt, evt.Calendar)));
            }

            changes = changes
                .Where(c => hasSince || !c.Deleted)
                .Where(c => IsAfter(c.UpdatedAt, c.Id))
                .OrderBy(c => c.UpdatedAt.UtcDateTime.Ticks)
                .ThenBy(c => c.Id)
                .ToList();

            var hasMore = changes.Count > pageSize;
            if (hasMore)
            {
                changes = changes.Take(pageSize).ToList();
            }

            var cursor = changes.Count > 0
                ? SyncCursor.Encode(changes[^1].UpdatedAt, changes[^1].Id)
                : (hasSince ? since! : string.Empty);

            return Results.Ok(new SyncChangesResponse(cursor, hasMore, changes));
        });

        return app;
    }
}
