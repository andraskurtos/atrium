using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Data;

public enum ClientIdEntityKind
{
    Note,
    NoteFolder,
    CalendarEvent,
}

public static class ClientIdOwnership
{
    public const string ConflictError = "An item with this id already exists.";

    /// <summary>
    /// Returns true when a client-supplied id is already used by another entity kind
    /// or by a different user. Callers first check their own entity table for the
    /// same-user idempotent replay before calling this.
    /// </summary>
    public static async Task<bool> IsTakenByOtherAsync(
        AppDbContext db,
        Guid id,
        Guid userId,
        ClientIdEntityKind ownKind,
        CancellationToken ct)
    {
        var noteTaken = ownKind == ClientIdEntityKind.Note
            ? await db.Notes.AnyAsync(n => n.Id == id && n.UserId != userId, ct)
            : await db.Notes.AnyAsync(n => n.Id == id, ct);
        if (noteTaken)
        {
            return true;
        }

        var folderTaken = ownKind == ClientIdEntityKind.NoteFolder
            ? await db.NoteFolders.AnyAsync(f => f.Id == id && f.UserId != userId, ct)
            : await db.NoteFolders.AnyAsync(f => f.Id == id, ct);
        if (folderTaken)
        {
            return true;
        }

        return ownKind == ClientIdEntityKind.CalendarEvent
            ? await db.CalendarEvents.AnyAsync(e => e.Id == id && e.UserId != userId, ct)
            : await db.CalendarEvents.AnyAsync(e => e.Id == id, ct);
    }
}
