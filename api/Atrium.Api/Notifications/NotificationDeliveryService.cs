using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications;

/// <summary>One notification to persist and deliver to the user's device targets.</summary>
public sealed record NotificationDeliveryRequest(
    Guid UserId,
    string TriggerType,
    string DedupKey,
    PushPayload Payload,
    IReadOnlyList<PushDeviceTarget> Targets,
    DateTimeOffset Now);

/// <summary>
/// Shared delivery primitive for every notification trigger: dedup check, persist the
/// <see cref="Notification"/> record, send to each of the user's push subscriptions, and
/// drop dead (404/410) subscriptions.
/// </summary>
public sealed class NotificationDeliveryService(
    AppDbContext db,
    IPushSender pushSender,
    PushSubscriptionService pushSubscriptions)
{
    /// <summary>True when a notification with this dedup key was already produced for the user.</summary>
    public async Task<bool> HasProducedAsync(Guid userId, string dedupKey, CancellationToken ct) =>
        await db.Notifications
            .AsNoTracking()
            .AnyAsync(n => n.UserId == userId && n.DedupKey == dedupKey, ct);

    /// <summary>
    /// Persists and delivers one notification. Title, body, and target URL all derive
    /// from the supplied <see cref="PushPayload"/> so the device and persisted records
    /// never diverge. The record is saved before sending so the dedup key holds even if
    /// delivery fails; dead subscriptions are removed.
    /// Returns true when at least one device accepted the push.
    /// </summary>
    public async Task<bool> DeliverAsync(NotificationDeliveryRequest request, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        var notification = new Notification
        {
            Id = Guid.NewGuid(),
            UserId = request.UserId,
            TriggerType = request.TriggerType,
            DedupKey = request.DedupKey,
            Title = request.Payload.Title,
            Body = request.Payload.Body,
            TargetUrl = request.Payload.Url,
            DeliveryState = NotificationDeliveryStates.Pending,
            CreatedAt = request.Now,
        };
        db.Notifications.Add(notification);
        await db.SaveChangesAsync(ct);

        var sentAny = false;
        var deadSubscriptionIds = new List<Guid>();
        foreach (var device in request.Targets)
        {
            var result = await pushSender.SendAsync(device.Target, request.Payload, ct);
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
            await pushSubscriptions.RemoveByIdsAsync(request.UserId, deadSubscriptionIds, ct);
        }

        notification.DeliveryState = sentAny
            ? NotificationDeliveryStates.Sent
            : NotificationDeliveryStates.Failed;
        notification.DeliveredAt = sentAny ? request.Now : null;
        await db.SaveChangesAsync(ct);

        return sentAny;
    }
}
