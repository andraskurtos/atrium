using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class VoiceEndpointsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class RecordedVoiceRequest(
        HttpMethod method,
        Uri? requestUri,
        string? authorization,
        string? xiApiKey,
        string body)
    {
        public HttpMethod Method { get; } = method;
        public Uri? RequestUri { get; } = requestUri;
        public string? Authorization { get; } = authorization;
        public string? XiApiKey { get; } = xiApiKey;
        public string Body { get; } = body;
    }

    private sealed class FakeVoiceHttpHandler(Func<HttpRequestMessage, string, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        public List<RecordedVoiceRequest> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : string.Empty;
            var auth = request.Headers.Authorization?.ToString();
            var xiKey = request.Headers.TryGetValues("xi-api-key", out var values)
                ? string.Join(",", values)
                : null;
            Requests.Add(new RecordedVoiceRequest(request.Method, request.RequestUri, auth, xiKey, body));
            return responder(request, body);
        }
    }

    private static async Task<AuthSessionResponse> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<AuthSessionResponse> RegisterSecondUserAsync(HttpClient ownerClient, HttpClient secondClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync("/api/account/invites", new CreateInviteRequest("Member", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var regRes = await secondClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "bela", "bela@atrium.local", "Béla", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        secondClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    [Fact]
    public async Task VoiceConfig_DefaultsEncryptedKeysClearAndValidation_Work()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // 1. Default config is browser for both TTS and STT
        var initial = await client.GetFromJsonAsync<VoiceConfigDto>("/api/voice/config");
        Assert.NotNull(initial);
        Assert.Equal(VoiceConstants.TtsBrowser, initial.TtsProvider);
        Assert.Equal(VoiceConstants.SttBrowser, initial.SttProvider);
        Assert.Equal(1.00m, initial.TtsRate);
        Assert.False(initial.HasTtsApiKey);
        Assert.False(initial.HasSttApiKey);
        Assert.False(initial.UsingOwnerConfig);

        // 2. Reject invalid provider and non-http(s) URL schemes
        var badProviderRes = await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest("invalid_tts", null, null, false, null, null, null, null, null, null, false, null, null));
        Assert.Equal(HttpStatusCode.BadRequest, badProviderRes.StatusCode);

        var badSchemeRes = await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsOpenAiCompatible,
                "file:///etc/passwd",
                null,
                false,
                null,
                null,
                null,
                null,
                null,
                null,
                false,
                null,
                null));
        Assert.Equal(HttpStatusCode.BadRequest, badSchemeRes.StatusCode);

        var badJsSchemeRes = await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                null,
                null,
                null,
                false,
                null,
                null,
                null,
                VoiceConstants.SttOpenAiCompatible,
                "javascript:alert(1)",
                null,
                false,
                null,
                null));
        Assert.Equal(HttpStatusCode.BadRequest, badJsSchemeRes.StatusCode);

        // 3. Persist encrypted keys + clamp rate; raw keys must never appear in response
        var updateRes = await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsElevenLabs,
                "http://localhost:8880/v1",
                "el-secret-key-999",
                false,
                "eleven_turbo_v2_5",
                "voice_abc",
                3.5m,
                VoiceConstants.SttOpenAiCompatible,
                "http://192.168.1.10:8000/v1",
                "stt-secret-key-888",
                false,
                "whisper-1",
                "hu"));
        Assert.Equal(HttpStatusCode.OK, updateRes.StatusCode);
        var rawBody = await updateRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("el-secret-key-999", rawBody, StringComparison.Ordinal);
        Assert.DoesNotContain("stt-secret-key-888", rawBody, StringComparison.Ordinal);

        var updated = JsonSerializer.Deserialize<VoiceConfigDto>(rawBody, JsonOptions);
        Assert.NotNull(updated);
        Assert.Equal(VoiceConstants.TtsElevenLabs, updated.TtsProvider);
        Assert.True(updated.HasTtsApiKey);
        Assert.Equal(2.00m, updated.TtsRate);
        Assert.Equal(VoiceConstants.SttOpenAiCompatible, updated.SttProvider);
        Assert.Equal("http://192.168.1.10:8000/v1", updated.SttBaseUrl);
        Assert.True(updated.HasSttApiKey);
        Assert.Equal("hu", updated.SttLanguage);

        // 4. Clear both keys explicitly
        var clearRes = await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                null,
                null,
                null,
                true,
                null,
                null,
                0.2m,
                null,
                null,
                null,
                true,
                null,
                null));
        Assert.Equal(HttpStatusCode.OK, clearRes.StatusCode);
        var cleared = await clearRes.Content.ReadFromJsonAsync<VoiceConfigDto>();
        Assert.NotNull(cleared);
        Assert.False(cleared.HasTtsApiKey);
        Assert.False(cleared.HasSttApiKey);
        Assert.Equal(0.50m, cleared.TtsRate);
    }

    [Fact]
    public async Task HouseholdSharing_InheritsOwnerVoiceWithoutLeakingUrlsAndProxiesAudio()
    {
        var sampleAudio = new byte[] { 0x49, 0x44, 0x33, 0x03, 0x00, 0x01, 0x02 };
        var handler = new FakeVoiceHttpHandler((req, _) =>
        {
            if (req.RequestUri?.AbsoluteUri.Contains("api.elevenlabs.io/v1/text-to-speech", StringComparison.Ordinal) == true)
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new ByteArrayContent(sampleAudio)
                    {
                        Headers = { ContentType = new MediaTypeHeaderValue("audio/mpeg") },
                    },
                };
            }

            if (req.RequestUri?.AbsoluteUri.EndsWith("/audio/transcriptions", StringComparison.Ordinal) == true)
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("{\"text\":\"Shared whisper works\"}", Encoding.UTF8, "application/json"),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(VoiceConstants.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));

        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, memberClient);

        // Enable household AI sharing as owner
        var shareRes = await ownerClient.PutAsJsonAsync("/api/ai/sharing", new UpdateAiSharingRequest(true, null));
        Assert.Equal(HttpStatusCode.OK, shareRes.StatusCode);

        // Configure owner's voice settings (ElevenLabs TTS + OpenAI-compatible STT)
        var ownerVoiceRes = await ownerClient.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsElevenLabs,
                "http://owner-private.local:8880/v1",
                "owner-eleven-secret",
                false,
                "eleven_turbo_v2_5",
                "owner_voice_id",
                1.10m,
                VoiceConstants.SttOpenAiCompatible,
                "http://owner-whisper.local:8000/v1",
                "owner-stt-secret",
                false,
                "whisper-large-v3",
                "en"));
        Assert.Equal(HttpStatusCode.OK, ownerVoiceRes.StatusCode);

        // Member reads config -> inherits provider/model/voice/hasKey, masks URLs
        var memberCfg = await memberClient.GetFromJsonAsync<VoiceConfigDto>("/api/voice/config");
        Assert.NotNull(memberCfg);
        Assert.True(memberCfg.UsingOwnerConfig);
        Assert.Equal(VoiceConstants.TtsElevenLabs, memberCfg.TtsProvider);
        Assert.Null(memberCfg.TtsBaseUrl);
        Assert.True(memberCfg.HasTtsApiKey);
        Assert.Equal("owner_voice_id", memberCfg.TtsVoice);
        Assert.Equal(VoiceConstants.SttOpenAiCompatible, memberCfg.SttProvider);
        Assert.Null(memberCfg.SttBaseUrl);
        Assert.True(memberCfg.HasSttApiKey);

        // Member updates personal rate & language -> does NOT overwrite owner credentials
        var memberUpdateRes = await memberClient.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsBrowser,
                "http://attacker.local/v1",
                "attacker-key",
                true,
                "attacker-model",
                "attacker-voice",
                1.35m,
                VoiceConstants.SttBrowser,
                "http://attacker.local/v1",
                "attacker-stt",
                true,
                "attacker-stt-model",
                "de"));
        Assert.Equal(HttpStatusCode.OK, memberUpdateRes.StatusCode);
        var memberUpdated = await memberUpdateRes.Content.ReadFromJsonAsync<VoiceConfigDto>();
        Assert.NotNull(memberUpdated);
        Assert.True(memberUpdated.UsingOwnerConfig);
        Assert.Equal(1.35m, memberUpdated.TtsRate);
        Assert.Equal("de", memberUpdated.SttLanguage);
        Assert.Equal(VoiceConstants.TtsElevenLabs, memberUpdated.TtsProvider);
        Assert.Null(memberUpdated.TtsBaseUrl);

        // Member can invoke /api/voice/speak using owner's ElevenLabs key
        var speakRes = await memberClient.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Hello household"));
        Assert.Equal(HttpStatusCode.OK, speakRes.StatusCode);
        Assert.Equal("audio/mpeg", speakRes.Content.Headers.ContentType?.MediaType);
        Assert.Equal(sampleAudio, await speakRes.Content.ReadAsByteArrayAsync());
        Assert.Contains(handler.Requests, r => r.XiApiKey == "owner-eleven-secret");

        // Member can invoke /api/voice/transcribe using owner's STT URL & key
        using var form = new MultipartFormDataContent();
        using var audioContent = new ByteArrayContent([0x1A, 0x45, 0xDF, 0xA3]);
        audioContent.Headers.ContentType = new MediaTypeHeaderValue("audio/webm");
        form.Add(audioContent, "audio", "clip.webm");

        var transcribeRes = await memberClient.PostAsync("/api/voice/transcribe", form);
        Assert.Equal(HttpStatusCode.OK, transcribeRes.StatusCode);
        var transcript = await transcribeRes.Content.ReadFromJsonAsync<TranscribeAudioResponse>();
        Assert.NotNull(transcript);
        Assert.Equal("Shared whisper works", transcript.Text);
        Assert.Contains(handler.Requests, r => r.Authorization == "Bearer owner-stt-secret");
    }

    [Fact]
    public async Task Speak_ElevenLabsOpenAiCompatibleKeylessAndValidation_Work()
    {
        var fakeMp3 = new byte[] { 0xFF, 0xFB, 0x90, 0x64 };
        var handler = new FakeVoiceHttpHandler((_, _) =>
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(fakeMp3)
                {
                    Headers = { ContentType = new MediaTypeHeaderValue("audio/mpeg") },
                },
            });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(VoiceConstants.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Browser mode -> 400
        var browserSpeakRes = await client.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Hi"));
        Assert.Equal(HttpStatusCode.BadRequest, browserSpeakRes.StatusCode);

        // Oversized text (> 5000 chars) -> 400
        var oversizedRes = await client.PostAsJsonAsync(
            "/api/voice/speak",
            new SpeakRequest(new string('a', VoiceConstants.MaxSpeakChars + 1)));
        Assert.Equal(HttpStatusCode.BadRequest, oversizedRes.StatusCode);

        // ElevenLabs with key
        await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsElevenLabs,
                null,
                "el-key-123",
                false,
                "eleven_turbo_v2_5",
                "v_123",
                1.00m,
                null,
                null,
                null,
                false,
                null,
                null));

        var elSpeakRes = await client.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Testing ElevenLabs"));
        Assert.Equal(HttpStatusCode.OK, elSpeakRes.StatusCode);
        Assert.Equal(fakeMp3, await elSpeakRes.Content.ReadAsByteArrayAsync());
        Assert.Equal("el-key-123", handler.Requests[0].XiApiKey);
        Assert.Contains("/v1/text-to-speech/v_123/stream", handler.Requests[0].RequestUri?.AbsoluteUri, StringComparison.Ordinal);

        // OpenAI-compatible keyless (local Kokoro/Piper)
        await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsOpenAiCompatible,
                "http://localhost:8880/v1",
                null,
                true,
                "kokoro",
                "af_heart",
                1.25m,
                null,
                null,
                null,
                false,
                null,
                null));

        var localSpeakRes = await client.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Testing Kokoro"));
        Assert.Equal(HttpStatusCode.OK, localSpeakRes.StatusCode);
        Assert.Equal("http://localhost:8880/v1/audio/speech", handler.Requests[1].RequestUri?.AbsoluteUri);
        Assert.Null(handler.Requests[1].Authorization);
        Assert.Contains("\"model\":\"kokoro\"", handler.Requests[1].Body, StringComparison.Ordinal);
        Assert.Contains("\"voice\":\"af_heart\"", handler.Requests[1].Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ElevenLabsVoices_ParsesAndSortsVoices()
    {
        var handler = new FakeVoiceHttpHandler((_, _) =>
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(
                    """
                    {
                      "voices": [
                        { "voice_id": "v2", "name": "Rachel", "category": "premade", "preview_url": "https://cdn.example/rachel.mp3" },
                        { "voice_id": "v1", "name": "Adam", "category": "premade", "preview_url": "https://cdn.example/adam.mp3" }
                      ]
                    }
                    """,
                    Encoding.UTF8,
                    "application/json"),
            });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(VoiceConstants.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Without API key -> 400
        var missingKeyRes = await client.GetAsync("/api/voice/elevenlabs/voices");
        Assert.Equal(HttpStatusCode.BadRequest, missingKeyRes.StatusCode);

        // Configure ElevenLabs API key
        await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsElevenLabs,
                null,
                "el-voices-key",
                false,
                null,
                null,
                null,
                null,
                null,
                null,
                false,
                null,
                null));

        var voicesRes = await client.GetAsync("/api/voice/elevenlabs/voices");
        Assert.Equal(HttpStatusCode.OK, voicesRes.StatusCode);
        var voices = await voicesRes.Content.ReadFromJsonAsync<List<ElevenLabsVoiceDto>>();
        Assert.NotNull(voices);
        Assert.Equal(2, voices.Count);
        Assert.Equal("Adam", voices[0].Name);
        Assert.Equal("Rachel", voices[1].Name);
        Assert.Equal("el-voices-key", handler.Requests[0].XiApiKey);
    }

    [Fact]
    public async Task Transcribe_ForwardsMultipartAudioAndValidatesInputs()
    {
        var handler = new FakeVoiceHttpHandler((_, _) =>
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"text\":\"Hello from whisper\"}", Encoding.UTF8, "application/json"),
            });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(VoiceConstants.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                null,
                null,
                null,
                false,
                null,
                null,
                null,
                VoiceConstants.SttOpenAiCompatible,
                "http://localhost:8000/v1",
                null,
                false,
                "whisper-1",
                "en"));

        // Invalid content-type -> 400
        using (var badForm = new MultipartFormDataContent())
        using (var txtContent = new ByteArrayContent(Encoding.UTF8.GetBytes("not audio")))
        {
            txtContent.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
            badForm.Add(txtContent, "audio", "notes.txt");
            var badRes = await client.PostAsync("/api/voice/transcribe", badForm);
            Assert.Equal(HttpStatusCode.BadRequest, badRes.StatusCode);
        }

        // Empty file -> 400
        using (var emptyForm = new MultipartFormDataContent())
        using (var emptyContent = new ByteArrayContent([]))
        {
            emptyContent.Headers.ContentType = new MediaTypeHeaderValue("audio/webm");
            emptyForm.Add(emptyContent, "audio", "empty.webm");
            var emptyRes = await client.PostAsync("/api/voice/transcribe", emptyForm);
            Assert.Equal(HttpStatusCode.BadRequest, emptyRes.StatusCode);
        }

        // Valid audio/webm (also test video/webm) -> 200
        using (var validForm = new MultipartFormDataContent())
        using (var audioContent = new ByteArrayContent([0x1A, 0x45, 0xDF, 0xA3, 0x01]))
        {
            audioContent.Headers.ContentType = new MediaTypeHeaderValue("video/webm");
            validForm.Add(audioContent, "audio", "dictation.webm");
            var okRes = await client.PostAsync("/api/voice/transcribe", validForm);
            Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
            var dto = await okRes.Content.ReadFromJsonAsync<TranscribeAudioResponse>();
            Assert.NotNull(dto);
            Assert.Equal("Hello from whisper", dto.Text);
        }

        Assert.Single(handler.Requests);
        Assert.Equal("http://localhost:8000/v1/audio/transcriptions", handler.Requests[0].RequestUri?.AbsoluteUri);
        Assert.Null(handler.Requests[0].Authorization);
    }

    [Fact]
    public async Task Transcribe_RejectsOversizedPayloadWith413()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Send a 26 MB multipart audio payload -> 413 Payload Too Large
        var oversized = new byte[VoiceConstants.MaxTranscribeBytes + (1024 * 1024)];
        using var form = new MultipartFormDataContent();
        using var content = new ByteArrayContent(oversized);
        content.Headers.ContentType = new MediaTypeHeaderValue("audio/webm");
        form.Add(content, "audio", "huge.webm");

        var res = await client.PostAsync("/api/voice/transcribe", form);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, res.StatusCode);
    }

    [Fact]
    public async Task UpstreamFailures_AndNonAudioResponses_ReturnSanitized502WithoutLeakingSecrets()
    {
        const string secretTtsKey = "super-secret-el-key-xyz";
        const string secretSttKey = "super-secret-stt-key-xyz";
        var callCount = 0;

        var handler = new FakeVoiceHttpHandler((req, _) =>
        {
            callCount++;
            if (req.RequestUri?.AbsoluteUri.Contains("/v1/voices", StringComparison.Ordinal) == true)
            {
                return new HttpResponseMessage(HttpStatusCode.Unauthorized)
                {
                    Content = new StringContent($"Upstream error echoing {secretTtsKey}", Encoding.UTF8, "text/plain"),
                };
            }

            if (req.RequestUri?.AbsoluteUri.Contains("/text-to-speech", StringComparison.Ordinal) == true)
            {
                if (callCount == 2)
                {
                    return new HttpResponseMessage(HttpStatusCode.InternalServerError)
                    {
                        Content = new StringContent($"Internal crash {secretTtsKey}", Encoding.UTF8, "text/plain"),
                    };
                }

                // Non-audio HTML response on HTTP 200 -> should be rejected with 502
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("<html><body>Bad Gateway Page</body></html>", Encoding.UTF8, "text/html"),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.Unauthorized)
            {
                Content = new StringContent($"Bad token {secretSttKey}", Encoding.UTF8, "application/json"),
            };
        });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(VoiceConstants.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        await client.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsElevenLabs,
                null,
                secretTtsKey,
                false,
                "eleven_turbo_v2_5",
                "v_1",
                1.00m,
                VoiceConstants.SttOpenAiCompatible,
                "http://localhost:8000/v1",
                secretSttKey,
                false,
                "whisper-1",
                "en"));

        var voicesRes = await client.GetAsync("/api/voice/elevenlabs/voices");
        Assert.Equal(HttpStatusCode.BadGateway, voicesRes.StatusCode);
        var voicesBody = await voicesRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(secretTtsKey, voicesBody, StringComparison.Ordinal);

        var speakErrRes = await client.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Test error"));
        Assert.Equal(HttpStatusCode.BadGateway, speakErrRes.StatusCode);
        var speakErrBody = await speakErrRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(secretTtsKey, speakErrBody, StringComparison.Ordinal);

        var speakHtmlRes = await client.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Test html"));
        Assert.Equal(HttpStatusCode.BadGateway, speakHtmlRes.StatusCode);

        using var form = new MultipartFormDataContent();
        using var audio = new ByteArrayContent([0x1A, 0x45, 0xDF, 0xA3]);
        audio.Headers.ContentType = new MediaTypeHeaderValue("audio/webm");
        form.Add(audio, "audio", "clip.webm");
        var transcribeRes = await client.PostAsync("/api/voice/transcribe", form);
        Assert.Equal(HttpStatusCode.BadGateway, transcribeRes.StatusCode);
        var transcribeBody = await transcribeRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(secretSttKey, transcribeBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task VoiceEndpoints_RejectAgentPatTokens()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);

        var patRes = await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Bot", ["notes:read", "calendar:read"]));
        Assert.Equal(HttpStatusCode.Created, patRes.StatusCode);
        var pat = await patRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(pat);

        using var patClient = factory.CreateClient();
        patClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pat.Secret);

        Assert.Equal(HttpStatusCode.Unauthorized, (await patClient.GetAsync("/api/voice/config")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await patClient.PostAsJsonAsync("/api/voice/speak", new SpeakRequest("Hi"))).StatusCode);
    }

    [Fact]
    public async Task HouseholdSharing_BrowserTtsAllowsPersonalVoice_AndSpeakOverridesAndSuffixDedupWork()
    {
        var fakeMp3 = new byte[] { 0xFF, 0xFB, 0x90, 0x64 };
        var handler = new FakeVoiceHttpHandler((_, _) =>
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(fakeMp3)
                {
                    Headers = { ContentType = new MediaTypeHeaderValue("audio/mpeg") },
                },
            });

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(VoiceConstants.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, memberClient);

        // Enable household sharing while owner uses default "browser" TTS
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PutAsJsonAsync("/api/ai/sharing", new UpdateAiSharingRequest(true, null))).StatusCode);

        var memberUpdateRes = await memberClient.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                null,
                null,
                null,
                false,
                null,
                "urn:browser:voice:samantha",
                1.20m,
                null,
                null,
                null,
                false,
                null,
                "en"));
        Assert.Equal(HttpStatusCode.OK, memberUpdateRes.StatusCode);
        var memberCfg = await memberUpdateRes.Content.ReadFromJsonAsync<VoiceConfigDto>();
        Assert.NotNull(memberCfg);
        Assert.True(memberCfg.UsingOwnerConfig);
        Assert.Equal(VoiceConstants.TtsBrowser, memberCfg.TtsProvider);
        Assert.Equal("urn:browser:voice:samantha", memberCfg.TtsVoice);

        // Test SpeakRequest VoiceOverride / RateOverride and /audio/speech suffix deduplication
        await ownerClient.PutAsJsonAsync(
            "/api/voice/config",
            new UpdateVoiceConfigRequest(
                VoiceConstants.TtsOpenAiCompatible,
                "http://localhost:8880/v1/audio/speech",
                null,
                true,
                "kokoro",
                "default_voice",
                1.00m,
                null,
                null,
                null,
                false,
                null,
                null));

        var overrideRes = await ownerClient.PostAsJsonAsync(
            "/api/voice/speak",
            new SpeakRequest("Override test", VoiceOverride: "nova", RateOverride: 1.75m));
        Assert.Equal(HttpStatusCode.OK, overrideRes.StatusCode);
        Assert.Single(handler.Requests);
        Assert.Equal("http://localhost:8880/v1/audio/speech", handler.Requests[0].RequestUri?.AbsoluteUri);
        Assert.Contains("\"voice\":\"nova\"", handler.Requests[0].Body, StringComparison.Ordinal);
        Assert.Contains("\"speed\":1.75", handler.Requests[0].Body, StringComparison.Ordinal);
    }
}
