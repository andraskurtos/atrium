using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Notifications;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using WebPush;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class PushDeliveryTests
{
    private const string OwnerPassword = "Atrium-Push-Owner-2026!";
    private const string MemberPassword = "Atrium-Push-Member-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakePushSender : IPushSender
    {
        public bool IsConfigured { get; set; } = true;
        public Func<PushTarget, PushSendResult> Responder { get; set; } = _ => new PushSendResult(PushSendOutcome.Sent);
        public List<PushTarget> SentTo { get; } = [];
        public List<PushPayload> Payloads { get; } = [];

        public Task<PushSendResult> SendAsync(PushTarget target, PushPayload payload, CancellationToken ct = default)
        {
            SentTo.Add(target);
            Payloads.Add(payload);
            return Task.FromResult(Responder(target));
        }
    }

    private sealed class FakeHttpMessageHandler(HttpStatusCode statusCode) : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(new HttpResponseMessage(statusCode));
        }
    }

    private sealed class StubHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private const string TestVapidSubject = "mailto:test@atrium.local";

    private static VapidDetails GenerateVapid()
    {
        var keys = VapidHelper.GenerateVapidKeys();
        keys.Subject = TestVapidSubject;
        return keys;
    }

    private static string ValidP256dh() => GenerateVapid().PublicKey;

    private static string ValidAuth() => WebEncoders.Base64UrlEncode(RandomNumberGeneratorBytes(16));

    private static byte[] RandomNumberGeneratorBytes(int count)
    {
        var bytes = new byte[count];
        System.Security.Cryptography.RandomNumberGenerator.Fill(bytes);
        return bytes;
    }

    private static SubscribePushRequest NewSubscription(string endpointSuffix, string label) => new(
        $"https://push.example.test/send/{endpointSuffix}",
        ValidP256dh(),
        ValidAuth(),
        label);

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
            new RegisterWithInviteRequest(invite.Code, "partner", "partner@atrium.local", "Partner", MemberPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return memberClient;
    }

    private static WebApplicationFactory<Program> ConfigureVapid(
        TestAppFactory baseFactory,
        VapidDetails vapid,
        Action<IServiceCollection>? configureServices = null)
    {
        return baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Atrium:Push:VapidPublicKey", vapid.PublicKey);
            builder.UseSetting("Atrium:Push:VapidPrivateKey", vapid.PrivateKey);
            builder.UseSetting("Atrium:Push:VapidSubject", vapid.Subject);
            if (configureServices is not null)
            {
                builder.ConfigureServices(configureServices);
            }
        });
    }

    [Fact]
    public async Task PublicKey_Endpoint_RequiresHumanJwt_AndNeverExposesPrivateKey()
    {
        var vapid = GenerateVapid();
        using var baseFactory = new TestAppFactory();
        using var factory = ConfigureVapid(baseFactory, vapid);

        using var anonymous = factory.CreateClient();
        var anonRes = await anonymous.GetAsync("/api/push/public-key");
        Assert.Equal(HttpStatusCode.Unauthorized, anonRes.StatusCode);

        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var res = await client.GetAsync("/api/push/public-key");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadAsStringAsync();
        Assert.DoesNotContain(vapid.PrivateKey, body, StringComparison.Ordinal);
        var payload = JsonSerializer.Deserialize<PushPublicKeyDto>(body, JsonOptions);
        Assert.NotNull(payload);
        Assert.True(payload.Enabled);
        Assert.Equal(vapid.PublicKey, payload.PublicKey);

        // PAT (agent) credentials must not reach human-only push endpoints.
        var tokenRes = await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Claude MCP", ["calendar:read"]));
        Assert.Equal(HttpStatusCode.Created, tokenRes.StatusCode);
        var token = await tokenRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(token);

        using var patClient = factory.CreateClient();
        patClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.Secret);
        var patRes = await patClient.GetAsync("/api/push/public-key");
        Assert.Equal(HttpStatusCode.Unauthorized, patRes.StatusCode);
    }

    [Fact]
    public async Task PublicKey_Endpoint_ReportsDisabled_WhenVapidKeysAreUnset()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var res = await client.GetAsync("/api/push/public-key");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var payload = await res.Content.ReadFromJsonAsync<PushPublicKeyDto>(JsonOptions);
        Assert.NotNull(payload);
        Assert.False(payload.Enabled);
        Assert.Null(payload.PublicKey);
    }

    [Fact]
    public async Task SubscriptionEndpoints_AreUserScoped_AndSupportMultipleDevices()
    {
        var vapid = GenerateVapid();
        using var baseFactory = new TestAppFactory();
        using var factory = ConfigureVapid(baseFactory, vapid);
        using var owner = factory.CreateClient();
        await SetupOwnerAsync(owner);
        using var member = await RegisterMemberAsync(factory, owner);

        var first = await owner.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("owner-device-1", "Laptop"));
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        var firstSub = await first.Content.ReadFromJsonAsync<PushSubscriptionDto>(JsonOptions);
        Assert.NotNull(firstSub);
        Assert.Equal("Laptop", firstSub.DeviceLabel);

        var second = await owner.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("owner-device-2", "iPhone"));
        Assert.Equal(HttpStatusCode.Created, second.StatusCode);
        var secondSub = await second.Content.ReadFromJsonAsync<PushSubscriptionDto>(JsonOptions);
        Assert.NotNull(secondSub);
        Assert.NotEqual(firstSub.Id, secondSub.Id);

        // Re-registering the same endpoint updates the existing device instead of duplicating it.
        var updated = await owner.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("owner-device-1", "Work Laptop"));
        Assert.Equal(HttpStatusCode.Created, updated.StatusCode);
        var updatedSub = await updated.Content.ReadFromJsonAsync<PushSubscriptionDto>(JsonOptions);
        Assert.NotNull(updatedSub);
        Assert.Equal(firstSub.Id, updatedSub.Id);
        Assert.Equal("Work Laptop", updatedSub.DeviceLabel);

        var ownerListRes = await owner.GetAsync("/api/push/subscriptions");
        Assert.Equal(HttpStatusCode.OK, ownerListRes.StatusCode);
        var ownerList = await ownerListRes.Content.ReadFromJsonAsync<List<PushSubscriptionDto>>(JsonOptions);
        Assert.NotNull(ownerList);
        Assert.Equal(2, ownerList.Count);
        Assert.Contains(ownerList, s => s.Id == firstSub.Id && s.DeviceLabel == "Work Laptop");
        Assert.Contains(ownerList, s => s.Id == secondSub.Id && s.DeviceLabel == "iPhone");

        // Another user sees an empty list and cannot delete the owner's subscription.
        var memberListRes = await member.GetAsync("/api/push/subscriptions");
        Assert.Equal(HttpStatusCode.OK, memberListRes.StatusCode);
        var memberList = await memberListRes.Content.ReadFromJsonAsync<List<PushSubscriptionDto>>(JsonOptions);
        Assert.NotNull(memberList);
        Assert.Empty(memberList);

        var crossUserDelete = await member.DeleteAsync($"/api/push/subscriptions/{firstSub.Id}");
        Assert.Equal(HttpStatusCode.NotFound, crossUserDelete.StatusCode);

        var memberSubRes = await member.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("member-device", "Tablet"));
        Assert.Equal(HttpStatusCode.Created, memberSubRes.StatusCode);

        var ownerDelete = await owner.DeleteAsync($"/api/push/subscriptions/{secondSub.Id}");
        Assert.Equal(HttpStatusCode.NoContent, ownerDelete.StatusCode);
        var ownerListAfter = await owner.GetFromJsonAsync<List<PushSubscriptionDto>>("/api/push/subscriptions", JsonOptions);
        Assert.NotNull(ownerListAfter);
        Assert.Single(ownerListAfter);
        Assert.Equal(firstSub.Id, ownerListAfter[0].Id);

        var deleteAgain = await owner.DeleteAsync($"/api/push/subscriptions/{secondSub.Id}");
        Assert.Equal(HttpStatusCode.NotFound, deleteAgain.StatusCode);

        // Invalid subscriptions are rejected.
        var invalidEndpoint = await owner.PostAsJsonAsync(
            "/api/push/subscriptions",
            new SubscribePushRequest("http://push.example.test/insecure", ValidP256dh(), ValidAuth(), "Bad"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidEndpoint.StatusCode);

        var missingKeys = await owner.PostAsJsonAsync(
            "/api/push/subscriptions",
            new SubscribePushRequest("https://push.example.test/missing-keys", string.Empty, string.Empty, "Bad"));
        Assert.Equal(HttpStatusCode.BadRequest, missingKeys.StatusCode);

        var malformedKeys = await owner.PostAsJsonAsync(
            "/api/push/subscriptions",
            new SubscribePushRequest("https://push.example.test/malformed-keys", "not-a-key", "not-an-auth", "Bad"));
        Assert.Equal(HttpStatusCode.BadRequest, malformedKeys.StatusCode);
    }

    [Fact]
    public async Task TestPush_SendsToEachDevice_AndRemovesDeadSubscriptions()
    {
        var vapid = GenerateVapid();
        var fake = new FakePushSender
        {
            Responder = target => target.Endpoint.EndsWith("/dead-gone", StringComparison.Ordinal)
                ? new PushSendResult(PushSendOutcome.Gone, 410)
                : target.Endpoint.EndsWith("/dead-404", StringComparison.Ordinal)
                    ? new PushSendResult(PushSendOutcome.NotFound, 404)
                    : new PushSendResult(PushSendOutcome.Sent),
        };

        using var baseFactory = new TestAppFactory();
        using var factory = ConfigureVapid(baseFactory, vapid, services =>
        {
            services.RemoveAll<IPushSender>();
            services.AddSingleton<IPushSender>(fake);
        });
        using var owner = factory.CreateClient();
        await SetupOwnerAsync(owner);
        using var member = await RegisterMemberAsync(factory, owner);

        foreach (var suffix in new[] { "alive", "dead-gone", "dead-404" })
        {
            var res = await owner.PostAsJsonAsync("/api/push/subscriptions", NewSubscription(suffix, suffix));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        }

        var memberSub = await member.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("member-alive", "Member"));
        Assert.Equal(HttpStatusCode.Created, memberSub.StatusCode);

        var testRes = await owner.PostAsync("/api/push/test", null);
        Assert.Equal(HttpStatusCode.OK, testRes.StatusCode);
        var result = await testRes.Content.ReadFromJsonAsync<TestPushResponseDto>(JsonOptions);
        Assert.NotNull(result);
        Assert.True(result.Enabled);
        Assert.Equal(3, result.SubscriptionCount);
        Assert.Equal(1, result.Sent);
        Assert.Equal(2, result.Removed);
        Assert.Equal(0, result.Failed);

        Assert.Equal(3, fake.SentTo.Count);
        Assert.All(fake.SentTo, t => Assert.StartsWith("https://push.example.test/send/", t.Endpoint, StringComparison.Ordinal));
        Assert.DoesNotContain(fake.SentTo, t => t.Endpoint.Contains("member-alive", StringComparison.Ordinal));

        var remaining = await owner.GetFromJsonAsync<List<PushSubscriptionDto>>("/api/push/subscriptions", JsonOptions);
        Assert.NotNull(remaining);
        Assert.Single(remaining);
        Assert.Equal("alive", remaining[0].DeviceLabel);

        // A failed (non-dead) delivery must not delete the subscription.
        var failing = new FakePushSender { Responder = _ => new PushSendResult(PushSendOutcome.Failed, 500) };
        using var baseFactory2 = new TestAppFactory();
        using var factory2 = ConfigureVapid(baseFactory2, vapid, services =>
        {
            services.RemoveAll<IPushSender>();
            services.AddSingleton<IPushSender>(failing);
        });
        using var owner2 = factory2.CreateClient();
        await SetupOwnerAsync(owner2);
        var subRes = await owner2.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("flaky", "Flaky"));
        Assert.Equal(HttpStatusCode.Created, subRes.StatusCode);

        var failedRes = await owner2.PostAsync("/api/push/test", null);
        Assert.Equal(HttpStatusCode.OK, failedRes.StatusCode);
        var failedResult = await failedRes.Content.ReadFromJsonAsync<TestPushResponseDto>(JsonOptions);
        Assert.NotNull(failedResult);
        Assert.Equal(1, failedResult.Failed);
        Assert.Equal(0, failedResult.Removed);
        var stillThere = await owner2.GetFromJsonAsync<List<PushSubscriptionDto>>("/api/push/subscriptions", JsonOptions);
        Assert.NotNull(stillThere);
        Assert.Single(stillThere);
    }

    [Fact]
    public async Task TestPush_WhenPushUnconfigured_ReportsDisabledAndSendsNothing()
    {
        var fake = new FakePushSender { IsConfigured = false };
        using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IPushSender>();
                services.AddSingleton<IPushSender>(fake);
            });
        });
        using var owner = factory.CreateClient();
        await SetupOwnerAsync(owner);

        var subRes = await owner.PostAsJsonAsync("/api/push/subscriptions", NewSubscription("device", "Device"));
        Assert.Equal(HttpStatusCode.Created, subRes.StatusCode);

        var testRes = await owner.PostAsync("/api/push/test", null);
        Assert.Equal(HttpStatusCode.OK, testRes.StatusCode);
        var result = await testRes.Content.ReadFromJsonAsync<TestPushResponseDto>(JsonOptions);
        Assert.NotNull(result);
        Assert.False(result.Enabled);
        Assert.Equal(1, result.SubscriptionCount);
        Assert.Equal(0, result.Sent);
        Assert.Equal(0, result.Removed);
        Assert.Empty(fake.SentTo);

        var list = await owner.GetFromJsonAsync<List<PushSubscriptionDto>>("/api/push/subscriptions", JsonOptions);
        Assert.NotNull(list);
        Assert.Single(list);
    }

    [Fact]
    public async Task WebPushSender_MapsPushServiceResponsesToOutcomes()
    {
        var vapid = GenerateVapid();
        var options = Options.Create(new PushOptions
        {
            VapidPublicKey = vapid.PublicKey,
            VapidPrivateKey = vapid.PrivateKey,
            VapidSubject = vapid.Subject,
        });
        var target = new PushTarget(
            "https://push.example.test/send/device",
            ValidP256dh(),
            ValidAuth());
        var payload = new PushPayload("Title", "Body", "/#account", "tag-1");

        async Task<(PushSendOutcome Outcome, int Calls)> SendWithStatus(HttpStatusCode status)
        {
            var handler = new FakeHttpMessageHandler(status);
            var sender = new WebPushSender(options, new StubHttpClientFactory(handler));
            var result = await sender.SendAsync(target, payload);
            return (result.Outcome, handler.Calls);
        }

        var sent = await SendWithStatus(HttpStatusCode.Created);
        Assert.Equal((PushSendOutcome.Sent, 1), sent);
        var gone = await SendWithStatus(HttpStatusCode.Gone);
        Assert.Equal((PushSendOutcome.Gone, 1), gone);
        var notFound = await SendWithStatus(HttpStatusCode.NotFound);
        Assert.Equal((PushSendOutcome.NotFound, 1), notFound);
        var failed = await SendWithStatus(HttpStatusCode.InternalServerError);
        Assert.Equal((PushSendOutcome.Failed, 1), failed);

        var unconfigured = new WebPushSender(
            Options.Create(new PushOptions()),
            new StubHttpClientFactory(new FakeHttpMessageHandler(HttpStatusCode.Created)));
        Assert.False(unconfigured.IsConfigured);
        Assert.True(new WebPushSender(options, new StubHttpClientFactory(new FakeHttpMessageHandler(HttpStatusCode.Created))).IsConfigured);
        Assert.Equal("mailto:admin@atrium.local", new PushOptions().VapidSubject);
    }
}
