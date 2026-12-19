using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Atrium.Api.Endpoints;

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth")
            .RequireRateLimiting(AuthConstants.AuthRateLimitPolicy);

        group.MapGet("/status", async (AppDbContext db, CancellationToken ct) =>
        {
            var initialized = await db.Users.AnyAsync(ct);
            return Results.Ok(new AuthStatusResponse(initialized));
        });

        group.MapPost("/setup", async (
            SetupRequest request,
            HttpContext httpContext,
            AppDbContext db,
            IPasswordHasher<User> passwordHasher,
            JwtTokenService jwtService,
            IOptions<AuthOptions> authOptions,
            CancellationToken ct) =>
        {
            var validationError = ValidateRegistrationFields(
                request.Username,
                request.Email,
                request.DisplayName,
                request.Password,
                out var username,
                out var email,
                out var displayName);

            if (validationError is not null)
            {
                return Results.BadRequest(new { error = validationError });
            }

            if (await db.Users.AnyAsync(ct))
            {
                return Results.Conflict(new { error = "Atrium is already initialized. Sign in or use an invite." });
            }

            var now = DateTimeOffset.UtcNow;
            var user = new User
            {
                Id = Guid.NewGuid(),
                Username = username,
                Email = email,
                DisplayName = displayName,
                Bio = "Workspace owner",
                Timezone = "UTC",
                Role = AuthConstants.OwnerRole,
                IsActive = true,
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            };
            user.PasswordHash = passwordHasher.HashPassword(user, request.Password);

            var prefs = CreateDefaultPreferences(user.Id);
            db.Users.Add(user);
            db.UserPreferences.Add(prefs);
            db.Calendars.Add(CalendarEndpoints.CreateDefaultCalendar(user.Id, user.Timezone, now));

            var (session, rawRefresh) = CreateRefreshSession(user.Id, httpContext, now, authOptions.Value);
            db.RefreshSessions.Add(session);

            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException)
            {
                return Results.Conflict(new { error = "Atrium is already initialized." });
            }

            var (accessToken, accessExpiresAt) = jwtService.CreateAccessToken(user, session.Id);
            RefreshCookieHelper.AppendRefreshCookie(httpContext, rawRefresh, session.ExpiresAt);

            return Results.Ok(new AuthSessionResponse(
                accessToken,
                accessExpiresAt,
                AuthMappings.ToUserDto(user),
                AuthMappings.ToPreferencesDto(prefs)));
        });

        group.MapPost("/login", async (
            LoginRequest request,
            HttpContext httpContext,
            AppDbContext db,
            IPasswordHasher<User> passwordHasher,
            JwtTokenService jwtService,
            IOptions<AuthOptions> authOptions,
            CancellationToken ct) =>
        {
            var outcome = await AuthenticateAndCreateSessionAsync(
                request,
                httpContext,
                db,
                passwordHasher,
                jwtService,
                authOptions.Value,
                ct);

            if (outcome is LoginOutcome.Failure loginFailure)
            {
                return Results.Json(new { error = loginFailure.Error }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var login = (LoginOutcome.Success)outcome;
            RefreshCookieHelper.AppendRefreshCookie(httpContext, login.RawRefreshToken, login.Session.ExpiresAt);

            return Results.Ok(new AuthSessionResponse(
                login.AccessToken,
                login.AccessExpiresAt,
                AuthMappings.ToUserDto(login.User),
                AuthMappings.ToPreferencesDto(login.Preferences)));
        });

        group.MapPost("/register", async (
            RegisterWithInviteRequest request,
            HttpContext httpContext,
            AppDbContext db,
            IPasswordHasher<User> passwordHasher,
            JwtTokenService jwtService,
            IOptions<AuthOptions> authOptions,
            CancellationToken ct) =>
        {
            var rawInvite = (request.InviteCode ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(rawInvite))
            {
                return Results.BadRequest(new { error = "An invite code is required to register." });
            }

            var validationError = ValidateRegistrationFields(
                request.Username,
                request.Email,
                request.DisplayName,
                request.Password,
                out var username,
                out var email,
                out var displayName);

            if (validationError is not null)
            {
                return Results.BadRequest(new { error = validationError });
            }

            var now = DateTimeOffset.UtcNow;
            var inviteHash = TokenCrypto.Sha256Hex(rawInvite);
            var invite = await db.Invites.FirstOrDefaultAsync(i => i.CodeHash == inviteHash, ct);
            if (invite is null || invite.RevokedAt is not null || invite.UsedAt is not null || invite.ExpiresAt <= now)
            {
                return Results.BadRequest(new { error = "This invite code is invalid, expired, or has already been used." });
            }

            var conflict = await db.Users.AnyAsync(u => u.Username == username || u.Email == email, ct);
            if (conflict)
            {
                return Results.Conflict(new { error = "That username or email address is already in use." });
            }

            var user = new User
            {
                Id = Guid.NewGuid(),
                Username = username,
                Email = email,
                DisplayName = displayName,
                Bio = "Household member",
                Timezone = "UTC",
                Role = AuthConstants.MemberRole,
                IsActive = true,
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            };
            user.PasswordHash = passwordHasher.HashPassword(user, request.Password);

            var prefs = CreateDefaultPreferences(user.Id);

            await using var tx = await db.Database.BeginTransactionAsync(ct);

            db.Users.Add(user);
            db.UserPreferences.Add(prefs);
            db.Calendars.Add(CalendarEndpoints.CreateDefaultCalendar(user.Id, user.Timezone, now));

            var (session, rawRefresh) = CreateRefreshSession(user.Id, httpContext, now, authOptions.Value);
            db.RefreshSessions.Add(session);

            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException)
            {
                await tx.RollbackAsync(ct);
                return Results.Conflict(new { error = "Username or email is already in use." });
            }

            var claimed = await db.Invites
                .Where(i => i.Id == invite.Id && i.UsedAt == null && i.RevokedAt == null)
                .ExecuteUpdateAsync(
                    setters => setters
                        .SetProperty(i => i.UsedAt, now)
                        .SetProperty(i => i.UsedByUserId, user.Id),
                    ct);

            if (claimed != 1)
            {
                await tx.RollbackAsync(ct);
                return Results.Conflict(new { error = "This invite code has already been used or revoked." });
            }

            await tx.CommitAsync(ct);

            var (accessToken, accessExpiresAt) = jwtService.CreateAccessToken(user, session.Id);
            RefreshCookieHelper.AppendRefreshCookie(httpContext, rawRefresh, session.ExpiresAt);

            return Results.Ok(new AuthSessionResponse(
                accessToken,
                accessExpiresAt,
                AuthMappings.ToUserDto(user),
                AuthMappings.ToPreferencesDto(prefs)));
        });

        group.MapPost("/refresh", async (
            HttpContext httpContext,
            AppDbContext db,
            JwtTokenService jwtService,
            IOptions<AuthOptions> authOptions,
            CancellationToken ct) =>
        {
            if (!RefreshCookieHelper.HasValidCsrfHeader(httpContext.Request))
            {
                return Results.Json(new { error = "Missing CSRF header." }, statusCode: StatusCodes.Status403Forbidden);
            }

            if (!httpContext.Request.Cookies.TryGetValue(AuthConstants.RefreshCookieName, out var rawToken)
                || string.IsNullOrWhiteSpace(rawToken))
            {
                return Results.Json(new { error = "No active session." }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var outcome = await RotateRefreshSessionAsync(
                rawToken,
                httpContext,
                db,
                jwtService,
                authOptions.Value,
                clearCookiesOnFailure: true,
                ct);

            if (outcome is RefreshOutcome.Failure refreshFailure)
            {
                return Results.Json(new { error = refreshFailure.Error }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var refreshed = (RefreshOutcome.Success)outcome;
            RefreshCookieHelper.AppendRefreshCookie(httpContext, refreshed.NextRawToken, refreshed.NextSession.ExpiresAt);

            return Results.Ok(refreshed.Response);
        });

        group.MapPost("/logout", async (
            HttpContext httpContext,
            AppDbContext db,
            CancellationToken ct) =>
        {
            if (!RefreshCookieHelper.HasValidCsrfHeader(httpContext.Request))
            {
                return Results.Json(new { error = "Missing CSRF header." }, statusCode: StatusCodes.Status403Forbidden);
            }

            if (httpContext.Request.Cookies.TryGetValue(AuthConstants.RefreshCookieName, out var rawToken)
                && !string.IsNullOrWhiteSpace(rawToken))
            {
                var tokenHash = TokenCrypto.Sha256Hex(rawToken);
                var session = await db.RefreshSessions.FirstOrDefaultAsync(s => s.TokenHash == tokenHash, ct);
                if (session is not null && session.RevokedAt is null)
                {
                    session.RevokedAt = DateTimeOffset.UtcNow;
                    await db.SaveChangesAsync(ct);
                }
            }

            RefreshCookieHelper.ClearRefreshCookie(httpContext);
            return Results.NoContent();
        });

        group.MapPost("/native/login", async (
            LoginRequest request,
            HttpContext httpContext,
            AppDbContext db,
            IPasswordHasher<User> passwordHasher,
            JwtTokenService jwtService,
            IOptions<AuthOptions> authOptions,
            CancellationToken ct) =>
        {
            var outcome = await AuthenticateAndCreateSessionAsync(
                request,
                httpContext,
                db,
                passwordHasher,
                jwtService,
                authOptions.Value,
                ct);

            if (outcome is LoginOutcome.Failure nativeLoginFailure)
            {
                return Results.Json(new { error = nativeLoginFailure.Error }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var nativeLogin = (LoginOutcome.Success)outcome;
            return Results.Ok(new NativeSessionResponse(
                nativeLogin.AccessToken,
                nativeLogin.AccessExpiresAt,
                nativeLogin.RawRefreshToken,
                nativeLogin.Session.ExpiresAt,
                AuthMappings.ToUserDto(nativeLogin.User),
                AuthMappings.ToPreferencesDto(nativeLogin.Preferences)));
        });

        group.MapPost("/native/refresh", async (
            NativeRefreshRequest request,
            HttpContext httpContext,
            AppDbContext db,
            JwtTokenService jwtService,
            IOptions<AuthOptions> authOptions,
            CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(request.RefreshToken))
            {
                return Results.Json(new { error = "No active session." }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var outcome = await RotateRefreshSessionAsync(
                request.RefreshToken,
                httpContext,
                db,
                jwtService,
                authOptions.Value,
                clearCookiesOnFailure: false,
                ct);

            if (outcome is RefreshOutcome.Failure nativeRefreshFailure)
            {
                return Results.Json(new { error = nativeRefreshFailure.Error }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var nativeRefresh = (RefreshOutcome.Success)outcome;
            return Results.Ok(new NativeRefreshResponse(
                nativeRefresh.Response.AccessToken,
                nativeRefresh.Response.ExpiresAt,
                nativeRefresh.NextRawToken,
                nativeRefresh.NextSession.ExpiresAt));
        });

        group.MapPost("/native/logout", async (
            NativeLogoutRequest request,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var rawToken = request.RefreshToken;
            if (!string.IsNullOrWhiteSpace(rawToken))
            {
                var now = DateTimeOffset.UtcNow;
                var tokenHash = TokenCrypto.Sha256Hex(rawToken);
                var session = await db.RefreshSessions
                    .AsNoTracking()
                    .FirstOrDefaultAsync(s => s.TokenHash == tokenHash, ct);
                if (session is not null)
                {
                    await db.RefreshSessions
                        .Where(s => s.FamilyId == session.FamilyId && s.RevokedAt == null)
                        .ExecuteUpdateAsync(setters => setters.SetProperty(s => s.RevokedAt, now), ct);
                }
            }

            return Results.NoContent();
        });
    }

    private abstract record LoginOutcome
    {
        public sealed record Success(
            User User,
            UserPreferences Preferences,
            RefreshSession Session,
            string RawRefreshToken,
            string AccessToken,
            DateTimeOffset AccessExpiresAt) : LoginOutcome;

        public sealed record Failure(string Error) : LoginOutcome;
    }

    private abstract record RefreshOutcome
    {
        public sealed record Success(
            RefreshResponse Response,
            RefreshSession NextSession,
            string NextRawToken) : RefreshOutcome;

        public sealed record Failure(string Error) : RefreshOutcome;
    }

    private static async Task<LoginOutcome> AuthenticateAndCreateSessionAsync(
        LoginRequest request,
        HttpContext httpContext,
        AppDbContext db,
        IPasswordHasher<User> passwordHasher,
        JwtTokenService jwtService,
        AuthOptions opts,
        CancellationToken ct)
    {
        var identifier = (request.Identifier ?? string.Empty).Trim().TrimStart('@').ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(identifier) || string.IsNullOrEmpty(request.Password))
        {
            return new LoginOutcome.Failure("Invalid credentials.");
        }

        var user = await db.Users
            .Include(u => u.Preferences)
            .FirstOrDefaultAsync(u => u.Username == identifier || u.Email == identifier, ct);

        if (user is null || !user.IsActive)
        {
            return new LoginOutcome.Failure("Invalid credentials.");
        }

        var verify = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, request.Password);
        if (verify == PasswordVerificationResult.Failed)
        {
            return new LoginOutcome.Failure("Invalid credentials.");
        }

        var now = DateTimeOffset.UtcNow;
        if (verify == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = passwordHasher.HashPassword(user, request.Password);
            user.UpdatedAt = now;
        }

        var prefs = user.Preferences;
        if (prefs is null)
        {
            prefs = CreateDefaultPreferences(user.Id);
            db.UserPreferences.Add(prefs);
        }

        var (session, rawRefresh) = CreateRefreshSession(user.Id, httpContext, now, opts);
        db.RefreshSessions.Add(session);
        await db.SaveChangesAsync(ct);

        var (accessToken, accessExpiresAt) = jwtService.CreateAccessToken(user, session.Id);
        return new LoginOutcome.Success(user, prefs, session, rawRefresh, accessToken, accessExpiresAt);
    }

    private static async Task<RefreshOutcome> RotateRefreshSessionAsync(
        string rawToken,
        HttpContext httpContext,
        AppDbContext db,
        JwtTokenService jwtService,
        AuthOptions opts,
        bool clearCookiesOnFailure,
        CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var tokenHash = TokenCrypto.Sha256Hex(rawToken);
        var existing = await db.RefreshSessions
            .Include(s => s.User)
            .FirstOrDefaultAsync(s => s.TokenHash == tokenHash, ct);

        if (existing is null)
        {
            if (clearCookiesOnFailure)
            {
                RefreshCookieHelper.ClearRefreshCookie(httpContext);
            }

            return new RefreshOutcome.Failure("Invalid session.");
        }

        // Reuse detection: presenting an already-rotated/revoked token compromises the whole family.
        if (existing.RevokedAt is not null)
        {
            var familySessions = await db.RefreshSessions
                .Where(s => s.FamilyId == existing.FamilyId && s.RevokedAt == null)
                .ToListAsync(ct);

            foreach (var active in familySessions)
            {
                active.RevokedAt = now;
            }

            await db.SaveChangesAsync(ct);
            if (clearCookiesOnFailure)
            {
                RefreshCookieHelper.ClearRefreshCookie(httpContext);
            }

            return new RefreshOutcome.Failure("Session invalidated due to token reuse.");
        }

        if (existing.ExpiresAt <= now || !existing.User.IsActive)
        {
            existing.RevokedAt = now;
            await db.SaveChangesAsync(ct);
            if (clearCookiesOnFailure)
            {
                RefreshCookieHelper.ClearRefreshCookie(httpContext);
            }

            return new RefreshOutcome.Failure("Session expired or account inactive.");
        }

        var slidingExpiry = now.AddDays(opts.RefreshSlidingDays);
        var absoluteExpiry = existing.FamilyCreatedAt.AddDays(opts.RefreshAbsoluteDays);
        var nextExpiry = slidingExpiry < absoluteExpiry ? slidingExpiry : absoluteExpiry;

        var nextRawToken = TokenCrypto.GenerateOpaqueToken(32);
        var nextSession = new RefreshSession
        {
            Id = Guid.NewGuid(),
            UserId = existing.UserId,
            FamilyId = existing.FamilyId,
            FamilyCreatedAt = existing.FamilyCreatedAt,
            TokenHash = TokenCrypto.Sha256Hex(nextRawToken),
            DeviceLabel = TokenCrypto.ParseDeviceLabel(httpContext.Request.Headers.UserAgent.ToString()),
            IpAddress = TokenCrypto.GetClientIp(httpContext),
            CreatedAt = now,
            LastActiveAt = now,
            ExpiresAt = nextExpiry,
        };

        await using var tx = await db.Database.BeginTransactionAsync(ct);

        var rotated = await db.RefreshSessions
            .Where(s => s.Id == existing.Id && s.RevokedAt == null)
            .ExecuteUpdateAsync(
                setters => setters
                    .SetProperty(s => s.RevokedAt, now)
                    .SetProperty(s => s.ReplacedBySessionId, nextSession.Id),
                ct);

        if (rotated != 1)
        {
            await db.RefreshSessions
                .Where(s => s.FamilyId == existing.FamilyId && s.RevokedAt == null)
                .ExecuteUpdateAsync(setters => setters.SetProperty(s => s.RevokedAt, now), ct);
            await tx.CommitAsync(ct);
            if (clearCookiesOnFailure)
            {
                RefreshCookieHelper.ClearRefreshCookie(httpContext);
            }

            return new RefreshOutcome.Failure("Session invalidated due to token reuse.");
        }

        db.RefreshSessions.Add(nextSession);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var (accessToken, accessExpiresAt) = jwtService.CreateAccessToken(existing.User, nextSession.Id);
        return new RefreshOutcome.Success(
            new RefreshResponse(accessToken, accessExpiresAt),
            nextSession,
            nextRawToken);
    }

    private static string? ValidateRegistrationFields(
        string? rawUsername,
        string? rawEmail,
        string? rawDisplayName,
        string? password,
        out string username,
        out string email,
        out string displayName)
    {
        username = TokenCrypto.NormalizeUsername(rawUsername);
        email = TokenCrypto.NormalizeEmail(rawEmail);
        displayName = (rawDisplayName ?? string.Empty).Trim();

        if (!TokenCrypto.IsValidUsername(username))
        {
            return "Username must be 2–32 characters using lowercase letters, digits, dots, underscores, or hyphens.";
        }

        if (!TokenCrypto.IsValidEmail(email))
        {
            return "Please enter a valid email address.";
        }

        if (displayName.Length > 50)
        {
            return "Display name must be 50 characters or fewer.";
        }

        if (string.IsNullOrEmpty(displayName))
        {
            displayName = username;
        }

        return TokenCrypto.ValidatePassword(password);
    }

    private static UserPreferences CreateDefaultPreferences(Guid userId) =>
        new()
        {
            UserId = userId,
            Theme = "system",
            WeekStartsOn = "monday",
            TimeFormat = "24h",
            RequireAgentApproval = true,
            DefaultAllowAgentRead = true,
            MorningBrief = true,
            EventReminders = true,
        };

    private static (RefreshSession Session, string RawToken) CreateRefreshSession(
        Guid userId,
        HttpContext httpContext,
        DateTimeOffset now,
        AuthOptions opts)
    {
        var rawToken = TokenCrypto.GenerateOpaqueToken(32);
        var session = new RefreshSession
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            FamilyId = Guid.NewGuid(),
            FamilyCreatedAt = now,
            TokenHash = TokenCrypto.Sha256Hex(rawToken),
            DeviceLabel = TokenCrypto.ParseDeviceLabel(httpContext.Request.Headers.UserAgent.ToString()),
            IpAddress = TokenCrypto.GetClientIp(httpContext),
            CreatedAt = now,
            LastActiveAt = now,
            ExpiresAt = now.AddDays(opts.RefreshSlidingDays),
        };
        return (session, rawToken);
    }
}
