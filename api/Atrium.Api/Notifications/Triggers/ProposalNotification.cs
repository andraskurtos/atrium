namespace Atrium.Api.Notifications.Triggers;

/// <summary>
/// Constants for the event-driven proposal-created notification hook. Proposals are
/// notified straight from the proposal-creation path (not via
/// <see cref="INotificationTrigger"/>).
/// </summary>
public static class ProposalNotification
{
    public const string TriggerTypeValue = "proposal";
    public const string TargetUrl = "/";
    public const string PayloadTag = "atrium-proposal";
}
