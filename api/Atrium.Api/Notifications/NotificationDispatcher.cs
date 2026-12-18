using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Atrium.Api.Learning;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications;

/// <summary>
/// Unified push-notification dispatcher. Polls on a short periodic timer and,
/// for each eligible user, evaluates the recurring Notification Schedule in
/// that user's local timezone, persists produced notifications for dedup, and
/// delivers them through <see cref="IPushSender"/>.
/// </summary>
public sealed partial class NotificationDispatcher(
    IServiceScopeFactory scopeFactory,
    IConfiguration configuration,
    ILogger<NotificationDispatcher> logger) : BackgroundService
{
    public const string StudyNextTargetUrl = "/#learning/review";
    private const int StudyNextRecommendationLimit = 50;
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(60);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!configuration.GetValue("Atrium:Push:EnableDispatcher", true))
        {
            return;
        }

        try
        {
            using var timer = new PeriodicTimer(PollInterval);
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                await RunTickAsync(stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown.
        }
        catch (Exception ex)
        {
            LogWorkerFailed(logger, ex);
        }
    }

    /// <summary>
    /// Evaluates every eligible user once. Public so tests can drive the
    /// dispatcher deterministically with a fixed <see cref="TimeProvider"/>.
    /// </summary>
    public async Task RunTickAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var pushSender = scope.ServiceProvider.GetRequiredService<IPushSender>();
        var pushSubscriptions = scope.ServiceProvider.GetRequiredService<PushSubscriptionService>();
        var timeProvider = scope.ServiceProvider.GetRequiredService<TimeProvider>();

        if (!pushSender.IsConfigured)
        {
            return;
        }

        var now = timeProvider.GetUtcNow();
        var candidatePreferences = await db.UserPreferences
            .AsNoTracking()
            .Where(p => p.EnablePushNotifications)
            .ToListAsync(ct);

        foreach (var preferences in candidatePreferences)
        {
            try
            {
                await ProcessUserAsync(
                    db,
                    pushSender,
                    pushSubscriptions,
                    preferences,
                    now,
                    ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                LogUserDispatchFailed(logger, preferences.UserId, ex);
                db.ChangeTracker.Clear();
            }
        }
    }

    private static async Task ProcessUserAsync(
        AppDbContext db,
        IPushSender pushSender,
        PushSubscriptionService pushSubscriptions,
        UserPreferences preferences,
        DateTimeOffset now,
        CancellationToken ct)
    {
        // Only recurring triggers respect the shared schedule window; future
        // event-driven triggers will branch before the schedule check.
        if (!preferences.NotifyStudyNext)
        {
            return;
        }

        var userId = preferences.UserId;
        var timeZone = await EmailUserTimeZone.ResolveForUserAsync(db, userId, ct);
        var tick = NotificationScheduleCalculator.ResolveActiveTick(
            now,
            timeZone,
            preferences.NotifyIntervalHours,
            preferences.NotifyWindowStart,
            preferences.NotifyWindowEnd);
        if (tick is null)
        {
            return;
        }

        var targets = await pushSubscriptions.ListTargetsAsync(userId, ct);
        if (targets.Count == 0)
        {
            return;
        }

        await DispatchStudyNextAsync(db, pushSender, userId, now, tick.Value, targets, ct);
    }

    private static async Task DispatchStudyNextAsync(
        AppDbContext db,
        IPushSender pushSender,
        Guid userId,
        DateTimeOffset now,
        NotificationScheduleTick tick,
        IReadOnlyList<PushDeviceTarget> targets,
        CancellationToken ct)
    {
        var dedupKey = BuildDedupKey(NotificationTriggerTypes.StudyNext, "queue", tick);
        var alreadyProduced = await db.Notifications
            .AsNoTracking()
            .AnyAsync(n => n.UserId == userId && n.DedupKey == dedupKey, ct);
        if (alreadyProduced)
        {
            return;
        }

        var studyNext = await ReviewQueueBuilder.BuildStudyNextAsync(
            db,
            userId,
            now,
            StudyNextRecommendationLimit,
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
        var payload = new PushPayload(title, body, StudyNextTargetUrl, "atrium-study-next");

        await DeliverAsync(
            db,
            pushSender,
            userId,
            NotificationTriggerTypes.StudyNext,
            dedupKey,
            title,
            body,
            StudyNextTargetUrl,
            payload,
            targets,
            now,
            ct);
    }

    private static string BuildDedupKey(string triggerType, string itemKey, NotificationScheduleTick tick) =>
        $"{triggerType}:{itemKey}:{tick.SlotKey}";

    private static async Task DeliverAsync(
        AppDbContext db,
        IPushSender pushSender,
        Guid userId,
        string triggerType,
        string dedupKey,
        string title,
        string body,
        string targetUrl,
        PushPayload payload,
        IReadOnlyList<PushDeviceTarget> targets,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var notification = new Notification
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            TriggerType = triggerType,
            DedupKey = dedupKey,
            Title = title,
            Body = body,
            TargetUrl = targetUrl,
            DeliveryState = NotificationDeliveryStates.Pending,
            CreatedAt = now,
        };
        db.Notifications.Add(notification);
        await db.SaveChangesAsync(ct);

        var sentAny = false;
        var deadSubscriptionIds = new List<Guid>();
        foreach (var device in targets)
        {
            var result = await pushSender.SendAsync(device.Target, payload, ct);
            if (result.IsSuccess)
            {
                sentAny = true;
            }
            else if (result.IsDead)
            {
                deadSubscriptionIds.Add(device.SubscriptionId);
            }
        }

        if (deadSubscriptionIds.Count > 0)
        {
            var deadSubscriptions = await db.PushSubscriptions
                .Where(s => s.UserId == userId && deadSubscriptionIds.Contains(s.Id))
                .ToListAsync(ct);
            db.PushSubscriptions.RemoveRange(deadSubscriptions);
        }

        notification.DeliveryState = sentAny
            ? NotificationDeliveryStates.Sent
            : NotificationDeliveryStates.Failed;
        notification.DeliveredAt = sentAny ? now : null;
        await db.SaveChangesAsync(ct);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Notification dispatcher stopped with an error.")]
    private static partial void LogWorkerFailed(ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Notification dispatch failed for user {UserId}.")]
    private static partial void LogUserDispatchFailed(ILogger logger, Guid userId, Exception exception);
}
