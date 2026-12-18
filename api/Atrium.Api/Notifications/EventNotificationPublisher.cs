using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications;

/// <summary>
/// Shared preamble for event-driven notification hooks (email digest, proposals):
/// verifies push configuration and category preferences, resolves device targets,
/// dedups by key, and delivers the payload through <see cref="NotificationDeliveryService"/>.
/// </summary>
public sealed class EventNotificationPublisher(
    AppDbContext db,
    IPushSender pushSender,
    PushSubscriptionService pushSubscriptions,
    NotificationDeliveryService delivery)
{
    public async Task<bool> PublishAsync(
        Guid userId,
        string triggerType,
        string dedupKey,
        PushPayload payload,
        Func<UserPreferences, bool> categoryEnabled,
        DateTimeOffset now,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(payload);
        ArgumentNullException.ThrowIfNull(categoryEnabled);

        if (!pushSender.IsConfigured)
        {
            return false;
        }

        var preferences = await db.UserPreferences
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == userId, ct);
        if (preferences is null
            || !preferences.EnablePushNotifications
            || !categoryEnabled(preferences))
        {
            return false;
        }

        var targets = await pushSubscriptions.ListTargetsAsync(userId, ct);
        if (targets.Count == 0)
        {
            return false;
        }

        if (await delivery.HasProducedAsync(userId, dedupKey, ct))
        {
            return false;
        }

        return await delivery.DeliverAsync(
            new NotificationDeliveryRequest(userId, triggerType, dedupKey, payload, targets, now),
            ct);
    }
}
