using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Atrium.Api.Notifications;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class EmailDigestTriggerTests
{
    private const string StrongPassword = "Atrium-Email-Pass-2026!";
    private const string MailboxSecret = "app-password-super-secret-101";
    private const string EmailDigestTriggerType = "email_digest";
    private const string EmailDigestTargetUrl = "/#email";
    private const string EmailDigestPayloadTag = "atrium-email-digest";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly DateTimeOffset FixedNow = new(2026, 12, 18, 12, 0, 0, TimeSpan.Zero);

    private sealed class FakeTimeProvider : TimeProvider
    {
        private DateTimeOffset _now;

        public FakeTimeProvider(DateTimeOffset now) => _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Set(DateTimeOffset now) => _now = now;
    }

    private sealed class FakePushSender : IPushSender
    {
        public bool IsConfigured { get; set; } = true;

        public List<PushTarget> SentTo { get; } = [];

        public List<PushPayload> Payloads { get; } = [];

        public Task<PushSendResult> SendAsync(PushTarget target, PushPayload payload, CancellationToken ct = default)
        {
            SentTo.Add(target);
            Payloads.Add(payload);
            return Task.FromResult(new PushSendResult(PushSendOutcome.Sent));
        }
    }

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : string.Empty;
            return responder(request, body, 0);
        }
    }

    private sealed class FakeDigestImapConnectionService : IImapConnectionService
    {
        public Dictionary<string, List<ImapRecentMessage>> MessagesByHost { get; } = new(StringComparer.OrdinalIgnoreCase);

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

    private static WebApplicationFactory<Program> BuildFactory(
        TestAppFactory baseFactory,
        FakeDigestImapConnectionService imap,
        FakeOpenAiHandler? handler,
        TimeProvider timeProvider,
        FakePushSender fakePush)
    {
        return baseFactory.WithWebHostBuilder(builder =>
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

                services.RemoveAll<TimeProvider>();
                services.AddSingleton(timeProvider);
                services.RemoveAll<IPushSender>();
                services.AddSingleton<IPushSender>(fakePush);
            });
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

    private static async Task SetPreferencesAsync(
        HttpClient client,
        bool enabled = true,
        bool notifyEmailDigest = true)
    {
        var res = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest(
                Theme: "system",
                WeekStartsOn: "monday",
                TimeFormat: "24h",
                RequireAgentApproval: true,
                MorningBrief: true,
                EventReminders: true,
                EnablePushNotifications: enabled,
                NotifyEmailDigest: notifyEmailDigest));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private static async Task SubscribeAsync(HttpClient client, string suffix, string label)
    {
        var p256dh = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(65));
        var auth = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
        var res = await client.PostAsJsonAsync(
            "/api/push/subscriptions",
            new SubscribePushRequest(
                $"https://push.example.test/send/{suffix}",
                p256dh,
                auth,
                label));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
    }

    private static async Task SeedAiConfigAsync(WebApplicationFactory<Program> factory, Guid userId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = FixedNow;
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
    }

    private static async Task CreateMailboxAsync(HttpClient client, string label, string host)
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
                SummariesEnabled: true,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
    }

    private static ImapRecentMessage Message(
        string fromName,
        string fromAddress,
        string subject,
        DateTimeOffset receivedAt,
        string body = "body text") =>
        new(fromName, fromAddress, subject, receivedAt, false, body);

    private static async Task<List<Notification>> ReadNotificationsAsync(WebApplicationFactory<Program> factory)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return (await db.Notifications.AsNoTracking().ToListAsync())
            .OrderBy(n => n.CreatedAt)
            .ToList();
    }

    private static async Task<EmailDigestResult> GenerateScheduledAsync(
        WebApplicationFactory<Program> factory,
        Guid userId,
        DateOnly dateKey)
    {
        using var scope = factory.Services.CreateScope();
        var digestService = scope.ServiceProvider.GetRequiredService<EmailDigestService>();
        return await digestService.GenerateForDateAsync(
            userId,
            dateKey,
            EmailConstants.TriggerScheduled,
            CancellationToken.None);
    }

    private static async Task RunDigestWorkerTickAsync(WebApplicationFactory<Program> factory)
    {
        var worker = new EmailDigestWorker(
            factory.Services.GetRequiredService<IServiceScopeFactory>(),
            factory.Services.GetRequiredService<IConfiguration>(),
            NullLogger<EmailDigestWorker>.Instance);
        await worker.RunTickAsync(CancellationToken.None);
    }

    private static readonly string DigestModelJson = """
        {
          "overallSummary": "Two emails need attention today.",
          "items": [
            { "index": 0, "category": "personal", "urgency": 88, "summary": "Lab safety notice." },
            { "index": 1, "category": "university", "urgency": 70, "summary": "Course notice." }
          ]
        }
        """;

    [Fact]
    public async Task ScheduledDigest_WithItems_NotifiesOncePerDigest()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion(DigestModelJson));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
            Message("Registrar", "registrar@uni.edu", "Course notice", new DateTimeOffset(2026, 12, 18, 9, 0, 0, TimeSpan.Zero)),
        ];
        var fakePush = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, imap, handler, new FakeTimeProvider(FixedNow), fakePush);
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: true);
        await SubscribeAsync(client, "laptop", "Laptop");
        await SubscribeAsync(client, "phone", "Phone");

        await client.PutAsJsonAsync(
            "/api/email/settings",
            new UpdateEmailSettingsRequest(
                new EmailScheduleDto(true, EmailConstants.FrequencyDaily, 6, "07:00"),
                new EmailScheduleDto(false, EmailConstants.FrequencyDaily, 6, "07:00"),
                new EmailImportanceDto(1, ["newsletter", "social", "ad", "security", "notification"])));

        await RunDigestWorkerTickAsync(factory);

        var notifications = await ReadNotificationsAsync(factory);
        var notification = Assert.Single(notifications);
        Guid digestId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var digest = await db.EmailDigests.SingleAsync(d => d.UserId == owner.User.Id);
            digestId = digest.Id;
            Assert.Equal(EmailConstants.TriggerScheduled, digest.Trigger);
        }

        Assert.Equal(owner.User.Id, notification.UserId);
        Assert.Equal(EmailDigestTriggerType, notification.TriggerType);
        Assert.Equal($"email_digest:{digestId}", notification.DedupKey);
        Assert.Equal("Email digest", notification.Title);
        Assert.Equal("2 new items in your email digest for 2026-12-18.", notification.Body);
        Assert.Equal(EmailDigestTargetUrl, notification.TargetUrl);
        Assert.Equal(NotificationDeliveryStates.Sent, notification.DeliveryState);
        Assert.Equal(FixedNow, notification.CreatedAt);

        Assert.Equal(2, fakePush.SentTo.Count);
        Assert.Equal(
            ["laptop", "phone"],
            fakePush.SentTo.Select(t => t.Endpoint.Split('/')[^1]).OrderBy(x => x, StringComparer.Ordinal).ToArray());
        Assert.Equal(2, fakePush.Payloads.Count);
        Assert.All(fakePush.Payloads, p =>
        {
            Assert.Equal(notification.Title, p.Title);
            Assert.Equal(notification.Body, p.Body);
            Assert.Equal(EmailDigestTargetUrl, p.Url);
            Assert.Equal(EmailDigestPayloadTag, p.Tag);
        });

        // A second scheduled generation for the same date overwrites the same digest
        // row (same id) and must not push again.
        var againResult = await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18));
        Assert.True(againResult.Success);
        Assert.NotNull(againResult.Digest);
        Assert.Equal(digestId, againResult.Digest.Id);

        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(2, fakePush.SentTo.Count);
    }

    [Fact]
    public async Task ManualDigest_WithItems_NeverPushes()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion(DigestModelJson));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
            Message("Registrar", "registrar@uni.edu", "Course notice", new DateTimeOffset(2026, 12, 18, 9, 0, 0, TimeSpan.Zero)),
        ];
        var fakePush = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, imap, handler, new FakeTimeProvider(FixedNow), fakePush);
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: true);
        await SubscribeAsync(client, "laptop", "Laptop");

        var runRes = await client.PostAsJsonAsync(
            "/api/email/digests/run",
            new RunEmailDigestRequest("2026-12-18"));
        Assert.Equal(HttpStatusCode.OK, runRes.StatusCode);
        var digest = await runRes.Content.ReadFromJsonAsync<EmailDigestDto>();
        Assert.NotNull(digest);
        Assert.Equal(EmailConstants.TriggerManual, digest.Trigger);
        Assert.Equal(2, digest.ItemCount);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fakePush.SentTo);
        Assert.Empty(fakePush.Payloads);
    }

    [Fact]
    public async Task ScheduledDigest_WithEmptyItems_IsSilent()
    {
        var fakePush = new FakePushSender();
        var imap = new FakeDigestImapConnectionService();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, imap, null, new FakeTimeProvider(FixedNow), fakePush);
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: true);
        await SubscribeAsync(client, "laptop", "Laptop");

        var result = await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18));
        Assert.True(result.Success);
        Assert.NotNull(result.Digest);
        Assert.Equal(0, result.Digest.ItemCount);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fakePush.SentTo);
        Assert.Empty(fakePush.Payloads);
    }

    [Fact]
    public async Task ScheduledDigest_RespectsMasterAndCategoryToggles()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion(DigestModelJson));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
            Message("Registrar", "registrar@uni.edu", "Course notice", new DateTimeOffset(2026, 12, 18, 9, 0, 0, TimeSpan.Zero)),
        ];
        var fakePush = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, imap, handler, new FakeTimeProvider(FixedNow), fakePush);
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        await SubscribeAsync(client, "laptop", "Laptop");

        await SetPreferencesAsync(client, enabled: false, notifyEmailDigest: true);
        Assert.True((await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18))).Success);
        Assert.Empty(await ReadNotificationsAsync(factory));

        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: false);
        Assert.True((await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18))).Success);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fakePush.SentTo);

        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: true);
        Assert.True((await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18))).Success);
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fakePush.SentTo);
    }

    [Fact]
    public async Task ScheduledDigest_UnconfiguredPushSender_IsSilent()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion(DigestModelJson));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        var fakePush = new FakePushSender { IsConfigured = false };
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, imap, handler, new FakeTimeProvider(FixedNow), fakePush);
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: true);
        await SubscribeAsync(client, "laptop", "Laptop");

        var result = await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18));
        Assert.True(result.Success);
        Assert.NotNull(result.Digest);
        Assert.Equal(1, result.Digest.ItemCount);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fakePush.SentTo);
    }

    [Fact]
    public async Task ScheduledDigest_WithoutSubscriptions_IsSilent()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion(DigestModelJson));
        var imap = new FakeDigestImapConnectionService();
        imap.MessagesByHost["imap.summaries.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Lab safety update", new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero)),
        ];
        var fakePush = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, imap, handler, new FakeTimeProvider(FixedNow), fakePush);
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.summaries.edu");
        await SetPreferencesAsync(client, enabled: true, notifyEmailDigest: true);

        var result = await GenerateScheduledAsync(factory, owner.User.Id, new DateOnly(2026, 12, 18));
        Assert.True(result.Success);
        Assert.NotNull(result.Digest);
        Assert.Equal(1, result.Digest.ItemCount);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fakePush.SentTo);
    }
}
