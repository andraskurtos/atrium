using Atrium.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Email;

/// <summary>
/// Shared user timezone lookup for the email workflows: loads the user's stored
/// timezone id and resolves it through <see cref="EmailScheduleCalculator"/>.
/// </summary>
public static class EmailUserTimeZone
{
    public static async Task<TimeZoneInfo> ResolveForUserAsync(
        AppDbContext db,
        Guid userId,
        CancellationToken ct)
    {
        var timezoneId = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => u.Timezone)
            .FirstOrDefaultAsync(ct);
        return EmailScheduleCalculator.ResolveTimeZone(timezoneId);
    }
}
