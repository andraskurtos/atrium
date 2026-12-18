namespace Atrium.Api.Notifications;

/// <summary>
/// Constants for the event-driven email-digest notification. Unlike recurring triggers,
/// this fires from the scheduled digest-generation path and dedups by digest id so a
/// date-keyed digest notifies at most once even if regenerated.
/// </summary>
public static class EmailDigestNotification
{
    public const string TriggerType = "email_digest";
    public const string TargetUrl = "/#email";
    public const string PayloadTag = "atrium-email-digest";

    public static string DedupKey(Guid digestId) => $"{TriggerType}:{digestId}";
}
