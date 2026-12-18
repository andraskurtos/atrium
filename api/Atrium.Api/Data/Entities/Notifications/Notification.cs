using Atrium.Api.Notifications;

namespace Atrium.Api.Data.Entities;

/// <summary>
/// Server-side record of a produced push notification. Persistence exists to
/// make deduplication and cadence correct (one notification per trigger, item,
/// and schedule tick); it is not yet exposed as an in-app feed.
/// </summary>
public sealed class Notification
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string TriggerType { get; set; } = string.Empty;
    public string DedupKey { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string? TargetUrl { get; set; }
    public string DeliveryState { get; set; } = NotificationDeliveryStates.Pending;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? DeliveredAt { get; set; }

    public User User { get; set; } = null!;
}
