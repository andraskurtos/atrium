using Atrium.Api.Data;
using Atrium.Api.Data.Entities;

namespace Atrium.Api.Notifications;

/// <summary>
/// Per-user evaluation context handed to <see cref="INotificationTrigger"/>s on each
/// dispatcher tick. Recurring triggers evaluate on a resolved <see cref="ScheduleTick"/>;
/// event-driven triggers ignore it and fire when their own condition is met.
/// </summary>
public sealed class NotificationTriggerContext
{
    public required AppDbContext Db { get; init; }
    public required Guid UserId { get; init; }
    public required UserPreferences Preferences { get; init; }
    public required DateTimeOffset Now { get; init; }
    public required TimeZoneInfo TimeZone { get; init; }
    public required NotificationScheduleTick? ScheduleTick { get; init; }
    public required IReadOnlyList<PushDeviceTarget> Targets { get; init; }
    public required NotificationDeliveryService Delivery { get; init; }
}

/// <summary>
/// One push-notification trigger. Implementations live in <c>Notifications/Triggers/</c>
/// and are resolved from DI by <see cref="NotificationDispatcher"/> on every tick.
/// Each trigger owns its own <see cref="TriggerType"/> identifier and dedup keying.
/// </summary>
public interface INotificationTrigger
{
    string TriggerType { get; }

    Task EvaluateAsync(NotificationTriggerContext context, CancellationToken ct);
}
