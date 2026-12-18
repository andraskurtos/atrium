namespace Atrium.Api.Email;

public static class EmailConstants
{
    public const string FrequencyDaily = "daily";
    public const string FrequencyEveryNHours = "every_n_hours";

    public static readonly IReadOnlyList<string> Frequencies =
        [FrequencyDaily, FrequencyEveryNHours];

    public static readonly IReadOnlyList<string> Categories =
        ["newsletter", "social", "ad", "personal", "other"];

    public static readonly IReadOnlyList<string> DefaultExcludedCategories =
        ["newsletter", "social", "ad"];

    public const string DefaultExcludedCategoriesJson = "[\"newsletter\",\"social\",\"ad\"]";

    public const int MinIntervalHours = 1;
    public const int MaxIntervalHours = 24;
    public const int DefaultIntervalHours = 6;

    public const int MinImportanceWindowDays = 1;
    public const int MaxImportanceWindowDays = 7;
    public const int DefaultImportanceWindowDays = 1;

    public const int DefaultScheduleHour = 7;
    public const int DefaultScheduleMinute = 0;

    public const string TriggerManual = "manual";
    public const string TriggerScheduled = "scheduled";

    public const int MaxCandidateMessages = 60;
    public const int MaxPromptBodyChars = 1500;
    public const int MaxDigestItems = 25;
    public const int MaxHistoryLimit = 90;
    public const int DefaultHistoryLimit = 30;
    public const int MaxMessagesPerMailbox = 50;
    public const int MaxFetchedBodyChars = 2000;
}
