using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Chat;

public sealed class VoiceService(
    AppDbContext db,
    AiConfigService aiConfigService,
    SecretProtector secretProtector,
    IHttpClientFactory httpClientFactory)
{
    private static readonly Uri ElevenLabsVoicesUri = new("https://api.elevenlabs.io/v1/voices");
    private const long MaxSpeakAudioBytes = VoiceConstants.MaxTranscribeBytes;

    public sealed record VoiceOperationResult<T>(
        bool Success,
        int StatusCode,
        string? Error,
        T? Data);

    public sealed record SpeechAudioPayload(
        byte[] Bytes,
        string ContentType);

    public async Task<VoiceConfigDto> GetConfigAsync(Guid userId, CancellationToken ct)
    {
        var resolution = await aiConfigService.GetEffectiveVoiceOwnerAsync(userId, ct);
        return BuildConfigDto(resolution);
    }

    public async Task<VoiceOperationResult<VoiceConfigDto>> UpdateConfigAsync(
        Guid userId,
        UpdateVoiceConfigRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        var resolution = await aiConfigService.GetEffectiveVoiceOwnerAsync(userId, ct);

        if (request.TtsProvider is not null)
        {
            var normalizedTts = request.TtsProvider.Trim().ToLowerInvariant();
            if (normalizedTts is not (VoiceConstants.TtsBrowser or VoiceConstants.TtsElevenLabs or VoiceConstants.TtsOpenAiCompatible))
            {
                return Fail<VoiceConfigDto>(
                    StatusCodes.Status400BadRequest,
                    "TTS provider must be 'browser', 'elevenlabs', or 'openai_compatible'.");
            }
        }

        if (request.SttProvider is not null)
        {
            var normalizedStt = request.SttProvider.Trim().ToLowerInvariant();
            if (normalizedStt is not (VoiceConstants.SttBrowser or VoiceConstants.SttOpenAiCompatible))
            {
                return Fail<VoiceConfigDto>(
                    StatusCodes.Status400BadRequest,
                    "STT provider must be 'browser' or 'openai_compatible'.");
            }
        }

        string? validatedTtsBaseUrl = null;
        if (!resolution.UsingOwnerConfig && !string.IsNullOrWhiteSpace(request.TtsBaseUrl))
        {
            if (!AiConfigService.IsValidHttpUrl(request.TtsBaseUrl, out var normalized))
            {
                return Fail<VoiceConfigDto>(
                    StatusCodes.Status400BadRequest,
                    "TTS base URL must be a valid http(s) URL (max 500 characters).");
            }

            validatedTtsBaseUrl = normalized;
        }

        string? validatedSttBaseUrl = null;
        if (!resolution.UsingOwnerConfig && !string.IsNullOrWhiteSpace(request.SttBaseUrl))
        {
            if (!AiConfigService.IsValidHttpUrl(request.SttBaseUrl, out var normalized))
            {
                return Fail<VoiceConfigDto>(
                    StatusCodes.Status400BadRequest,
                    "STT base URL must be a valid http(s) URL (max 500 characters).");
            }

            validatedSttBaseUrl = normalized;
        }

        var prefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId, ct);
        if (prefs is null)
        {
            prefs = new UserPreferences { UserId = userId };
            db.UserPreferences.Add(prefs);
        }

        if (request.TtsRate.HasValue)
        {
            prefs.TtsRate = ClampRate(request.TtsRate.Value);
        }

        if (request.SttLanguage is not null)
        {
            prefs.SttLanguage = TrimToNull(request.SttLanguage, 24);
        }

        if (resolution.UsingOwnerConfig)
        {
            var effectiveTtsProvider = NormalizeTtsProvider(resolution.OwnerPreferences?.TtsProvider);
            if (effectiveTtsProvider == VoiceConstants.TtsBrowser && request.TtsVoice is not null)
            {
                prefs.TtsVoice = TrimToNull(request.TtsVoice, 160);
            }
        }
        else
        {
            if (request.TtsProvider is not null)
            {
                prefs.TtsProvider = request.TtsProvider.Trim().ToLowerInvariant();
            }

            if (request.TtsBaseUrl is not null)
            {
                prefs.TtsBaseUrl = validatedTtsBaseUrl;
            }

            if (request.ClearTtsApiKey)
            {
                prefs.TtsApiKeyEncrypted = null;
            }
            else if (!string.IsNullOrWhiteSpace(request.TtsApiKey))
            {
                prefs.TtsApiKeyEncrypted = secretProtector.Protect(request.TtsApiKey.Trim());
            }

            if (request.TtsModel is not null)
            {
                prefs.TtsModel = TrimToNull(request.TtsModel, 120);
            }

            if (request.TtsVoice is not null)
            {
                prefs.TtsVoice = TrimToNull(request.TtsVoice, 160);
            }

            if (request.SttProvider is not null)
            {
                prefs.SttProvider = request.SttProvider.Trim().ToLowerInvariant();
            }

            if (request.SttBaseUrl is not null)
            {
                prefs.SttBaseUrl = validatedSttBaseUrl;
            }

            if (request.ClearSttApiKey)
            {
                prefs.SttApiKeyEncrypted = null;
            }
            else if (!string.IsNullOrWhiteSpace(request.SttApiKey))
            {
                prefs.SttApiKeyEncrypted = secretProtector.Protect(request.SttApiKey.Trim());
            }

            if (request.SttModel is not null)
            {
                prefs.SttModel = TrimToNull(request.SttModel, 120);
            }
        }

        await db.SaveChangesAsync(ct);

        var updatedResolution = await aiConfigService.GetEffectiveVoiceOwnerAsync(userId, ct);
        return Ok(BuildConfigDto(updatedResolution));
    }

    public async Task<VoiceOperationResult<IReadOnlyList<ElevenLabsVoiceDto>>> ListElevenLabsVoicesAsync(
        Guid userId,
        CancellationToken ct)
    {
        var resolution = await aiConfigService.GetEffectiveVoiceOwnerAsync(userId, ct);
        var effectivePrefs = resolution.UsingOwnerConfig ? resolution.OwnerPreferences : resolution.CallerPreferences;

        if (!TryUnprotectOptional(
            effectivePrefs?.TtsApiKeyEncrypted,
            resolution.UsingOwnerConfig,
            "TTS",
            out var apiKey,
            out var decryptError))
        {
            return Fail<IReadOnlyList<ElevenLabsVoiceDto>>(StatusCodes.Status400BadRequest, decryptError!);
        }

        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return Fail<IReadOnlyList<ElevenLabsVoiceDto>>(
                StatusCodes.Status400BadRequest,
                "An ElevenLabs API key must be configured before fetching voices.");
        }

        try
        {
            var client = httpClientFactory.CreateClient(VoiceConstants.HttpClientName);
            using var req = new HttpRequestMessage(HttpMethod.Get, ElevenLabsVoicesUri);
            req.Headers.Add("xi-api-key", apiKey);
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

            using var resp = await client.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode)
            {
                return Fail<IReadOnlyList<ElevenLabsVoiceDto>>(
                    StatusCodes.Status502BadGateway,
                    $"ElevenLabs returned HTTP {(int)resp.StatusCode} while listing voices.");
            }

            var json = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(json);
            var voices = new List<ElevenLabsVoiceDto>();
            if (doc.RootElement.TryGetProperty("voices", out var voicesEl) && voicesEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in voicesEl.EnumerateArray())
                {
                    var voiceId = item.TryGetProperty("voice_id", out var idEl) && idEl.ValueKind == JsonValueKind.String
                        ? idEl.GetString()?.Trim()
                        : null;
                    var name = item.TryGetProperty("name", out var nameEl) && nameEl.ValueKind == JsonValueKind.String
                        ? nameEl.GetString()?.Trim()
                        : null;
                    if (string.IsNullOrWhiteSpace(voiceId) || string.IsNullOrWhiteSpace(name))
                    {
                        continue;
                    }

                    var category = item.TryGetProperty("category", out var catEl) && catEl.ValueKind == JsonValueKind.String
                        ? catEl.GetString()?.Trim()
                        : null;
                    var previewUrl = item.TryGetProperty("preview_url", out var prevEl) && prevEl.ValueKind == JsonValueKind.String
                        ? prevEl.GetString()?.Trim()
                        : null;

                    voices.Add(new ElevenLabsVoiceDto(voiceId, name, category, previewUrl));
                }
            }

            var sorted = voices
                .OrderBy(v => v.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();
            return Ok<IReadOnlyList<ElevenLabsVoiceDto>>(sorted);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException && !ct.IsCancellationRequested)
        {
            return Fail<IReadOnlyList<ElevenLabsVoiceDto>>(
                StatusCodes.Status502BadGateway,
                "Could not fetch voices from ElevenLabs.");
        }
    }

    public async Task<VoiceOperationResult<SpeechAudioPayload>> SpeakAsync(
        Guid userId,
        SpeakRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        var text = request.Text?.Trim() ?? string.Empty;
        if (text.Length == 0)
        {
            return Fail<SpeechAudioPayload>(StatusCodes.Status400BadRequest, "Text to speak is required.");
        }

        if (text.Length > VoiceConstants.MaxSpeakChars)
        {
            return Fail<SpeechAudioPayload>(
                StatusCodes.Status400BadRequest,
                $"Text exceeds maximum length of {VoiceConstants.MaxSpeakChars} characters.");
        }

        var resolution = await aiConfigService.GetEffectiveVoiceOwnerAsync(userId, ct);
        var effectivePrefs = resolution.UsingOwnerConfig ? resolution.OwnerPreferences : resolution.CallerPreferences;
        var provider = NormalizeTtsProvider(effectivePrefs?.TtsProvider);

        if (provider == VoiceConstants.TtsBrowser)
        {
            return Fail<SpeechAudioPayload>(
                StatusCodes.Status400BadRequest,
                "Browser TTS runs locally on the client.");
        }

        var rate = ClampRate(request.RateOverride ?? resolution.CallerPreferences?.TtsRate ?? VoiceConstants.DefaultTtsRate);
        var client = httpClientFactory.CreateClient(VoiceConstants.HttpClientName);

        try
        {
            using var req = BuildSpeakRequest(
                provider,
                effectivePrefs,
                resolution.UsingOwnerConfig,
                text,
                request.VoiceOverride,
                rate,
                out var validationError);
            if (req is null)
            {
                return Fail<SpeechAudioPayload>(
                    StatusCodes.Status400BadRequest,
                    validationError ?? "Voice TTS provider is not configured.");
            }

            using var resp = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!resp.IsSuccessStatusCode)
            {
                return Fail<SpeechAudioPayload>(
                    StatusCodes.Status502BadGateway,
                    $"Voice TTS provider returned HTTP {(int)resp.StatusCode}.");
            }

            var upstreamType = resp.Content.Headers.ContentType?.MediaType;
            if (!string.IsNullOrWhiteSpace(upstreamType)
                && !upstreamType.StartsWith("audio/", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(upstreamType, "application/octet-stream", StringComparison.OrdinalIgnoreCase))
            {
                return Fail<SpeechAudioPayload>(
                    StatusCodes.Status502BadGateway,
                    "Voice TTS provider returned a non-audio response.");
            }

            if (resp.Content.Headers.ContentLength > MaxSpeakAudioBytes)
            {
                return Fail<SpeechAudioPayload>(
                    StatusCodes.Status502BadGateway,
                    "Voice TTS provider returned an oversized audio response.");
            }

            var bytes = await ReadBoundedBytesAsync(resp.Content, MaxSpeakAudioBytes, ct);
            if (bytes is null)
            {
                return Fail<SpeechAudioPayload>(
                    StatusCodes.Status502BadGateway,
                    "Voice TTS provider returned an oversized audio response.");
            }

            if (bytes.Length == 0)
            {
                return Fail<SpeechAudioPayload>(
                    StatusCodes.Status502BadGateway,
                    "Voice TTS provider returned an empty audio response.");
            }

            var contentType = !string.IsNullOrWhiteSpace(upstreamType)
                && upstreamType.StartsWith("audio/", StringComparison.OrdinalIgnoreCase)
                ? upstreamType
                : "audio/mpeg";

            return Ok(new SpeechAudioPayload(bytes, contentType));
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            return Fail<SpeechAudioPayload>(
                StatusCodes.Status502BadGateway,
                "Could not reach the configured voice TTS provider.");
        }
    }

    public async Task<VoiceOperationResult<TranscribeAudioResponse>> TranscribeAsync(
        Guid userId,
        byte[] audioBytes,
        string fileName,
        string contentType,
        string? languageOverride,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(audioBytes);

        if (audioBytes.Length == 0)
        {
            return Fail<TranscribeAudioResponse>(StatusCodes.Status400BadRequest, "Audio file is empty.");
        }

        if (audioBytes.Length > VoiceConstants.MaxTranscribeBytes)
        {
            return Fail<TranscribeAudioResponse>(
                StatusCodes.Status413PayloadTooLarge,
                $"Audio file exceeds maximum size of {VoiceConstants.MaxTranscribeBytes / (1024 * 1024)} MB.");
        }

        var resolution = await aiConfigService.GetEffectiveVoiceOwnerAsync(userId, ct);
        var effectivePrefs = resolution.UsingOwnerConfig ? resolution.OwnerPreferences : resolution.CallerPreferences;
        var provider = NormalizeSttProvider(effectivePrefs?.SttProvider);

        if (provider == VoiceConstants.SttBrowser)
        {
            return Fail<TranscribeAudioResponse>(
                StatusCodes.Status400BadRequest,
                "Browser dictation runs locally on the client.");
        }

        if (!AiConfigService.IsValidHttpUrl(effectivePrefs?.SttBaseUrl, out var normalizedBaseUrl))
        {
            return Fail<TranscribeAudioResponse>(
                StatusCodes.Status400BadRequest,
                "An OpenAI-compatible STT base URL must be configured.");
        }

        if (!TryUnprotectOptional(
            effectivePrefs?.SttApiKeyEncrypted,
            resolution.UsingOwnerConfig,
            "STT",
            out var apiKey,
            out var decryptError))
        {
            return Fail<TranscribeAudioResponse>(StatusCodes.Status400BadRequest, decryptError!);
        }

        var endpointUrl = ResolveEndpointUrl(normalizedBaseUrl, "/audio/transcriptions");
        var model = !string.IsNullOrWhiteSpace(effectivePrefs?.SttModel)
            ? effectivePrefs.SttModel.Trim()
            : "whisper-1";
        var language = TrimToNull(languageOverride, 24)
            ?? TrimToNull(resolution.CallerPreferences?.SttLanguage, 24);

        try
        {
            var client = httpClientFactory.CreateClient(VoiceConstants.HttpClientName);
            using var form = new MultipartFormDataContent();
            using var fileContent = new ByteArrayContent(audioBytes);
            if (MediaTypeHeaderValue.TryParse(contentType, out var parsedMediaType))
            {
                fileContent.Headers.ContentType = parsedMediaType;
            }

            form.Add(fileContent, "file", string.IsNullOrWhiteSpace(fileName) ? "recording.webm" : fileName);
            form.Add(new StringContent(model), "model");
            if (!string.IsNullOrWhiteSpace(language))
            {
                form.Add(new StringContent(language), "language");
            }

            using var req = new HttpRequestMessage(HttpMethod.Post, endpointUrl)
            {
                Content = form,
            };
            if (!string.IsNullOrWhiteSpace(apiKey))
            {
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            }

            using var resp = await client.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode)
            {
                return Fail<TranscribeAudioResponse>(
                    StatusCodes.Status502BadGateway,
                    $"Voice STT provider returned HTTP {(int)resp.StatusCode}.");
            }

            var responseBody = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(responseBody);
            var text = doc.RootElement.TryGetProperty("text", out var textEl) && textEl.ValueKind == JsonValueKind.String
                ? textEl.GetString()?.Trim() ?? string.Empty
                : string.Empty;

            return Ok(new TranscribeAudioResponse(text));
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException && !ct.IsCancellationRequested)
        {
            return Fail<TranscribeAudioResponse>(
                StatusCodes.Status502BadGateway,
                "Could not transcribe audio with the configured STT provider.");
        }
    }

    private HttpRequestMessage? BuildSpeakRequest(
        string provider,
        UserPreferences? effectivePrefs,
        bool usingOwnerConfig,
        string text,
        string? voiceOverride,
        decimal rate,
        out string? error)
    {
        error = null;

        if (provider == VoiceConstants.TtsElevenLabs)
        {
            if (!TryUnprotectOptional(
                effectivePrefs?.TtsApiKeyEncrypted,
                usingOwnerConfig,
                "TTS",
                out var apiKey,
                out error))
            {
                return null;
            }

            if (string.IsNullOrWhiteSpace(apiKey))
            {
                error = "An ElevenLabs API key must be configured.";
                return null;
            }

            var voiceId = TrimToNull(voiceOverride, 160) ?? TrimToNull(effectivePrefs?.TtsVoice, 160);
            if (string.IsNullOrWhiteSpace(voiceId))
            {
                error = "An ElevenLabs voice must be selected in Account → AI & Voice settings.";
                return null;
            }

            var modelId = TrimToNull(effectivePrefs?.TtsModel, 120) ?? "eleven_turbo_v2_5";
            var uri = new Uri($"https://api.elevenlabs.io/v1/text-to-speech/{Uri.EscapeDataString(voiceId)}/stream");
            var req = new HttpRequestMessage(HttpMethod.Post, uri);
            req.Headers.Add("xi-api-key", apiKey);
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("audio/mpeg"));

            var payload = JsonSerializer.Serialize(new
            {
                text,
                model_id = modelId,
            });
            req.Content = new StringContent(payload, Encoding.UTF8, "application/json");
            return req;
        }

        if (provider == VoiceConstants.TtsOpenAiCompatible)
        {
            if (!AiConfigService.IsValidHttpUrl(effectivePrefs?.TtsBaseUrl, out var normalizedBaseUrl))
            {
                error = "An OpenAI-compatible TTS base URL must be configured.";
                return null;
            }

            if (!TryUnprotectOptional(
                effectivePrefs?.TtsApiKeyEncrypted,
                usingOwnerConfig,
                "TTS",
                out var apiKey,
                out error))
            {
                return null;
            }

            var endpointUrl = ResolveEndpointUrl(normalizedBaseUrl, "/audio/speech");
            var model = TrimToNull(effectivePrefs?.TtsModel, 120) ?? "tts-1";
            var voice = TrimToNull(voiceOverride, 160) ?? TrimToNull(effectivePrefs?.TtsVoice, 160) ?? "alloy";

            var req = new HttpRequestMessage(HttpMethod.Post, endpointUrl);
            if (!string.IsNullOrWhiteSpace(apiKey))
            {
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            }

            var payload = JsonSerializer.Serialize(new
            {
                model,
                input = text,
                voice,
                speed = rate,
                response_format = "mp3",
            });
            req.Content = new StringContent(payload, Encoding.UTF8, "application/json");
            return req;
        }

        error = "Unsupported TTS provider.";
        return null;
    }

    private static async Task<byte[]?> ReadBoundedBytesAsync(
        HttpContent content,
        long maxBytes,
        CancellationToken ct)
    {
        await using var stream = await content.ReadAsStreamAsync(ct);
        await using var ms = new MemoryStream();
        var buffer = new byte[81_920];
        long total = 0;
        int read;
        while ((read = await stream.ReadAsync(buffer, ct)) > 0)
        {
            total += read;
            if (total > maxBytes)
            {
                return null;
            }

            await ms.WriteAsync(buffer.AsMemory(0, read), ct);
        }

        return ms.ToArray();
    }

    private bool TryUnprotectOptional(
        string? encrypted,
        bool usingOwnerConfig,
        string kindLabel,
        out string? decrypted,
        out string? error)
    {
        decrypted = null;
        error = null;
        if (string.IsNullOrWhiteSpace(encrypted))
        {
            return true;
        }

        decrypted = secretProtector.Unprotect(encrypted);
        if (decrypted is null)
        {
            error = usingOwnerConfig
                ? $"The household owner's stored {kindLabel} API key could not be decrypted. Ask the owner to re-enter it in Account → Voice settings."
                : $"Stored {kindLabel} API key could not be decrypted. Please re-enter it in Account → Voice settings.";
            return false;
        }

        return true;
    }

    private static VoiceConfigDto BuildConfigDto(AiConfigService.VoiceSharingResolution resolution)
    {
        var caller = resolution.CallerPreferences;
        var effective = resolution.UsingOwnerConfig ? resolution.OwnerPreferences : caller;

        var ttsProvider = NormalizeTtsProvider(effective?.TtsProvider);
        var sttProvider = NormalizeSttProvider(effective?.SttProvider);
        var ttsRate = ClampRate(caller?.TtsRate ?? VoiceConstants.DefaultTtsRate);

        if (resolution.UsingOwnerConfig)
        {
            var ttsVoice = ttsProvider == VoiceConstants.TtsBrowser
                ? caller?.TtsVoice
                : effective?.TtsVoice;

            return new VoiceConfigDto(
                TtsProvider: ttsProvider,
                TtsBaseUrl: null,
                HasTtsApiKey: !string.IsNullOrWhiteSpace(effective?.TtsApiKeyEncrypted),
                TtsModel: effective?.TtsModel,
                TtsVoice: ttsVoice,
                TtsRate: ttsRate,
                SttProvider: sttProvider,
                SttBaseUrl: null,
                HasSttApiKey: !string.IsNullOrWhiteSpace(effective?.SttApiKeyEncrypted),
                SttModel: effective?.SttModel,
                SttLanguage: caller?.SttLanguage,
                UsingOwnerConfig: true);
        }

        return new VoiceConfigDto(
            TtsProvider: ttsProvider,
            TtsBaseUrl: caller?.TtsBaseUrl,
            HasTtsApiKey: !string.IsNullOrWhiteSpace(caller?.TtsApiKeyEncrypted),
            TtsModel: caller?.TtsModel,
            TtsVoice: caller?.TtsVoice,
            TtsRate: ttsRate,
            SttProvider: sttProvider,
            SttBaseUrl: caller?.SttBaseUrl,
            HasSttApiKey: !string.IsNullOrWhiteSpace(caller?.SttApiKeyEncrypted),
            SttModel: caller?.SttModel,
            SttLanguage: caller?.SttLanguage,
            UsingOwnerConfig: false);
    }

    private static string NormalizeTtsProvider(string? raw)
    {
        var trimmed = raw?.Trim().ToLowerInvariant();
        return trimmed is VoiceConstants.TtsElevenLabs or VoiceConstants.TtsOpenAiCompatible
            ? trimmed
            : VoiceConstants.TtsBrowser;
    }

    private static string NormalizeSttProvider(string? raw)
    {
        var trimmed = raw?.Trim().ToLowerInvariant();
        return trimmed is VoiceConstants.SttOpenAiCompatible
            ? trimmed
            : VoiceConstants.SttBrowser;
    }

    private static decimal ClampRate(decimal rate) =>
        Math.Clamp(rate, VoiceConstants.MinTtsRate, VoiceConstants.MaxTtsRate);

    private static string? TrimToNull(string? value, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var trimmed = value.Trim();
        return trimmed.Length > maxLength ? trimmed[..maxLength] : trimmed;
    }

    private static string ResolveEndpointUrl(string baseUrl, string suffix)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        return trimmed.EndsWith(suffix, StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : trimmed + suffix;
    }

    private static VoiceOperationResult<T> Ok<T>(T data) =>
        new(true, StatusCodes.Status200OK, null, data);

    private static VoiceOperationResult<T> Fail<T>(int statusCode, string error) =>
        new(false, statusCode, error, default);
}
