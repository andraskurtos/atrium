using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications;

/// <summary>
/// Unified push-notification dispatcher. Polls on a short periodic timer and,
/// for each eligible user, resolves the recurring Notification Schedule in that
/// user's local timezone and runs every registered <see cref="INotificationTrigger"/>,
/// which persist produced notifications for dedup and deliver through
/// <see cref="NotificationDeliveryService"/>.
/// </summary>
public sealed partial class NotificationDispatcher(
    IServiceScopeFactory scopeFactory,
    IConfiguration configuration,
    ILogger<NotificationDispatcher> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(60);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!configuration.GetValue(PushOptions.EnableDispatcherKey, true))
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
        var delivery = scope.ServiceProvider.GetRequiredService<NotificationDeliveryService>();
        var triggers = scope.ServiceProvider.GetRequiredService<IEnumerable<INotificationTrigger>>().ToList();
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
                await ProcessUserAsync(db, delivery, pushSubscriptions, triggers, preferences, now, ct);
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
        NotificationDeliveryService delivery,
        PushSubscriptionService pushSubscriptions,
        IReadOnlyList<INotificationTrigger> triggers,
        UserPreferences preferences,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var userId = preferences.UserId;
        var targets = await pushSubscriptions.ListTargetsAsync(userId, ct);
        if (targets.Count == 0)
        {
            return;
        }

        var timeZone = await EmailUserTimeZone.ResolveForUserAsync(db, userId, ct);
        var tick = NotificationScheduleCalculator.ResolveActiveTick(
            now,
            timeZone,
            preferences.NotifyIntervalHours,
            preferences.NotifyWindowStart,
            preferences.NotifyWindowEnd);

        var context = new NotificationTriggerContext
        {
            Db = db,
            UserId = userId,
            Preferences = preferences,
            Now = now,
            TimeZone = timeZone,
            ScheduleTick = tick,
            Targets = targets,
            Delivery = delivery,
        };

        foreach (var trigger in triggers)
        {
            await trigger.EvaluateAsync(context, ct);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Notification dispatcher stopped with an error.")]
    private static partial void LogWorkerFailed(ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Notification dispatch failed for user {UserId}.")]
    private static partial void LogUserDispatchFailed(ILogger logger, Guid userId, Exception exception);
}
