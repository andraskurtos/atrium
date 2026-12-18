using Atrium.Api.Learning;

namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Recurring exam-risk trigger: on each schedule tick, notifies for every upcoming
/// exam within the configured horizon whose Projected Mastery is below its target
/// mastery. Uses the shared study-next upcoming-exam projection (uncapped) so it
/// never keeps a parallel mastery computation and never misses exams past the UI's
/// 6-exam display cap.
/// </summary>
public sealed class ExamRiskTrigger(NotificationDeliveryService delivery) : INotificationTrigger
{
    public const string TriggerTypeValue = NotificationTriggerTypes.ExamRisk;
    public const string TargetUrl = "/#university";

    public string TriggerType => TriggerTypeValue;

    public async Task EvaluateAsync(NotificationTriggerContext context, CancellationToken ct)
    {
        if (!context.Preferences.NotifyExamRisk)
        {
            return;
        }

        if (context.ScheduleTick is not { } tick)
        {
            return;
        }

        var exams = await ReviewQueueBuilder.BuildUpcomingExamsAsync(
            context.Db,
            context.UserId,
            context.Now,
            ct);

        var horizon = TimeSpan.FromDays(Math.Max(0, context.Preferences.NotifyExamHorizonDays));
        foreach (var exam in exams)
        {
            var timeUntilExam = exam.ExamAt - context.Now;
            if (timeUntilExam < TimeSpan.Zero || timeUntilExam > horizon)
            {
                continue;
            }

            if (exam.ProjectedAverageMasteryPercent >= exam.TargetMasteryPercent)
            {
                continue;
            }

            var dedupKey = NotificationDedupKeys.ForTick(
                TriggerType,
                $"{exam.ExamItemId}",
                tick.SlotKey);
            if (await delivery.HasProducedAsync(context.UserId, dedupKey, ct))
            {
                continue;
            }

            var projectedRounded = Math.Round(
                exam.ProjectedAverageMasteryPercent,
                0,
                MidpointRounding.AwayFromZero);
            const string title = "Exam risk";
            var body = $"{exam.Title}: projected {projectedRounded:0}% mastery, target {exam.TargetMasteryPercent}%.";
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
}
