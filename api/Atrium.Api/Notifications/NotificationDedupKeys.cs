namespace Atrium.Api.Notifications;

/// <summary>
/// Central factory for notification dedup keys. Recurring triggers key by
/// trigger + item + schedule slot; event-driven triggers key by trigger + id
/// (or occurrence start for calendar events).
/// </summary>
public static class NotificationDedupKeys
{
    public const string QueueItemKey = "queue";

    public static string ForTick(string triggerType, string itemKey, string? slotKey)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(triggerType);
        ArgumentException.ThrowIfNullOrWhiteSpace(itemKey);
        ArgumentException.ThrowIfNullOrWhiteSpace(slotKey);
        return $"{triggerType}:{itemKey}:{slotKey}";
    }

    public static string ForItem(string triggerType, Guid itemId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(triggerType);
        return $"{triggerType}:{itemId}";
    }

    public static string ForOccurrence(string triggerType, Guid itemId, DateTimeOffset occurrenceStartUtc)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(triggerType);
        return $"{triggerType}:{itemId}:{occurrenceStartUtc:O}";
    }
}
