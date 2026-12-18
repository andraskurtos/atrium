using Atrium.Api.Learning;

namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Recurring exam-risk trigger: on each schedule tick, notifies for every upcoming
/// exam within the configured horizon whose Projected Mastery is below its target
/// mastery. Uses the shared study-next upcoming-exam projection so it never keeps a
/// parallel mastery computation.
/// </summary>
public sealed class ExamRiskTrigger(NotificationDeliveryService delivery) : INotificationTrigger
{
    public const string TriggerTypeName = "exam_risk";
    public const string TargetUrl = "/#university";

    public string TriggerType => TriggerTypeName;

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

        var studyNext = await ReviewQueueBuilder.BuildStudyNextAsync(
            context.Db,
            context.UserId,
            context.Now,
            recommendationLimit: 1,
            includeUniversityItems: true,
            ct);

        var horizon = TimeSpan.FromDays(Math.Max(0, context.Preferences.NotifyExamHorizonDays));
        foreach (var exam in studyNext.UpcomingExams)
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

            var dedupKey = $"{TriggerType}:{exam.ExamItemId}:{tick.SlotKey}";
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
            var payload = new PushPayload(title, body, TargetUrl, "atrium-exam-risk");

            await delivery.DeliverAsync(
                context.UserId,
                TriggerType,
                dedupKey,
                title,
                body,
                TargetUrl,
                payload,
                context.Targets,
                context.Now,
                ct);
        }
    }
}
