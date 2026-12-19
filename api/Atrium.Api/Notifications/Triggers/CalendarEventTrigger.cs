using System.Globalization;
using Atrium.Api.Calendar;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Event-driven calendar alert trigger. Fires on any dispatcher tick (ignoring
/// <see cref="NotificationTriggerContext.ScheduleTick"/>) when a confirmed, alerted
/// occurrence is due: timed events at <c>StartAt - AlertLeadTime</c> (and never once
/// started), all-day events at the notification window start on the event's stored
/// date key in the user's local timezone. Recurring occurrences and
/// single-occurrence overrides inherit the alert flag and lead time from their
/// <see cref="CalendarEvent.RecurrenceMaster"/>.
/// Gated by <see cref="Data.Entities.UserPreferences.NotifyEvents"/> and
/// <see cref="Data.Entities.UserPreferences.EventReminders"/>.
/// </summary>
public sealed class CalendarEventTrigger : INotificationTrigger
{
    public const string TriggerTypeValue = NotificationTriggerTypes.CalendarEvent;
    public const string TargetUrl = "/";

    private const string ConfirmedStatus = "confirmed";

    public string TriggerType => TriggerTypeValue;

    public async Task EvaluateAsync(NotificationTriggerContext context, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(context);

        if (!context.Preferences.NotifyEvents || !context.Preferences.EventReminders)
        {
            return;
        }

        var userId = context.UserId;
        var now = context.Now.ToUniversalTime();

        var roots = await context.Db.CalendarEvents
            .AsNoTracking()
            .Include(e => e.Calendar)
            .Where(e => e.UserId == userId && e.RecurrenceMasterId == null && e.Alert && e.DeletedAt == null)
            .ToListAsync(ct);

        var confirmedRoots = roots
            .Where(e => string.Equals(e.Status, ConfirmedStatus, StringComparison.OrdinalIgnoreCase))
            .OrderBy(e => e.StartAt)
            .ThenBy(e => e.Id)
            .ToList();
        if (confirmedRoots.Count == 0)
        {
            return;
        }

        var rootIds = confirmedRoots.Select(e => e.Id).ToList();
        var overrides = await context.Db.CalendarEvents
            .AsNoTracking()
            .Where(e =>
                e.UserId == userId
                && e.RecurrenceMasterId != null
                && rootIds.Contains(e.RecurrenceMasterId.Value))
            .ToListAsync(ct);
        var overridesByRoot = overrides
            .GroupBy(e => e.RecurrenceMasterId!.Value)
            .ToDictionary(g => g.Key, g => g.ToList());

        foreach (var root in confirmedRoots)
        {
            overridesByRoot.TryGetValue(root.Id, out var rootOverrides);
            rootOverrides ??= [];

            // Any override (active or deleted) replaces the base occurrence at its original start.
            var suppressedStarts = new HashSet<DateTimeOffset>(
                rootOverrides
                    .Where(o => o.RecurrenceOriginalStartAt.HasValue)
                    .Select(o => o.RecurrenceOriginalStartAt!.Value.ToUniversalTime()));

            var leadMinutes = Math.Clamp(
                root.AlertLeadTime,
                NotificationLimits.MinAlertLeadTimeMinutes,
                NotificationLimits.MaxAlertLeadTimeMinutes);

            if (string.IsNullOrWhiteSpace(root.RecurrenceRule))
            {
                var startUtc = root.StartAt.ToUniversalTime();
                if (IsDue(now, startUtc, root.IsAllDay, leadMinutes, context))
                {
                    await NotifyAsync(context, root.Id, startUtc, startUtc, root.Title, root.IsAllDay, ct);
                }
            }
            else
            {
                // Range covers all-day occurrences earlier "today" in the user's timezone plus
                // the full lead-time horizon for timed occurrences.
                var rangeFrom = now.AddDays(-2);
                var rangeTo = now.AddMinutes(NotificationLimits.MaxAlertLeadTimeMinutes).AddDays(2);
                var occurrences = RRuleExpander.ExpandOccurrences(
                    root.StartAt.ToUniversalTime(),
                    root.EndAt.ToUniversalTime(),
                    root.IsAllDay,
                    root.Timezone ?? root.Calendar.Timezone,
                    root.RecurrenceRule,
                    rangeFrom,
                    rangeTo);

                foreach (var (occStart, _) in occurrences)
                {
                    var occStartUtc = occStart.ToUniversalTime();
                    if (suppressedStarts.Contains(occStartUtc))
                    {
                        continue;
                    }

                    if (IsDue(now, occStartUtc, root.IsAllDay, leadMinutes, context))
                    {
                        await NotifyAsync(context, root.Id, occStartUtc, occStartUtc, root.Title, root.IsAllDay, ct);
                    }
                }
            }

            // Active (non-deleted) exceptions inherit the series alert flag and lead time.
            foreach (var ov in rootOverrides)
            {
                if (ov.IsRecurrenceExceptionDeleted)
                {
                    continue;
                }

                if (!string.Equals(ov.Status, ConfirmedStatus, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                var ovStartUtc = ov.StartAt.ToUniversalTime();
                if (!IsDue(now, ovStartUtc, ov.IsAllDay, leadMinutes, context))
                {
                    continue;
                }

                var occurrenceKeyStart = (ov.RecurrenceOriginalStartAt ?? ov.StartAt).ToUniversalTime();
                await NotifyAsync(context, root.Id, occurrenceKeyStart, ovStartUtc, ov.Title, ov.IsAllDay, ct);
            }
        }
    }

    private static bool IsDue(
        DateTimeOffset now,
        DateTimeOffset startUtc,
        bool isAllDay,
        int leadMinutes,
        NotificationTriggerContext context)
    {
        if (isAllDay)
        {
            // All-day events are stored as a UTC-midnight date key. Compare that stored
            // date key with the user's local calendar date (not the UTC date of `now`),
            // and fire once local time reaches the notification window start on that date.
            var eventDate = DateOnly.FromDateTime(startUtc.UtcDateTime);
            var localNow = TimeZoneInfo.ConvertTime(now, context.TimeZone);
            if (DateOnly.FromDateTime(localNow.DateTime) != eventDate)
            {
                return false;
            }

            return TimeOnly.FromDateTime(localNow.DateTime) >= context.Preferences.NotifyWindowStart;
        }

        var lead = TimeSpan.FromMinutes(leadMinutes);
        return now >= startUtc - lead && now < startUtc;
    }

    private static async Task NotifyAsync(
        NotificationTriggerContext context,
        Guid eventId,
        DateTimeOffset occurrenceKeyStartUtc,
        DateTimeOffset displayStartUtc,
        string title,
        bool isAllDay,
        CancellationToken ct)
    {
        var dedupKey = NotificationDedupKeys.ForOccurrence(
            TriggerTypeValue,
            eventId,
            occurrenceKeyStartUtc);
        if (await context.Delivery.HasProducedAsync(context.UserId, dedupKey, ct))
        {
            return;
        }

        var safeTitle = string.IsNullOrWhiteSpace(title) ? "Calendar event" : title;
        var body = isAllDay
            ? "All day today."
            : $"Starts at {TimeZoneInfo.ConvertTime(displayStartUtc, context.TimeZone).ToString("HH:mm", CultureInfo.InvariantCulture)}.";
        var payload = new PushPayload(safeTitle, body, TargetUrl, dedupKey);

        await context.Delivery.DeliverAsync(
            new NotificationDeliveryRequest(
                context.UserId,
                TriggerTypeValue,
                dedupKey,
                payload,
                context.Targets,
                context.Now),
            ct);
    }
}
