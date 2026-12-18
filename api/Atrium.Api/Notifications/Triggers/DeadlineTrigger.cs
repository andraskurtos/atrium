using Atrium.Api.Endpoints;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Recurring deadline trigger: on each schedule tick, notifies for every upcoming
/// university deadline within the configured horizon, measured in the user's local
/// timezone. Deadlines notify through and including their local due date, and never
/// after. All-day deadlines are stored as UTC-midnight date keys, so their date is
/// compared directly against the user's local today instead of being shifted by the
/// user's UTC offset. Uses the same filtering as the upcoming-deadlines endpoint
/// (active course, dated homework/semester assignment, not completed or graded).
/// </summary>
public sealed class DeadlineTrigger(NotificationDeliveryService delivery) : INotificationTrigger
{
    public const string TriggerTypeValue = NotificationTriggerTypes.Deadline;
    public const string TargetUrl = "/";

    public string TriggerType => TriggerTypeValue;

    public async Task EvaluateAsync(NotificationTriggerContext context, CancellationToken ct)
    {
        if (!context.Preferences.NotifyDeadlines)
        {
            return;
        }

        if (context.ScheduleTick is not { } tick)
        {
            return;
        }

        var localNow = TimeZoneInfo.ConvertTime(context.Now, context.TimeZone);
        var today = DateOnly.FromDateTime(localNow.DateTime);
        var horizonDays = Math.Max(0, context.Preferences.NotifyDeadlineHorizonDays);
        var horizonEnd = today.AddDays(horizonDays);

        var items = await context.Db.UniversityActivityItems
            .AsNoTracking()
            .Include(i => i.Activity)
            .Include(i => i.Course)
            .Include(i => i.CalendarEvent)
            .Where(i => i.UserId == context.UserId
                && i.CalendarEvent != null
                && i.Course.Status == "active"
                && (i.Activity.ActivityType == "homework_assignment"
                    || i.Activity.ActivityType == "semester_assignment"))
            .ToListAsync(ct);

        var deadlines = items
            .Select(i => UniversityEndpoints.ToUpcomingDeadlineDto(i, i.Course, i.Activity))
            .Where(d => !d.EffectiveIsCompleted)
            .OrderBy(d => d.DueAt)
            .ThenBy(d => d.Title, StringComparer.OrdinalIgnoreCase);

        foreach (var deadline in deadlines)
        {
            var dueDate = GetDeadlineLocalDate(deadline.DueAt, deadline.IsAllDay, context.TimeZone);
            if (dueDate < today || dueDate > horizonEnd)
            {
                continue;
            }

            var dedupKey = NotificationDedupKeys.ForTick(TriggerType, $"{deadline.ItemId}", tick.SlotKey);
            if (await delivery.HasProducedAsync(context.UserId, dedupKey, ct))
            {
                continue;
            }

            var daysRemaining = dueDate.DayNumber - today.DayNumber;
            const string title = "Deadline";
            var body = daysRemaining switch
            {
                0 => $"{deadline.Title} ({deadline.CourseName}) is due today.",
                1 => $"{deadline.Title} ({deadline.CourseName}) is due tomorrow.",
                _ => $"{deadline.Title} ({deadline.CourseName}) is due in {daysRemaining} days.",
            };
            var payload = new PushPayload(title, body, TargetUrl, dedupKey);

            await delivery.DeliverAsync(
                new NotificationDeliveryRequest(
                    context.UserId,
                    TriggerType,
                    dedupKey,
                    payload,
                    context.Targets,
                    context.Now),
                ct);
        }
    }

    /// <summary>
    /// All-day deadlines store the date key as UTC midnight, so adding the user's UTC
    /// offset would shift the date for negative offsets. Timed deadlines use the user's
    /// local calendar date.
    /// </summary>
    private static DateOnly GetDeadlineLocalDate(
        DateTimeOffset dueAt,
        bool isAllDay,
        TimeZoneInfo timeZone)
    {
        if (isAllDay)
        {
            return DateOnly.FromDateTime(dueAt.UtcDateTime);
        }

        var localDue = TimeZoneInfo.ConvertTime(dueAt, timeZone);
        return DateOnly.FromDateTime(localDue.DateTime);
    }
}
