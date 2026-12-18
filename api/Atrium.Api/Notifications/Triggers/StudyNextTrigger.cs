using Atrium.Api.Learning;

namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Recurring study-next trigger: on each schedule tick, notifies when the user's
/// due review queue is non-empty, reporting how many items are due.
/// </summary>
public sealed class StudyNextTrigger(NotificationDeliveryService delivery) : INotificationTrigger
{
    public const string TargetUrl = "/";
    private const int RecommendationLimit = 50;

    public string TriggerType => NotificationTriggerTypes.StudyNext;

    public async Task EvaluateAsync(NotificationTriggerContext context, CancellationToken ct)
    {
        if (!context.Preferences.NotifyStudyNext)
        {
            return;
        }

        if (context.ScheduleTick is not { } tick)
        {
            return;
        }

        var dedupKey = NotificationDedupKeys.ForTick(
            TriggerType,
            NotificationDedupKeys.QueueItemKey,
            tick.SlotKey);
        if (await delivery.HasProducedAsync(context.UserId, dedupKey, ct))
        {
            return;
        }

        var studyNext = await ReviewQueueBuilder.BuildStudyNextAsync(
            context.Db,
            context.UserId,
            context.Now,
            RecommendationLimit,
            includeUniversityItems: true,
            ct);
        var dueCount = studyNext.Recommendations.Count(r => r.IsDue);
        if (dueCount == 0)
        {
            return;
        }

        const string title = "Study next";
        var body = dueCount == 1
            ? "1 review item is due."
            : $"{dueCount} review items are due.";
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
