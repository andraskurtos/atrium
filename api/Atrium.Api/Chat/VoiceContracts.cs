namespace Atrium.Api.Chat;

public static class VoiceConstants
{
    public const string TtsBrowser = "browser";
    public const string TtsElevenLabs = "elevenlabs";
    public const string TtsOpenAiCompatible = "openai_compatible";

    public const string SttBrowser = "browser";
    public const string SttOpenAiCompatible = "openai_compatible";

    public const int MaxSpeakChars = 5_000;
    public const long MaxTranscribeBytes = 25 * 1024 * 1024;
    public const string HttpClientName = "AtriumVoice";

    public const decimal MinTtsRate = 0.50m;
    public const decimal MaxTtsRate = 2.00m;
    public const decimal DefaultTtsRate = 1.00m;
}

public sealed record VoiceConfigDto(
    string TtsProvider,
    string? TtsBaseUrl,
    bool HasTtsApiKey,
    string? TtsModel,
    string? TtsVoice,
    decimal TtsRate,
    string SttProvider,
    string? SttBaseUrl,
    bool HasSttApiKey,
    string? SttModel,
    string? SttLanguage,
    bool UsingOwnerConfig);

public sealed record UpdateVoiceConfigRequest(
    string? TtsProvider,
    string? TtsBaseUrl,
    string? TtsApiKey,
    bool ClearTtsApiKey,
    string? TtsModel,
    string? TtsVoice,
    decimal? TtsRate,
    string? SttProvider,
    string? SttBaseUrl,
    string? SttApiKey,
    bool ClearSttApiKey,
    string? SttModel,
    string? SttLanguage);

public sealed record SpeakRequest(
    string Text,
    string? VoiceOverride = null,
    decimal? RateOverride = null);

public sealed record ElevenLabsVoiceDto(
    string VoiceId,
    string Name,
    string? Category,
    string? PreviewUrl);

public sealed record TranscribeAudioResponse(string Text);
