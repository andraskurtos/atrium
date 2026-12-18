namespace Atrium.Api.Notifications;

/// <summary>
/// Shared validation bounds for notification schedule preferences and calendar
/// alert lead times. Mirrored by the frontend helpers
/// (<c>notificationPreferences.ts</c>, <c>calendarAlertHelpers.ts</c>).
/// </summary>
public static class NotificationLimits
{
    public const int MinIntervalHours = 1;
    public const int MaxIntervalHours = 168;
    public const int MinHorizonDays = 1;
    public const int MaxHorizonDays = 365;
    public const int MinAlertLeadTimeMinutes = 1;
    public const int MaxAlertLeadTimeMinutes = 10080;
}
