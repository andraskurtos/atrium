using System.Globalization;
using System.Text;

namespace Atrium.Api.Endpoints;

public static class SyncEntityTypes
{
    public const string Note = "note";
    public const string NoteFolder = "noteFolder";
    public const string Calendar = "calendar";
    public const string CalendarEvent = "calendarEvent";
}

public sealed record SyncChangeDto(
    string EntityType,
    Guid Id,
    bool Deleted,
    DateTimeOffset UpdatedAt,
    int Version,
    object? Payload);

public sealed record SyncChangesResponse(
    string Cursor,
    bool HasMore,
    IReadOnlyList<SyncChangeDto> Changes);

public static class SyncCursor
{
    public static string Encode(DateTimeOffset updatedAt, Guid id)
    {
        var raw = $"{updatedAt.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture)}|{id:D}";
        return Convert.ToBase64String(Encoding.UTF8.GetBytes(raw))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }

    public static bool TryDecode(string? cursor, out DateTimeOffset updatedAt, out Guid id)
    {
        updatedAt = default;
        id = default;
        if (string.IsNullOrWhiteSpace(cursor))
        {
            return false;
        }

        try
        {
            var padded = cursor.Replace('-', '+').Replace('_', '/');
            padded = (padded.Length % 4) switch
            {
                2 => padded + "==",
                3 => padded + "=",
                _ => padded,
            };
            var raw = Encoding.UTF8.GetString(Convert.FromBase64String(padded));
            var separator = raw.LastIndexOf('|');
            if (separator <= 0)
            {
                return false;
            }

            if (!DateTimeOffset.TryParse(
                    raw[..separator],
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.RoundtripKind,
                    out var parsedAt))
            {
                return false;
            }

            if (!Guid.TryParse(raw[(separator + 1)..], out var parsedId))
            {
                return false;
            }

            updatedAt = parsedAt.ToUniversalTime();
            id = parsedId;
            return true;
        }
        catch (FormatException)
        {
            return false;
        }
    }
}
