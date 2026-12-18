using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Email;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class EmailMailboxTests
{
    private const string StrongPassword = "Atrium-Email-Pass-2026!";
    private const string MailboxSecret = "app-password-super-secret-97";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakeImapConnectionService : IImapConnectionService
    {
        public ImapConnectionTestResult Result { get; set; } = new(true, null);
        public List<ImapConnectionSettings> Calls { get; } = [];

        public Task<ImapConnectionTestResult> TestConnectionAsync(
            ImapConnectionSettings settings,
            CancellationToken cancellationToken)
        {
            Calls.Add(settings);
            return Task.FromResult(Result);
        }

        public Task<ImapReadResult<IReadOnlyList<ImapEmailSummary>>> SearchMessagesAsync(
            ImapConnectionSettings settings,
            string? query,
            int limit,
            CancellationToken cancellationToken)
        {
            Calls.Add(settings);
            return Task.FromResult(new ImapReadResult<IReadOnlyList<ImapEmailSummary>>(true, [], null));
        }

        public Task<ImapReadResult<IReadOnlyList<ImapRecentMessage>>> ReadRecentMessagesAsync(
            ImapConnectionSettings settings,
            DateTimeOffset sinceUtc,
            int limit,
            CancellationToken cancellationToken)
        {
            Calls.Add(settings);
            return Task.FromResult(new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(true, [], null));
        }

        public Task<ImapReadResult<ImapEmailBody>> ReadMessageAsync(
            ImapConnectionSettings settings,
            string uid,
            CancellationToken cancellationToken)
        {
            Calls.Add(settings);
            return Task.FromResult(new ImapReadResult<ImapEmailBody>(
                false,
                null,
                "Read is not used by mailbox management tests."));
        }
    }

    private static WebApplicationFactory<Program> CreateFactory(
        TestAppFactory baseFactory,
        FakeImapConnectionService imap)
    {
        return baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IImapConnectionService>();
                services.AddSingleton<IImapConnectionService>(imap);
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

    [Fact]
    public async Task MailboxCrud_PersistsToggles_EncryptsSecret_AndNeverReturnsCredentials()
    {
        using var baseFactory = new TestAppFactory();
        var imap = new FakeImapConnectionService();
        using var factory = CreateFactory(baseFactory, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var createRes = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                "Uni Mail",
                "imap.example.edu",
                993,
                "student@example.edu",
                MailboxSecret,
                UseSsl: true,
                SummariesEnabled: true,
                SuggestionsEnabled: false));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);

        var createRaw = await createRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(MailboxSecret, createRaw, StringComparison.Ordinal);
        Assert.DoesNotContain("passwordEncrypted", createRaw, StringComparison.OrdinalIgnoreCase);

        var created = JsonSerializer.Deserialize<EmailMailboxDto>(createRaw, JsonOptions);
        Assert.NotNull(created);
        Assert.True(created.HasPassword);
        Assert.Equal("Uni Mail", created.Label);
        Assert.Equal("imap.example.edu", created.Host);
        Assert.Equal(993, created.Port);
        Assert.Equal("student@example.edu", created.Username);
        Assert.True(created.UseSsl);
        Assert.True(created.SummariesEnabled);
        Assert.False(created.SuggestionsEnabled);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var stored = await db.EmailMailboxes.SingleAsync(m => m.Id == created.Id);
            Assert.NotEqual(MailboxSecret, stored.PasswordEncrypted);
            Assert.StartsWith("v1:", stored.PasswordEncrypted, StringComparison.Ordinal);
        }

        var listRes = await client.GetAsync("/api/email/mailboxes");
        Assert.Equal(HttpStatusCode.OK, listRes.StatusCode);
        var listRaw = await listRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(MailboxSecret, listRaw, StringComparison.Ordinal);
        var listed = JsonSerializer.Deserialize<List<EmailMailboxDto>>(listRaw, JsonOptions);
        Assert.NotNull(listed);
        Assert.Single(listed);
        Assert.Equal(created.Id, listed[0].Id);
        Assert.True(listed[0].SummariesEnabled);
        Assert.False(listed[0].SuggestionsEnabled);

        // Update fields + toggles with no password: stored password is preserved.
        var updateRes = await client.PutAsJsonAsync(
            $"/api/email/mailboxes/{created.Id}",
            new UpdateEmailMailboxRequest(
                "Renamed Mail",
                "imap.new.edu",
                143,
                "student2@example.edu",
                Password: null,
                UseSsl: false,
                SummariesEnabled: false,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.OK, updateRes.StatusCode);
        var updateRaw = await updateRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(MailboxSecret, updateRaw, StringComparison.Ordinal);
        var updated = JsonSerializer.Deserialize<EmailMailboxDto>(updateRaw, JsonOptions);
        Assert.NotNull(updated);
        Assert.Equal("Renamed Mail", updated.Label);
        Assert.Equal("imap.new.edu", updated.Host);
        Assert.Equal(143, updated.Port);
        Assert.False(updated.UseSsl);
        Assert.False(updated.SummariesEnabled);
        Assert.True(updated.SuggestionsEnabled);
        Assert.True(updated.HasPassword);

        var testStoredRes = await client.PostAsync($"/api/email/mailboxes/{created.Id}/test", null);
        Assert.Equal(HttpStatusCode.OK, testStoredRes.StatusCode);
        Assert.Single(imap.Calls);
        Assert.Equal(MailboxSecret, imap.Calls[0].Password);
        Assert.Equal("imap.new.edu", imap.Calls[0].Host);
        Assert.Equal(143, imap.Calls[0].Port);
        Assert.Equal("student2@example.edu", imap.Calls[0].Username);
        Assert.False(imap.Calls[0].UseSsl);

        // Updating with a new password replaces the stored secret.
        const string rotatedSecret = "rotated-app-password-97";
        var rotateRes = await client.PutAsJsonAsync(
            $"/api/email/mailboxes/{created.Id}",
            new UpdateEmailMailboxRequest(
                "Renamed Mail",
                "imap.new.edu",
                993,
                "student2@example.edu",
                Password: rotatedSecret,
                UseSsl: true,
                SummariesEnabled: true,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.OK, rotateRes.StatusCode);
        Assert.DoesNotContain(rotatedSecret, await rotateRes.Content.ReadAsStringAsync(), StringComparison.Ordinal);

        await client.PostAsync($"/api/email/mailboxes/{created.Id}/test", null);
        Assert.Equal(2, imap.Calls.Count);
        Assert.Equal(rotatedSecret, imap.Calls[1].Password);

        var deleteRes = await client.DeleteAsync($"/api/email/mailboxes/{created.Id}");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);

        var afterDelete = await client.GetFromJsonAsync<List<EmailMailboxDto>>("/api/email/mailboxes");
        Assert.NotNull(afterDelete);
        Assert.Empty(afterDelete);

        var testDeleted = await client.PostAsync($"/api/email/mailboxes/{created.Id}/test", null);
        Assert.Equal(HttpStatusCode.NotFound, testDeleted.StatusCode);
    }

    [Fact]
    public async Task Mailboxes_AreScopedToTheirOwner_AndAnotherUserCannotSeeOrModifyThem()
    {
        using var baseFactory = new TestAppFactory();
        var imap = new FakeImapConnectionService();
        using var factory = CreateFactory(baseFactory, imap);
        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);

        var createRes = await ownerClient.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                "Owner Mail",
                "imap.example.edu",
                993,
                "owner@example.edu",
                MailboxSecret));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<EmailMailboxDto>();
        Assert.NotNull(created);

        using var memberClient = await RegisterMemberAsync(factory, ownerClient);

        var memberList = await memberClient.GetFromJsonAsync<List<EmailMailboxDto>>("/api/email/mailboxes");
        Assert.NotNull(memberList);
        Assert.Empty(memberList);

        var memberUpdate = await memberClient.PutAsJsonAsync(
            $"/api/email/mailboxes/{created.Id}",
            new UpdateEmailMailboxRequest(
                "Hijacked",
                "imap.evil.edu",
                993,
                "evil@example.edu",
                Password: "evil-password",
                UseSsl: true,
                SummariesEnabled: true,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.NotFound, memberUpdate.StatusCode);

        var memberDelete = await memberClient.DeleteAsync($"/api/email/mailboxes/{created.Id}");
        Assert.Equal(HttpStatusCode.NotFound, memberDelete.StatusCode);

        var memberTest = await memberClient.PostAsync($"/api/email/mailboxes/{created.Id}/test", null);
        Assert.Equal(HttpStatusCode.NotFound, memberTest.StatusCode);

        var memberTestStored = await memberClient.PostAsJsonAsync(
            "/api/email/mailboxes/test",
            new TestEmailMailboxConnectionRequest(
                "imap.evil.edu",
                993,
                "evil@example.edu",
                UseSsl: true,
                MailboxId: created.Id));
        Assert.Equal(HttpStatusCode.NotFound, memberTestStored.StatusCode);

        Assert.Empty(imap.Calls);

        var ownerList = await ownerClient.GetFromJsonAsync<List<EmailMailboxDto>>("/api/email/mailboxes");
        Assert.NotNull(ownerList);
        Assert.Single(ownerList);
        Assert.Equal("Owner Mail", ownerList[0].Label);
    }

    [Fact]
    public async Task TestConnection_ReportsSuccessAndFailure_WithoutStoringOrReturningPassword()
    {
        using var baseFactory = new TestAppFactory();
        var imap = new FakeImapConnectionService();
        using var factory = CreateFactory(baseFactory, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var successRes = await client.PostAsJsonAsync(
            "/api/email/mailboxes/test",
            new TestEmailMailboxConnectionRequest(
                "imap.example.edu",
                993,
                "student@example.edu",
                Password: MailboxSecret,
                UseSsl: true));
        Assert.Equal(HttpStatusCode.OK, successRes.StatusCode);
        var successRaw = await successRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain(MailboxSecret, successRaw, StringComparison.Ordinal);
        var success = JsonSerializer.Deserialize<TestEmailMailboxConnectionResponse>(successRaw, JsonOptions);
        Assert.NotNull(success);
        Assert.True(success.Success);
        Assert.Null(success.Error);
        Assert.Single(imap.Calls);
        Assert.Equal(MailboxSecret, imap.Calls[0].Password);
        Assert.Equal("imap.example.edu", imap.Calls[0].Host);

        // Connection test never creates a mailbox.
        var listAfterTest = await client.GetFromJsonAsync<List<EmailMailboxDto>>("/api/email/mailboxes");
        Assert.NotNull(listAfterTest);
        Assert.Empty(listAfterTest);

        imap.Result = new ImapConnectionTestResult(false, "Authentication failed: invalid credentials.");
        var failureRes = await client.PostAsJsonAsync(
            "/api/email/mailboxes/test",
            new TestEmailMailboxConnectionRequest(
                "imap.example.edu",
                993,
                "student@example.edu",
                Password: MailboxSecret,
                UseSsl: true));
        Assert.Equal(HttpStatusCode.OK, failureRes.StatusCode);
        var failure = await failureRes.Content.ReadFromJsonAsync<TestEmailMailboxConnectionResponse>();
        Assert.NotNull(failure);
        Assert.False(failure.Success);
        Assert.Equal("Authentication failed: invalid credentials.", failure.Error);

        var createRes = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                "Stored Mail",
                "imap.stored.edu",
                993,
                "stored@example.edu",
                MailboxSecret));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<EmailMailboxDto>();
        Assert.NotNull(created);

        imap.Result = new ImapConnectionTestResult(true, null);
        var storedTestRes = await client.PostAsJsonAsync(
            "/api/email/mailboxes/test",
            new TestEmailMailboxConnectionRequest(
                "imap.stored.edu",
                993,
                "stored@example.edu",
                Password: null,
                UseSsl: true,
                MailboxId: created.Id));
        Assert.Equal(HttpStatusCode.OK, storedTestRes.StatusCode);
        var storedTest = await storedTestRes.Content.ReadFromJsonAsync<TestEmailMailboxConnectionResponse>();
        Assert.NotNull(storedTest);
        Assert.True(storedTest.Success);
        Assert.Equal(MailboxSecret, imap.Calls[^1].Password);
    }

    [Fact]
    public async Task EmailEndpoints_RequireHumanJwt_AndRejectAgentTokensAndAnonymousRequests()
    {
        using var baseFactory = new TestAppFactory();
        var imap = new FakeImapConnectionService();
        using var factory = CreateFactory(baseFactory, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        using var anonymous = factory.CreateClient();
        var anonymousRes = await anonymous.GetAsync("/api/email/mailboxes");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousRes.StatusCode);

        var tokenRes = await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Agent", ["calendar:read"]));
        Assert.Equal(HttpStatusCode.Created, tokenRes.StatusCode);
        var token = await tokenRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(token);

        using var agentClient = factory.CreateClient();
        agentClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.Secret);
        var agentList = await agentClient.GetAsync("/api/email/mailboxes");
        Assert.Equal(HttpStatusCode.Unauthorized, agentList.StatusCode);

        var agentCreate = await agentClient.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                "Agent Mail",
                "imap.example.edu",
                993,
                "agent@example.edu",
                MailboxSecret));
        Assert.Equal(HttpStatusCode.Unauthorized, agentCreate.StatusCode);
    }

    [Fact]
    public async Task MailboxValidation_RejectsMissingOrInvalidFields()
    {
        using var baseFactory = new TestAppFactory();
        var imap = new FakeImapConnectionService();
        using var factory = CreateFactory(baseFactory, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var missingPassword = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest("Mail", "imap.example.edu", 993, "user@example.edu", "  "));
        Assert.Equal(HttpStatusCode.BadRequest, missingPassword.StatusCode);

        var badPort = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest("Mail", "imap.example.edu", 0, "user@example.edu", MailboxSecret));
        Assert.Equal(HttpStatusCode.BadRequest, badPort.StatusCode);

        var missingHost = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest("Mail", "  ", 993, "user@example.edu", MailboxSecret));
        Assert.Equal(HttpStatusCode.BadRequest, missingHost.StatusCode);

        var testWithoutPasswordOrMailbox = await client.PostAsJsonAsync(
            "/api/email/mailboxes/test",
            new TestEmailMailboxConnectionRequest("imap.example.edu", 993, "user@example.edu", Password: null));
        Assert.Equal(HttpStatusCode.BadRequest, testWithoutPasswordOrMailbox.StatusCode);
        Assert.Empty(imap.Calls);
    }
}
