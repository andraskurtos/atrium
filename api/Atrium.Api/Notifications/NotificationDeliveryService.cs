using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications;

/// <summary>
/// Shared delivery primitive for every notification trigger: dedup check, persist the
/// <see cref="Notification"/> record, send to each of the user's push subscriptions, and
/// drop dead (404/410) subscriptions.
/// </summary>
public sealed class NotificationDeliveryService(AppDbContext db, IPushSender pushSender)
{
    /// <summary>True when a notification with this dedup key was already produced for the user.</summary>
    public async Task<bool> HasProducedAsync(Guid userId, string dedupKey, CancellationToken ct) =>
        await db.Notifications
            .AsNoTracking()
            .AnyAsync(n => n.UserId == userId && n.DedupKey == dedupKey, ct);

    /// <summary>
    /// Persists and delivers one notification. The record is saved before sending so the
    /// dedup key holds even if delivery fails; dead subscriptions are removed.
    /// Returns true when at least one device accepted the push.
    /// </summary>
    public async Task<bool> DeliverAsync(
        Guid userId,
        string triggerType,
        string dedupKey,
        string title,
        string body,
        string? targetUrl,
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

        return sentAny;
    }
}
