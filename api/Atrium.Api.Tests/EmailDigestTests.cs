using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class EmailDigestTests
{
    private const string StrongPassword = "Atrium-Email-Pass-2026!";
    private const string MailboxSecret = "app-password-super-secret-101";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly DateTimeOffset FixedNow = new(2026, 12, 18, 12, 0, 0, TimeSpan.Zero);

    private sealed class FakeTimeProvider : TimeProvider
    {
        private DateTimeOffset _now;

        public FakeTimeProvider(DateTimeOffset now) => _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Set(DateTimeOffset now) => _now = now;
    }

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int _callCount;
        public List<string> RecordedBodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : string.Empty;
            RecordedBodies.Add(body);
            var idx = Interlocked.Increment(ref _callCount) - 1;
            return responder(request, body, idx);
        }
    }

    private sealed class FakeDigestImapConnectionService : IImapConnectionService
    {
        public Dictionary<string, List<ImapRecentMessage>> MessagesByHost { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<(ImapConnectionSettings Settings, DateTimeOffset SinceUtc, int Limit)> RecentCalls { get; } = [];

        public Task<ImapConnectionTestResult> TestConnectionAsync(
            ImapConnectionSettings settings,
            CancellationToken cancellationToken) =>
            Task.FromResult(new ImapConnectionTestResult(true, null));

        public Task<ImapReadResult<IReadOnlyList<ImapEmailSummary>>> SearchMessagesAsync(
            ImapConnectionSettings settings,
            string? query,
            int limit,
            CancellationToken cancellationToken) =>
            Task.FromResult(new ImapReadResult<IReadOnlyList<ImapEmailSummary>>(true, [], null));

        public Task<ImapReadResult<ImapEmailBody>> ReadMessageAsync(
            ImapConnectionSettings settings,
            string uid,
            CancellationToken cancellationToken) =>
            Task.FromResult(new ImapReadResult<ImapEmailBody>(false, null, "Not used in digest tests."));

        public Task<ImapReadResult<IReadOnlyList<ImapRecentMessage>>> ReadRecentMessagesAsync(
            ImapConnectionSettings settings,
            DateTimeOffset sinceUtc,
            int limit,
            CancellationToken cancellationToken)
        {
            RecentCalls.Add((settings, sinceUtc, limit));
            var messages = MessagesByHost.TryGetValue(settings.Host, out var list)
                ? list
                : [];
            return Task.FromResult(new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(true, messages, null));
        }
    }

    private static HttpResponseMessage JsonChatCompletion(string content) =>
        new(HttpStatusCode.OK)
        {
            Content = new StringContent(
                JsonSerializer.Serialize(new { choices = new[] { new { message = new { content } } } }, JsonOptions),
                Encoding.UTF8,
                "application/json"),
        };

    private static HttpResponseMessage Error(int statusCode) =>
        new((HttpStatusCode)statusCode) { Content = new StringContent("boom", Encoding.UTF8, "text/plain") };

    private static void ConfigureServices(
        IWebHostBuilder builder,
        FakeDigestImapConnectionService imap,
        FakeOpenAiHandler? handler,
        TimeProvider? timeProvider)
    {
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IImapConnectionService>();
            services.AddSingleton<IImapConnectionService>(imap);
            if (handler is not null)
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler);
            }

            if (timeProvider is not null)
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(timeProvider);
            }
        });
    }

    private static async Task<AuthSessionResponse> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", StrongPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<HttpClient> RegisterMemberAsync(
        WebApplicationFactory<Program> factory,
        HttpClient ownerClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync(
            "/api/account/invites",
            new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var memberClient = factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = false,
        });
        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "maya", "maya@atrium.local", "Maya", StrongPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return memberClient;
    }

    private static async Task<Guid> SeedAiConfigAsync(WebApplicationFactory<Program> factory, Guid userId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var provider = new AiProvider
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = "P",
            BaseUrl = "https://p.example.test/v1",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var pro = new AiModel
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ProviderId = provider.Id,
            ModelId = "pro",
            DisplayName = "Pro",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var mini = new AiModel
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ProviderId = provider.Id,
            ModelId = "mini",
            DisplayName = "Mini",
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.AiProviders.Add(provider);
        db.AiModels.AddRange(pro, mini);
        var prefs = await db.UserPreferences.FirstAsync(p => p.UserId == userId);
        prefs.DefaultAiModelId = pro.Id;
        prefs.DefaultFastModelId = mini.Id;
        await db.SaveChangesAsync();
        return mini.Id;
    }

    private static async Task<EmailMailboxDto> CreateMailboxAsync(
        HttpClient client,
        string label,
        string host,
        bool summariesEnabled = true)
    {
        var res = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                label,
                host,
                993,
                "student@example.edu",
                MailboxSecret,
                UseSsl: true,
                SummariesEnabled: summariesEnabled,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var mailbox = await res.Content.ReadFromJsonAsync<EmailMailboxDto>();
        Assert.NotNull(mailbox);
        return mailbox;
    }

    private static UpdateEmailSettingsRequest SettingsRequest(
        bool digestEnabled = true,
        string digestFrequency = EmailConstants.FrequencyDaily,
        int digestIntervalHours = 6,
        string digestTime = "07:00",
        bool extractionEnabled = false,
        string extractionFrequency = EmailConstants.FrequencyDaily,
        int extractionIntervalHours = 6,
        string extractionTime = "07:00",
        int windowDays = 1,
        string[]? excludedCategories = null) =>
        new(
            new EmailScheduleDto(digestEnabled, digestFrequency, digestIntervalHours, digestTime),
            new EmailScheduleDto(extractionEnabled, extractionFrequency, extractionIntervalHours, extractionTime),
            new EmailImportanceDto(windowDays, excludedCategories ?? ["newsletter", "social", "ad", "security", "notification"]));

    private static ImapRecentMessage Message(
        string fromName,
        string fromAddress,
        string subject,
        DateTimeOffset receivedAt,
        bool isRead = false,
        string body = "body text") =>
        new(fromName, fromAddress, subject, receivedAt, isRead, body);

    [Fact]
    public async Task ManualRun_ProducesDateKeyedRankedDigest_AndRerunOverwritesSameRow()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "overallSummary": "Two emails need attention today.",
              "items": [
                { "index": 0, "category": "newsletter", "urgency": 90, "summary": "Weekly newsletter." },
                { "index": 1, "category": "personal", "urgency": 88, "summary": "Lab safety notice." },
                { "index": 2, "category": "other", "urgency": 35, "summary": "Tuition bill due." }
              ]
            }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero), body: "Lab safety body SECRET-BODY-101"),
            Message("News Weekly", "news@uni.edu", "Newsletter Weekly", new DateTimeOffset(2026, 12, 18, 11, 0, 0, TimeSpan.Zero), body: "newsletter body"),
            Message("Billing", "billing@uni.edu", "Semester bill", new DateTimeOffset(2026, 12, 18, 9, 0, 0, TimeSpan.Zero), body: "bill body"),
            Message("Friend", "friend@uni.edu", "Already read", new DateTimeOffset(2026, 12, 18, 9, 30, 0, TimeSpan.Zero), isRead: true, body: "read body"),
            Message("Old Sender", "old@uni.edu", "Old unread", new DateTimeOffset(2026, 12, 17, 10, 0, 0, TimeSpan.Zero), body: "old body"),
        ];
        var fakeTime = new FakeTimeProvider(FixedNow);
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, fakeTime));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        var mailbox = await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");

        var runRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes.StatusCode);
        var raw = await runRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("SECRET-BODY-101", raw, StringComparison.Ordinal);
        var digest = JsonSerializer.Deserialize<EmailDigestDto>(raw, JsonOptions);
        Assert.NotNull(digest);
        Assert.Equal("2026-12-18", digest.DateKey);
        Assert.Equal("Two emails need attention today.", digest.OverallSummary);
        Assert.Equal("manual", digest.Trigger);
        Assert.Equal(2, digest.ItemCount);
        Assert.Equal(2, digest.Items.Count);
        Assert.Equal("Lab safety update", digest.Items[0].Subject);
        Assert.Equal("personal", digest.Items[0].Category);
        Assert.Equal(88, digest.Items[0].Urgency);
        Assert.Equal("Dr. Ada", digest.Items[0].SenderName);
        Assert.Equal("ada@uni.edu", digest.Items[0].SenderAddress);
        Assert.Equal("Uni Mail", digest.Items[0].MailboxLabel);
        Assert.Equal("Semester bill", digest.Items[1].Subject);
        Assert.Equal("other", digest.Items[1].Category);
        Assert.Equal(35, digest.Items[1].Urgency);
        Assert.Equal(FixedNow, digest.GeneratedAt);

        // Filtered messages never reach the model prompt.
        Assert.Single(handler.RecordedBodies);
        Assert.Contains("Lab safety body SECRET-BODY-101", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.DoesNotContain("Already read", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.DoesNotContain("Old unread", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.Contains("\"model\":\"mini\"", handler.RecordedBodies[0], StringComparison.Ordinal);

        // Persisted digest and settings last-run timestamp; digest runs never
        // advance the mailbox fetch watermark (change extraction owns it).
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var row = await db.EmailDigests.SingleAsync(d => d.UserId == owner.User.Id);
            Assert.Equal(new DateOnly(2026, 12, 18), row.DateKey);
            var settings = await db.EmailSettings.SingleAsync(s => s.UserId == owner.User.Id);
            Assert.Equal(FixedNow, settings.DigestLastRunAt);
            var storedMailbox = await db.EmailMailboxes.SingleAsync(m => m.Id == mailbox.Id);
            Assert.Null(storedMailbox.LastSyncAt);
        }

        var getRes = await client.GetAsync("/api/email/digests/2026-12-18");
        Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
        var fetched = await getRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(fetched);
        Assert.Equal(digest.Id, fetched.Id);
        Assert.Equal(2, fetched.Items.Count);

        var missingRes = await client.GetAsync("/api/email/digests/2026-12-17");
        Assert.Equal(HttpStatusCode.NotFound, missingRes.StatusCode);

        // Re-run overwrites the same date-keyed row rather than inserting another.
        var rerunRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, rerunRes.StatusCode);
        var rerun = await rerunRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(rerun);
        Assert.Equal(digest.Id, rerun.Id);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(1, await db.EmailDigests.CountAsync(d => d.UserId == owner.User.Id));
        }
    }

    [Fact]
    public async Task Digest_NeverPersistsRawBodyText()
    {
        const string bodyToken = "RAW-BODY-TOKEN-NEVER-STORED-101";
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "overallSummary": "One notice.",
              "items": [
                { "index": 0, "category": "personal", "urgency": 75, "summary": "A one-line summary." }
              ]
            }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero), body: "Full body containing " + bodyToken),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");

        var runRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes.StatusCode);
        Assert.Contains(bodyToken, handler.RecordedBodies[0], StringComparison.Ordinal);

        var responseRaw = await runRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(bodyToken, responseRaw, StringComparison.Ordinal);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var digest = await db.EmailDigests.SingleAsync(d => d.UserId == owner.User.Id);
        Assert.DoesNotContain(bodyToken, digest.ItemsJson, StringComparison.Ordinal);
        Assert.DoesNotContain(bodyToken, digest.OverallSummary, StringComparison.Ordinal);
        var settings = await db.EmailSettings.SingleAsync(s => s.UserId == owner.User.Id);
        Assert.DoesNotContain(bodyToken, settings.ExcludedCategoriesJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Digest_OnlyAggregatesSummariesEnabledMailboxes_AndDoesNotAdvanceSyncTimestamp()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "overallSummary": "Enabled mailbox only.",
              "items": [
                { "index": 0, "category": "personal", "urgency": 60, "summary": "From enabled mailbox." }
              ]
            }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.enabled.edu"] =
        [
            Message("Enabled Sender", "enabled@uni.edu", "Enabled subject", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        imap.MessagesByHost["imap.disabled.edu"] =
        [
            Message("Disabled Sender", "disabled@uni.edu", "Disabled subject", new DateTimeOffset(2026, 12, 18, 10, 30, 0, TimeSpan.Zero)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        var enabled = await CreateMailboxAsync(client, "Summaries", "imap.enabled.edu", summariesEnabled: true);
        var disabled = await CreateMailboxAsync(client, "No Summaries", "imap.disabled.edu", summariesEnabled: false);

        var runRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes.StatusCode);
        var digest = await runRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(digest);
        Assert.Single(digest.Items);
        Assert.Equal("Enabled subject", digest.Items[0].Subject);
        Assert.Equal("Summaries", digest.Items[0].MailboxLabel);
        Assert.Single(imap.RecentCalls);
        Assert.Equal("imap.enabled.edu", imap.RecentCalls[0].Settings.Host);
        Assert.DoesNotContain("Disabled subject", handler.RecordedBodies[0], StringComparison.Ordinal);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Null((await db.EmailMailboxes.SingleAsync(m => m.Id == enabled.Id)).LastSyncAt);
        Assert.Null((await db.EmailMailboxes.SingleAsync(m => m.Id == disabled.Id)).LastSyncAt);
    }

    [Fact]
    public async Task DefaultDigest_HidesSecurityAndNotificationEmails_AndTheyCanBeReenabled()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "overallSummary": "Classified.",
              "items": [
                { "index": 0, "category": "personal", "urgency": 80, "summary": "From a person." },
                { "index": 1, "category": "security", "urgency": 95, "summary": "New sign in." },
                { "index": 2, "category": "notification", "urgency": 60, "summary": "PR check." },
                { "index": 3, "category": "university", "urgency": 70, "summary": "Course notice." }
              ]
            }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 3, 0, TimeSpan.Zero)),
            Message("Security", "noreply@accounts.example", "New sign in detected", new DateTimeOffset(2026, 12, 18, 10, 2, 0, TimeSpan.Zero)),
            Message("GitHub", "notifications@github.com", "PR check failed", new DateTimeOffset(2026, 12, 18, 10, 1, 0, TimeSpan.Zero)),
            Message("Registrar", "registrar@uni.edu", "Course notice", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");

        // Defaults hide security + notification, keeping personal/university mail.
        var runRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes.StatusCode);
        var digest = await runRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(digest);
        Assert.Equal(2, digest.Items.Count);
        Assert.Contains(digest.Items, i => i.Subject == "Lab safety update");
        Assert.Contains(digest.Items, i => i.Subject == "Course notice");
        Assert.DoesNotContain(digest.Items, i => i.Category == "security");
        Assert.DoesNotContain(digest.Items, i => i.Category == "notification");

        // Unchecking security and notification includes them again.
        var putRes = await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(excludedCategories: ["newsletter", "social", "ad"]));
        Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);

        var runRes2 = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes2.StatusCode);
        var digest2 = await runRes2.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(digest2);
        Assert.Equal(4, digest2.Items.Count);
        Assert.Contains(digest2.Items, i => i.Category == "security");
        Assert.Contains(digest2.Items, i => i.Category == "notification");
    }

    [Fact]
    public async Task Settings_ConfigureExcludedCategoriesAndImportanceWindow()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "overallSummary": "Configurable importance.",
              "items": [
                { "index": 0, "category": "personal", "urgency": 70, "summary": "Yesterday's mail." },
                { "index": 1, "category": "newsletter", "urgency": 65, "summary": "Newsletter kept." },
                { "index": 2, "category": "ad", "urgency": 20, "summary": "Old ad." }
              ]
            }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Yesterday Sender", "y@uni.edu", "Yesterday unread", new DateTimeOffset(2026, 12, 17, 10, 0, 0, TimeSpan.Zero)),
            Message("News Weekly", "news@uni.edu", "Newsletter Weekly", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
            Message("Old Advertiser", "ad@uni.edu", "Old ad", new DateTimeOffset(2026, 12, 15, 10, 0, 0, TimeSpan.Zero)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");

        var putRes = await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(windowDays: 2, excludedCategories: []));
        Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);
        var saved = await putRes.Content.ReadFromJsonAsync<EmailSettingsDto>();
        Assert.NotNull(saved);
        Assert.True(saved.Digest.Enabled);
        Assert.Equal(2, saved.Importance.WindowDays);
        Assert.Empty(saved.Importance.ExcludedCategories);

        var runRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes.StatusCode);
        var digest = await runRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(digest);
        Assert.Equal(2, digest.Items.Count);
        Assert.Contains(digest.Items, i => i.Subject == "Newsletter Weekly");
        Assert.Contains(digest.Items, i => i.Subject == "Yesterday unread");
        Assert.DoesNotContain(digest.Items, i => i.Subject == "Old ad");

        // Prompt includes only in-window unread candidates (window = 2 days).
        Assert.Contains("Newsletter Weekly", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.Contains("Yesterday unread", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.DoesNotContain("Old ad", handler.RecordedBodies[0], StringComparison.Ordinal);
    }

    [Fact]
    public async Task Settings_DefaultsValidationScopingAndNoPersistOnGet()
    {
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, new FakeDigestImapConnectionService(), null, new FakeTimeProvider(FixedNow)));
        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);

        var getRes = await ownerClient.GetAsync("/api/email/settings");
        Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
        var defaults = await getRes.Content.ReadFromJsonAsync<EmailSettingsDto>();
        Assert.NotNull(defaults);
        Assert.False(defaults.Digest.Enabled);
        Assert.Equal("daily", defaults.Digest.Frequency);
        Assert.Equal(6, defaults.Digest.IntervalHours);
        Assert.Equal("07:00", defaults.Digest.Time);
        Assert.False(defaults.Extraction.Enabled);
        Assert.Equal("daily", defaults.Extraction.Frequency);
        Assert.Equal(6, defaults.Extraction.IntervalHours);
        Assert.Equal("07:00", defaults.Extraction.Time);
        Assert.Equal(1, defaults.Importance.WindowDays);
        Assert.Equal(["newsletter", "social", "ad", "security", "notification"], defaults.Importance.ExcludedCategories);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(0, await db.EmailSettings.CountAsync());
        }

        var invalidFrequency = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(digestFrequency: "hourly"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidFrequency.StatusCode);

        var invalidInterval = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(digestIntervalHours: 25));
        Assert.Equal(HttpStatusCode.BadRequest, invalidInterval.StatusCode);

        var invalidTime = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(digestTime: "7:00"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidTime.StatusCode);

        var invalidWindow = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(windowDays: 8));
        Assert.Equal(HttpStatusCode.BadRequest, invalidWindow.StatusCode);

        var invalidCategory = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(excludedCategories: ["spam"]));
        Assert.Equal(HttpStatusCode.BadRequest, invalidCategory.StatusCode);

        var invalidExtraction = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(extractionFrequency: "weekly"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidExtraction.StatusCode);

        var valid = await ownerClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(
                digestEnabled: true,
                digestFrequency: "every_n_hours",
                digestIntervalHours: 4,
                digestTime: "08:30",
                extractionEnabled: true,
                extractionFrequency: "every_n_hours",
                extractionIntervalHours: 12,
                extractionTime: "21:15",
                windowDays: 3,
                excludedCategories: ["social", "ad"]));
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);
        var saved = await valid.Content.ReadFromJsonAsync<EmailSettingsDto>();
        Assert.NotNull(saved);
        Assert.True(saved.Digest.Enabled);
        Assert.Equal("every_n_hours", saved.Digest.Frequency);
        Assert.Equal(4, saved.Digest.IntervalHours);
        Assert.Equal("08:30", saved.Digest.Time);
        Assert.True(saved.Extraction.Enabled);
        Assert.Equal("every_n_hours", saved.Extraction.Frequency);
        Assert.Equal(12, saved.Extraction.IntervalHours);
        Assert.Equal("21:15", saved.Extraction.Time);
        Assert.Equal(3, saved.Importance.WindowDays);
        Assert.Equal(["social", "ad"], saved.Importance.ExcludedCategories);

        using var memberClient = await RegisterMemberAsync(factory, ownerClient);
        var memberGet = await memberClient.GetFromJsonAsync<EmailSettingsDto>("/api/email/settings");
        Assert.NotNull(memberGet);
        Assert.False(memberGet.Digest.Enabled);
        Assert.Equal("daily", memberGet.Digest.Frequency);
        Assert.Equal(1, memberGet.Importance.WindowDays);

        var memberPut = await memberClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(windowDays: 7, excludedCategories: ["newsletter"]));
        Assert.Equal(HttpStatusCode.OK, memberPut.StatusCode);

        var ownerAfter = await ownerClient.GetFromJsonAsync<EmailSettingsDto>("/api/email/settings");
        Assert.NotNull(ownerAfter);
        Assert.Equal(3, ownerAfter.Importance.WindowDays);
        Assert.Equal(["social", "ad"], ownerAfter.Importance.ExcludedCategories);
    }

    [Fact]
    public async Task Digest_HistoryIsOrderedDescClampedAndMemberIsolated()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            { "overallSummary": "History.", "items": [] }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Ada", "ada@uni.edu", "Today mail", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var ownerClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(ownerClient, "Uni Mail", "imap.summaries.edu");

        var olderRes = await ownerClient.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-16"));
        Assert.Equal(HttpStatusCode.OK, olderRes.StatusCode);
        var newerRes = await ownerClient.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, newerRes.StatusCode);
        var newestDigest = await newerRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(newestDigest);

        var historyRes = await ownerClient.GetAsync("/api/email/digests");
        Assert.Equal(HttpStatusCode.OK, historyRes.StatusCode);
        var history = await historyRes.Content.ReadFromJsonAsync<List<EmailDigestDto>>();
        Assert.NotNull(history);
        Assert.Equal(["2026-12-18", "2026-12-16"], history.Select(d => d.DateKey));

        var limited = await ownerClient.GetFromJsonAsync<List<EmailDigestDto>>("/api/email/digests?limit=1");
        Assert.NotNull(limited);
        Assert.Single(limited);
        Assert.Equal("2026-12-18", limited[0].DateKey);

        var clampedLow = await ownerClient.GetFromJsonAsync<List<EmailDigestDto>>("/api/email/digests?limit=0");
        Assert.NotNull(clampedLow);
        Assert.Single(clampedLow);

        var clampedHigh = await ownerClient.GetFromJsonAsync<List<EmailDigestDto>>("/api/email/digests?limit=999");
        Assert.NotNull(clampedHigh);
        Assert.Equal(2, clampedHigh.Count);

        var invalidDate = await ownerClient.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("18-12-2026"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidDate.StatusCode);
        var invalidGetDate = await ownerClient.GetAsync("/api/email/digests/not-a-date");
        Assert.Equal(HttpStatusCode.BadRequest, invalidGetDate.StatusCode);

        using var memberClient = await RegisterMemberAsync(factory, ownerClient);
        var memberDigest = await memberClient.GetAsync("/api/email/digests/2026-12-18");
        Assert.Equal(HttpStatusCode.NotFound, memberDigest.StatusCode);
        var memberHistory = await memberClient.GetFromJsonAsync<List<EmailDigestDto>>("/api/email/digests");
        Assert.NotNull(memberHistory);
        Assert.Empty(memberHistory);
        var memberRun = await memberClient.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.BadRequest, memberRun.StatusCode);
    }

    [Fact]
    public async Task DigestEndpoints_RequireHumanJwt_AndRejectAgentTokensAndAnonymous()
    {
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, new FakeDigestImapConnectionService(), null, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        using var anonymous = factory.CreateClient();
        foreach (var (method, path) in new[]
        {
            ("GET", "/api/email/digests/2026-12-18"),
            ("GET", "/api/email/digests"),
            ("GET", "/api/email/settings"),
        })
        {
            using var request = new HttpRequestMessage(new HttpMethod(method), path);
            var res = await anonymous.SendAsync(request);
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }

        var anonRun = await anonymous.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.Unauthorized, anonRun.StatusCode);
        var anonPut = await anonymous.PutAsJsonAsync("/api/email/settings", SettingsRequest());
        Assert.Equal(HttpStatusCode.Unauthorized, anonPut.StatusCode);

        var tokenRes = await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Agent", ["calendar:read"]));
        Assert.Equal(HttpStatusCode.Created, tokenRes.StatusCode);
        var token = await tokenRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(token);

        using var agentClient = factory.CreateClient();
        agentClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.Secret);
        Assert.Equal(HttpStatusCode.Unauthorized, (await agentClient.GetAsync("/api/email/digests/2026-12-18")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await agentClient.GetAsync("/api/email/digests")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await agentClient.GetAsync("/api/email/settings")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await agentClient.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await agentClient.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest())).StatusCode);
    }

    [Fact]
    public async Task ManualRun_ReturnsBadRequest_WhenNoSummariesMailboxesOrNoModelOrModelFails()
    {
        var handler = new FakeOpenAiHandler((_, _, idx) => idx == 0
            ? JsonChatCompletion("""
              {
                "overallSummary": "Initial valid digest.",
                "items": [
                  { "index": 0, "category": "personal", "urgency": 80, "summary": "Valid summary." }
                ]
              }
              """)
            : Error(500));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Ada", "ada@uni.edu", "Lab update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // No mailboxes -> 400.
        var noMailboxRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.BadRequest, noMailboxRes.StatusCode);

        // Mailbox exists but no AI model configured -> 400 and no digest persisted.
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        var noModelRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.BadRequest, noModelRes.StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(0, await db.EmailDigests.CountAsync());
        }

        // First call with a configured model succeeds.
        await SeedAiConfigAsync(factory, owner.User.Id);
        var okRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);
        var initial = await okRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(initial);
        Assert.Equal("Initial valid digest.", initial.OverallSummary);

        // Second call hits an HTTP 500 from the model: 400 and the existing digest is untouched.
        var httpErrorRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.BadRequest, httpErrorRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var row = await db.EmailDigests.SingleAsync(d => d.UserId == owner.User.Id);
            Assert.Equal(initial.Id, row.Id);
            Assert.Equal("Initial valid digest.", row.OverallSummary);
            Assert.Equal(1, await db.EmailDigests.CountAsync());
        }
    }

    [Fact]
    public async Task ManualRun_InvalidModelJson_Returns400_AndLeavesExistingDigestUntouched()
    {
        var handler = new FakeOpenAiHandler((_, _, idx) => idx == 0
            ? JsonChatCompletion("""
              {
                "overallSummary": "Valid digest.",
                "items": [
                  { "index": 0, "category": "personal", "urgency": 50, "summary": "Summary." }
                ]
              }
              """)
            : JsonChatCompletion("this is not json {"));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Ada", "ada@uni.edu", "Lab update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");

        var okRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, okRes.StatusCode);

        var badRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.BadRequest, badRes.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var row = await db.EmailDigests.SingleAsync(d => d.UserId == owner.User.Id);
        Assert.Equal("Valid digest.", row.OverallSummary);
        Assert.Equal("manual", row.Trigger);
    }

    [Fact]
    public async Task DigestWorker_IsDisabledUnderTestConfiguration()
    {
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, new FakeDigestImapConnectionService(), null, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var user = await db.Users.SingleAsync();
            var settings = EmailSettings.CreateDefault(user.Id, FixedNow);
            settings.DigestEnabled = true;
            settings.DigestFrequency = EmailConstants.FrequencyEveryNHours;
            settings.DigestIntervalHours = 1;
            db.EmailSettings.Add(settings);
            await db.SaveChangesAsync();
        }

        var worker = new EmailDigestWorker(
            factory.Services.GetRequiredService<IServiceScopeFactory>(),
            factory.Services.GetRequiredService<IConfiguration>(),
            NullLogger<EmailDigestWorker>.Instance);
        await worker.StartAsync(CancellationToken.None);
        await (worker.ExecuteTask ?? Task.CompletedTask);
        await worker.StopAsync(CancellationToken.None);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(0, await db.EmailDigests.CountAsync());
        }
    }

    [Fact]
    public async Task DigestWorker_Tick_RespectsScheduleAndGeneratesScheduledDigestOncePerDay()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "overallSummary": "Scheduled digest.",
              "items": [
                { "index": 0, "category": "personal", "urgency": 77, "summary": "Scheduled item." }
              ]
            }
            """));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Ada", "ada@uni.edu", "Scheduled mail", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        var fakeTime = new FakeTimeProvider(FixedNow);
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, fakeTime));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");

        await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(digestEnabled: true, digestFrequency: "daily", digestTime: "07:00"));

        var worker = new EmailDigestWorker(
            factory.Services.GetRequiredService<IServiceScopeFactory>(),
            factory.Services.GetRequiredService<IConfiguration>(),
            NullLogger<EmailDigestWorker>.Instance);

        await worker.RunTickAsync(CancellationToken.None);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var digest = await db.EmailDigests.SingleAsync(d => d.UserId == owner.User.Id);
            Assert.Equal("scheduled", digest.Trigger);
            Assert.Equal(new DateOnly(2026, 12, 18), digest.DateKey);
            var settings = await db.EmailSettings.SingleAsync(s => s.UserId == owner.User.Id);
            Assert.Equal(FixedNow, settings.DigestLastRunAt);
        }

        // Same day second tick: already ran today -> no additional LLM call.
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(handler.RecordedBodies);

        // Disabled schedule is never due.
        await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(digestEnabled: false, digestFrequency: "every_n_hours", digestIntervalHours: 1));
        fakeTime.Set(FixedNow.AddHours(5));
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(handler.RecordedBodies);
    }
}
