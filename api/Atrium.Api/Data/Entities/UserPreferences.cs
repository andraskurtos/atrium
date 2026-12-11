namespace Atrium.Api.Data.Entities;

public sealed class UserPreferences
{
    public Guid UserId { get; set; }
    public string Theme { get; set; } = "system";
    public string WeekStartsOn { get; set; } = "monday";
    public string TimeFormat { get; set; } = "24h";
    public bool RequireAgentApproval { get; set; } = true;
    public bool MorningBrief { get; set; } = true;
    public bool EventReminders { get; set; } = true;
    public string? AiInferenceUrl { get; set; }
    public string? AiModel { get; set; }
    public string? AiApiKeyEncrypted { get; set; }
    public Guid? DefaultAiModelId { get; set; }
    public Guid? DefaultVisionModelId { get; set; }
    public Guid? DefaultFastModelId { get; set; }
    public bool AutoExtractNotesToGraph { get; set; }
    public string? WebSearchProvider { get; set; }
    public string? WebSearchUrl { get; set; }
    public string? WebSearchApiKeyEncrypted { get; set; }
    public bool ShareAiConfigWithHousehold { get; set; }
    public bool? UseOwnerAiConfig { get; set; }

    public User User { get; set; } = null!;
    public AiModel? DefaultAiModel { get; set; }
    public AiModel? DefaultVisionModel { get; set; }
    public AiModel? DefaultFastModel { get; set; }
}
