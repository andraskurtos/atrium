namespace Atrium.Api.Notifications;

/// <summary>Stable trigger identifiers stored on <see cref="Data.Entities.Notification"/>.</summary>
public static class NotificationTriggerTypes
{
    public const string StudyNext = "study_next";
    public const string Deadline = "deadline";
    public const string ExamRisk = "exam_risk";
    public const string CalendarEvent = "calendar_event";
    public const string EmailDigest = "email_digest";
    public const string Proposal = "proposal";

    /// <summary>Every known trigger identifier.</summary>
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        StudyNext,
        Deadline,
        ExamRisk,
        CalendarEvent,
        EmailDigest,
        Proposal,
    };
}

/// <summary>Delivery states stored on <see cref="Data.Entities.Notification"/>.</summary>
public static class NotificationDeliveryStates
{
    public const string Pending = "pending";
    public const string Sent = "sent";
    public const string Failed = "failed";
}
