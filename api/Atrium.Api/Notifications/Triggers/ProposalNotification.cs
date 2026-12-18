namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Constants for the event-driven proposal-created notification hook. Proposals are
/// notified straight from the proposal-creation path (not via
/// <see cref="INotificationTrigger"/>).
/// </summary>
public static class ProposalNotification
{
    public const string TriggerTypeValue = NotificationTriggerTypes.Proposal;
    public const string TargetUrl = "/";

    public static string DedupKey(Guid proposalId) =>
        NotificationDedupKeys.ForItem(TriggerTypeValue, proposalId);
}
