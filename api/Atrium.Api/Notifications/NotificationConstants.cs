namespace Atrium.Api.Notifications;

/// <summary>Stable trigger identifiers stored on <see cref="Data.Entities.Notification"/>.</summary>
public static class NotificationTriggerTypes
{
    public const string StudyNext = "study_next";
}

/// <summary>Delivery states stored on <see cref="Data.Entities.Notification"/>.</summary>
public static class NotificationDeliveryStates
{
    public const string Pending = "pending";
    public const string Sent = "sent";
    public const string Failed = "failed";
}
