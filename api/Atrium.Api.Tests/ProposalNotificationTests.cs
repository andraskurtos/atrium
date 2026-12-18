using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Notifications;
using Atrium.Api.Proposals;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class ProposalNotificationTests
{
    private const string OwnerPassword = "Atrium-Push-Owner-2026!";
    private const string ProposalTriggerType = "proposal";
    private const string ProposalTargetUrl = "/";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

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

    private static WebApplicationFactory<Program> BuildFactory(
        TestAppFactory baseFactory,
        FakePushSender fake)
    {
        return baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IPushSender>();
                services.AddSingleton<IPushSender>(fake);
            });
        });
    }

    private static async Task<Guid> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session.User.Id;
    }

    private static async Task SetPreferencesAsync(
        HttpClient client,
        bool enabled,
        bool notifyProposals)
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
                NotifyProposals: notifyProposals));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private static async Task<PushSubscriptionDto> SubscribeAsync(
        HttpClient client,
        string suffix,
        string label)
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
        var dto = await res.Content.ReadFromJsonAsync<PushSubscriptionDto>(JsonOptions);
        Assert.NotNull(dto);
        return dto;
    }

    private static async Task<AgentProposalDto> CreateCalendarProposalAsync(
        WebApplicationFactory<Program> factory,
        Guid userId,
        string subject = "Algorithms midterm moved")
    {
        using var scope = factory.Services.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<ProposalService>();
        return await service.CreateProposalAsync(
            userId,
            new CreateProposalInput(
                "email",
                null,
                "prof@example.edu",
                subject,
                "Room changed to 204",
                ProposalConstants.TargetCalendarEvent,
                null,
                [
                    new ProposalChangeDto("Title", null, "Algorithms Midterm"),
                    new ProposalChangeDto("StartAt", null, "2026-12-22T14:00:00Z"),
                ]),
            CancellationToken.None);
    }

    private static async Task<List<Notification>> ReadNotificationsAsync(
        WebApplicationFactory<Program> factory)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return (await db.Notifications
                .AsNoTracking()
                .ToListAsync())
            .OrderBy(n => n.CreatedAt)
            .ThenBy(n => n.Id)
            .ToList();
    }

    [Fact]
    public async Task CreatingPendingProposal_NotifiesOnce_WithProposalPayload()
    {
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled: true, notifyProposals: true);
        await SubscribeAsync(client, "laptop", "Laptop");

        var proposal = await CreateCalendarProposalAsync(factory, userId);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(userId, notification.UserId);
        Assert.Equal(ProposalTriggerType, notification.TriggerType);
        Assert.Equal($"proposal:{proposal.Id}", notification.DedupKey);
        Assert.Equal("New proposal to review", notification.Title);
        Assert.Contains("calendar event", notification.Body, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Algorithms midterm moved", notification.Body, StringComparison.Ordinal);
        Assert.Equal(ProposalTargetUrl, notification.TargetUrl);
        Assert.Equal(NotificationDeliveryStates.Sent, notification.DeliveryState);

        var payload = Assert.Single(fake.Payloads);
        Assert.Equal(notification.Title, payload.Title);
        Assert.Equal(notification.Body, payload.Body);
        Assert.Equal(ProposalTargetUrl, payload.Url);
        Assert.Equal(notification.DedupKey, payload.Tag);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task SeparateProposals_EachGetDistinctDedupKey_AndNotifyOnce()
    {
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled: true, notifyProposals: true);
        await SubscribeAsync(client, "phone", "Phone");

        var first = await CreateCalendarProposalAsync(factory, userId, "First subject");
        var second = await CreateCalendarProposalAsync(factory, userId, "Second subject");

        var notifications = await ReadNotificationsAsync(factory);
        Assert.Equal(2, notifications.Count);
        Assert.Contains(notifications, n => n.DedupKey == $"proposal:{first.Id}");
        Assert.Contains(notifications, n => n.DedupKey == $"proposal:{second.Id}");
        Assert.Equal(2, fake.SentTo.Count);
        // Two proposals in the same instant must not collapse under a shared tag.
        var tags = fake.Payloads.Select(p => p.Tag).ToList();
        Assert.Equal(2, tags.Distinct(StringComparer.Ordinal).Count());
        Assert.Contains($"proposal:{first.Id}", tags);
        Assert.Contains($"proposal:{second.Id}", tags);
    }

    [Fact]
    public async Task ApprovingAndRejectingProposal_DoNotNotify()
    {
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled: true, notifyProposals: true);
        await SubscribeAsync(client, "device", "Device");

        var approvedProposal = await CreateCalendarProposalAsync(factory, userId, "Approve me");
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);

        var approveRes = await client.PostAsync($"/api/proposals/{approvedProposal.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);

        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);

        var rejectedProposal = await CreateCalendarProposalAsync(factory, userId, "Reject me");
        Assert.Equal(2, (await ReadNotificationsAsync(factory)).Count);
        Assert.Equal(2, fake.SentTo.Count);

        var rejectRes = await client.PostAsync($"/api/proposals/{rejectedProposal.Id}/reject", null);
        Assert.Equal(HttpStatusCode.OK, rejectRes.StatusCode);

        Assert.Equal(2, (await ReadNotificationsAsync(factory)).Count);
        Assert.Equal(2, fake.SentTo.Count);
    }

    [Theory]
    [InlineData(false, true)]
    [InlineData(true, false)]
    public async Task DisabledPushPreference_ProducesNoNotificationAndNoPush(
        bool enabled,
        bool notifyProposals)
    {
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled, notifyProposals);
        await SubscribeAsync(client, "device", "Device");

        var proposal = await CreateCalendarProposalAsync(factory, userId);

        Assert.NotEqual(Guid.Empty, proposal.Id);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task UnconfiguredPushSender_ProducesNoNotificationAndNoPush()
    {
        var fake = new FakePushSender { IsConfigured = false };
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled: true, notifyProposals: true);
        await SubscribeAsync(client, "device", "Device");

        var proposal = await CreateCalendarProposalAsync(factory, userId);

        Assert.NotEqual(Guid.Empty, proposal.Id);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task NoPushSubscriptions_ProducesNoNotificationAndNoPush()
    {
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled: true, notifyProposals: true);

        var proposal = await CreateCalendarProposalAsync(factory, userId);

        Assert.NotEqual(Guid.Empty, proposal.Id);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task FailedProposalCreation_ProducesNoNotificationAndNoPush()
    {
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, fake);
        using var client = factory.CreateClient();
        var userId = await SetupOwnerAsync(client);
        await SetPreferencesAsync(client, enabled: true, notifyProposals: true);
        await SubscribeAsync(client, "device", "Device");

        using (var scope = factory.Services.CreateScope())
        {
            var service = scope.ServiceProvider.GetRequiredService<ProposalService>();
            await Assert.ThrowsAsync<ProposalValidationException>(() =>
                service.CreateProposalAsync(
                    userId,
                    new CreateProposalInput(
                        "chat",
                        null,
                        null,
                        null,
                        null,
                        ProposalConstants.TargetCalendarEvent,
                        null,
                        []),
                    CancellationToken.None));
        }

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }
}
