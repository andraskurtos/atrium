using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class NativeAuthTests
{
    private const string StrongPassword = "Atrium-Owner-Pass-2026!";
    private const string AllowedOrigin = "tauri://localhost";

    [Fact]
    public async Task NativeLogin_ReturnsAccessAndRefreshTokensInBody_WithNoCookie()
    {
        using var factory = new TestAppFactory();
        using var client = CreateCookieLessClient(factory);
        await SetupOwnerAsync(client);

        var response = await client.PostAsJsonAsync(
            "/api/auth/native/login",
            new LoginRequest("andras", StrongPassword));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False(response.Headers.TryGetValues("Set-Cookie", out _));
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = doc.RootElement;
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("accessToken").GetString()));
        Assert.True(root.GetProperty("expiresAt").GetDateTimeOffset() > DateTimeOffset.UtcNow);
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("refreshToken").GetString()));
        Assert.True(root.GetProperty("refreshTokenExpiresAt").GetDateTimeOffset() > DateTimeOffset.UtcNow);
        Assert.Equal("andras", root.GetProperty("user").GetProperty("username").GetString());
        Assert.Equal("system", root.GetProperty("preferences").GetProperty("theme").GetString());
    }

    [Fact]
    public async Task NativeLogin_RejectsInvalidCredentials_With401AndNoCookie()
    {
        using var factory = new TestAppFactory();
        using var client = CreateCookieLessClient(factory);
        await SetupOwnerAsync(client);

        var response = await client.PostAsJsonAsync(
            "/api/auth/native/login",
            new LoginRequest("andras", "WrongPassword123!"));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.False(response.Headers.TryGetValues("Set-Cookie", out _));
    }

    [Fact]
    public async Task NativeRefresh_RotatesToken_AndReuseRevokesFamily()
    {
        using var factory = new TestAppFactory();
        using var client = CreateCookieLessClient(factory);
        await SetupOwnerAsync(client);

        var login = await NativeLoginAsync(client);
        var token1 = login.RefreshToken;

        var refresh1 = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = token1 });
        Assert.Equal(HttpStatusCode.OK, refresh1.StatusCode);
        Assert.False(refresh1.Headers.TryGetValues("Set-Cookie", out _));
        using var refreshDoc = JsonDocument.Parse(await refresh1.Content.ReadAsStringAsync());
        var accessToken = refreshDoc.RootElement.GetProperty("accessToken").GetString();
        var token2 = refreshDoc.RootElement.GetProperty("refreshToken").GetString();
        Assert.False(string.IsNullOrWhiteSpace(accessToken));
        Assert.False(string.IsNullOrWhiteSpace(token2));
        Assert.NotEqual(token1, token2);

        // The fresh access token works as a normal bearer token.
        using (var meRequest = new HttpRequestMessage(HttpMethod.Get, "/api/account/me"))
        {
            meRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            var meResponse = await client.SendAsync(meRequest);
            Assert.Equal(HttpStatusCode.OK, meResponse.StatusCode);
        }

        // Replaying the rotated token revokes the whole family.
        var reuse = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = token1 });
        Assert.Equal(HttpStatusCode.Unauthorized, reuse.StatusCode);

        var afterReuse = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = token2 });
        Assert.Equal(HttpStatusCode.Unauthorized, afterReuse.StatusCode);
    }

    [Fact]
    public async Task NativeRefresh_RejectsMissingOrUnknownToken_With401()
    {
        using var factory = new TestAppFactory();
        using var client = CreateCookieLessClient(factory);

        var missing = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = "" });
        Assert.Equal(HttpStatusCode.Unauthorized, missing.StatusCode);

        var unknown = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = "not-a-real-token" });
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.False(unknown.Headers.TryGetValues("Set-Cookie", out _));
    }

    [Fact]
    public async Task NativeRefresh_EnforcesSlidingExpiry()
    {
        using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.UseSetting("Atrium:Auth:RefreshSlidingDays", "0"));
        using var client = CreateCookieLessClient(factory);
        await SetupOwnerAsync(client);

        var login = await NativeLoginAsync(client);
        var refresh = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = login.RefreshToken });

        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
    }

    [Fact]
    public async Task NativeRefresh_EnforcesAbsoluteFamilyExpiry()
    {
        using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.UseSetting("Atrium:Auth:RefreshAbsoluteDays", "0"));
        using var client = CreateCookieLessClient(factory);
        await SetupOwnerAsync(client);

        var login = await NativeLoginAsync(client);
        var refresh = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = login.RefreshToken });
        Assert.Equal(HttpStatusCode.OK, refresh.StatusCode);

        using var refreshDoc = JsonDocument.Parse(await refresh.Content.ReadAsStringAsync());
        var token2 = refreshDoc.RootElement.GetProperty("refreshToken").GetString();
        Assert.NotNull(token2);

        // The ABSOLUTE family cap has already elapsed, so the rotated token cannot be used.
        var secondRefresh = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = token2 });
        Assert.Equal(HttpStatusCode.Unauthorized, secondRefresh.StatusCode);
    }

    [Fact]
    public async Task NativeLogout_WithBodyRefreshToken_InvalidatesSession()
    {
        using var factory = new TestAppFactory();
        using var client = CreateCookieLessClient(factory);
        await SetupOwnerAsync(client);

        var login = await NativeLoginAsync(client);

        var logout = await client.PostAsJsonAsync(
            "/api/auth/native/logout",
            new { refreshToken = login.RefreshToken });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.False(logout.Headers.TryGetValues("Set-Cookie", out _));

        var refresh = await client.PostAsJsonAsync(
            "/api/auth/native/refresh",
            new { refreshToken = login.RefreshToken });
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
    }

    [Fact]
    public async Task Cors_WithNoAllowedOrigins_EmitsNoCorsHeaders()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();

        using var simple = new HttpRequestMessage(HttpMethod.Get, "/api/auth/status");
        simple.Headers.Add("Origin", AllowedOrigin);
        var simpleResponse = await client.SendAsync(simple);
        Assert.False(simpleResponse.Headers.Contains("Access-Control-Allow-Origin"));

        using var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/auth/native/login");
        preflight.Headers.Add("Origin", AllowedOrigin);
        preflight.Headers.Add("Access-Control-Request-Method", "POST");
        preflight.Headers.Add("Access-Control-Request-Headers", "authorization, content-type");
        var preflightResponse = await client.SendAsync(preflight);
        Assert.False(preflightResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Cors_AllowlistedOrigin_ReceivesHeadersWithoutCredentials()
    {
        using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.UseSetting("Atrium:Cors:AllowedOrigins:0", AllowedOrigin));
        using var client = factory.CreateClient();

        using var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/auth/native/login");
        preflight.Headers.Add("Origin", AllowedOrigin);
        preflight.Headers.Add("Access-Control-Request-Method", "POST");
        preflight.Headers.Add("Access-Control-Request-Headers", "authorization, content-type");
        var preflightResponse = await client.SendAsync(preflight);

        Assert.Equal(AllowedOrigin, Assert.Single(preflightResponse.Headers.GetValues("Access-Control-Allow-Origin")));
        Assert.False(preflightResponse.Headers.Contains("Access-Control-Allow-Credentials"));
        var allowedHeaders = string.Join(",", preflightResponse.Headers.GetValues("Access-Control-Allow-Headers"));
        Assert.Contains("authorization", allowedHeaders, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("content-type", allowedHeaders, StringComparison.OrdinalIgnoreCase);

        using var simple = new HttpRequestMessage(HttpMethod.Get, "/api/auth/status");
        simple.Headers.Add("Origin", AllowedOrigin);
        var simpleResponse = await client.SendAsync(simple);
        Assert.Equal(AllowedOrigin, Assert.Single(simpleResponse.Headers.GetValues("Access-Control-Allow-Origin")));
        Assert.False(simpleResponse.Headers.Contains("Access-Control-Allow-Credentials"));

        using var unlisted = new HttpRequestMessage(HttpMethod.Get, "/api/auth/status");
        unlisted.Headers.Add("Origin", "https://evil.example");
        var unlistedResponse = await client.SendAsync(unlisted);
        Assert.False(unlistedResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Cors_SingleUnderscoreEnvVar_IsHonoredAsAllowlist()
    {
        var previous = Environment.GetEnvironmentVariable("ATRIUM_CORS_ALLOWED_ORIGINS");
        try
        {
            Environment.SetEnvironmentVariable(
                "ATRIUM_CORS_ALLOWED_ORIGINS",
                $" {AllowedOrigin}, https://other.example ");
            using var factory = new TestAppFactory();
            using var client = factory.CreateClient();

            using var simple = new HttpRequestMessage(HttpMethod.Get, "/api/auth/status");
            simple.Headers.Add("Origin", AllowedOrigin);
            var response = await client.SendAsync(simple);
            Assert.Equal(AllowedOrigin, Assert.Single(response.Headers.GetValues("Access-Control-Allow-Origin")));
            Assert.False(response.Headers.Contains("Access-Control-Allow-Credentials"));

            using var unlisted = new HttpRequestMessage(HttpMethod.Get, "/api/auth/status");
            unlisted.Headers.Add("Origin", "https://evil.example");
            var unlistedResponse = await client.SendAsync(unlisted);
            Assert.False(unlistedResponse.Headers.Contains("Access-Control-Allow-Origin"));
        }
        finally
        {
            Environment.SetEnvironmentVariable("ATRIUM_CORS_ALLOWED_ORIGINS", previous);
        }
    }

    private static HttpClient CreateCookieLessClient(WebApplicationFactory<Program> factory) =>
        factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });

    private static async Task SetupOwnerAsync(HttpClient client)
    {
        var setup = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", StrongPassword));
        Assert.Equal(HttpStatusCode.OK, setup.StatusCode);
    }

    private static async Task<NativeLoginResult> NativeLoginAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync(
            "/api/auth/native/login",
            new LoginRequest("andras", StrongPassword));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return new NativeLoginResult(
            doc.RootElement.GetProperty("accessToken").GetString() ?? string.Empty,
            doc.RootElement.GetProperty("refreshToken").GetString() ?? string.Empty);
    }

    private sealed record NativeLoginResult(string AccessToken, string RefreshToken);
}
