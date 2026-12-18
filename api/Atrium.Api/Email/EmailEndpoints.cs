using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class EmailEndpoints
{
    private const int MaxLabelLength = 80;
    private const int MaxHostLength = 255;
    private const int MaxUsernameLength = 255;
    private const int MaxPasswordLength = 512;

    public static void MapEmailEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/email")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/mailboxes", async (
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var mailboxes = await db.EmailMailboxes
                .Where(m => m.UserId == userId.Value)
                .ToListAsync(ct);

            return Results.Ok(mailboxes
                .OrderBy(m => m.CreatedAt)
                .ThenBy(m => m.Id)
                .Select(ToDto)
                .ToList());
        });

        group.MapPost("/mailboxes", async (
            CreateEmailMailboxRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var label = (request.Label ?? string.Empty).Trim();
            var host = (request.Host ?? string.Empty).Trim();
            var username = (request.Username ?? string.Empty).Trim();
            var password = request.Password ?? string.Empty;

            var error = ValidateMailboxFields(label, host, request.Port, username)
                ?? ValidatePassword(password, required: true);
            if (error is not null)
            {
                return Results.BadRequest(new { error });
            }

            var now = DateTimeOffset.UtcNow;
            var mailbox = new EmailMailbox
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                Label = label,
                Host = host,
                Port = request.Port,
                Username = username,
                PasswordEncrypted = secretProtector.Protect(password),
                UseSsl = request.UseSsl,
                SummariesEnabled = request.SummariesEnabled,
                SuggestionsEnabled = request.SuggestionsEnabled,
                CreatedAt = now,
                UpdatedAt = now,
            };

            db.EmailMailboxes.Add(mailbox);
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/email/mailboxes/{mailbox.Id}", ToDto(mailbox));
        });

        group.MapPut("/mailboxes/{id:guid}", async (
            Guid id,
            UpdateEmailMailboxRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var mailbox = await db.EmailMailboxes
                .FirstOrDefaultAsync(m => m.Id == id && m.UserId == userId.Value, ct);
            if (mailbox is null) return Results.NotFound();

            var label = (request.Label ?? string.Empty).Trim();
            var host = (request.Host ?? string.Empty).Trim();
            var username = (request.Username ?? string.Empty).Trim();
            var password = request.Password ?? string.Empty;

            var error = ValidateMailboxFields(label, host, request.Port, username)
                ?? ValidatePassword(password, required: false);
            if (error is not null)
            {
                return Results.BadRequest(new { error });
            }

            mailbox.Label = label;
            mailbox.Host = host;
            mailbox.Port = request.Port;
            mailbox.Username = username;
            mailbox.UseSsl = request.UseSsl;
            mailbox.SummariesEnabled = request.SummariesEnabled;
            mailbox.SuggestionsEnabled = request.SuggestionsEnabled;
            if (!string.IsNullOrWhiteSpace(password))
            {
                mailbox.PasswordEncrypted = secretProtector.Protect(password);
            }

            mailbox.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToDto(mailbox));
        });

        group.MapDelete("/mailboxes/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var mailbox = await db.EmailMailboxes
                .FirstOrDefaultAsync(m => m.Id == id && m.UserId == userId.Value, ct);
            if (mailbox is null) return Results.NotFound();

            db.EmailMailboxes.Remove(mailbox);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        group.MapPost("/mailboxes/{id:guid}/test", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            IImapConnectionService imap,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var mailbox = await db.EmailMailboxes
                .AsNoTracking()
                .FirstOrDefaultAsync(m => m.Id == id && m.UserId == userId.Value, ct);
            if (mailbox is null) return Results.NotFound();

            var password = secretProtector.Unprotect(mailbox.PasswordEncrypted);
            if (password is null)
            {
                return Results.Ok(new TestEmailMailboxConnectionResponse(
                    false,
                    "Stored credentials could not be decrypted. Re-enter the app password."));
            }

            var result = await imap.TestConnectionAsync(
                new ImapConnectionSettings(
                    mailbox.Host,
                    mailbox.Port,
                    mailbox.Username,
                    password,
                    mailbox.UseSsl),
                ct);
            return Results.Ok(new TestEmailMailboxConnectionResponse(result.Success, result.Error));
        });

        group.MapPost("/mailboxes/test", async (
            TestEmailMailboxConnectionRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            IImapConnectionService imap,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var host = (request.Host ?? string.Empty).Trim();
            var username = (request.Username ?? string.Empty).Trim();
            var password = request.Password ?? string.Empty;

            var error = ValidateMailboxFields("Connection test", host, request.Port, username);
            if (error is not null)
            {
                return Results.BadRequest(new { error });
            }

            if (string.IsNullOrWhiteSpace(password))
            {
                if (request.MailboxId is null)
                {
                    return Results.BadRequest(new { error = "App password is required to test a connection." });
                }

                var stored = await db.EmailMailboxes
                    .AsNoTracking()
                    .FirstOrDefaultAsync(
                        m => m.Id == request.MailboxId.Value && m.UserId == userId.Value,
                        ct);
                if (stored is null) return Results.NotFound();

                var decrypted = secretProtector.Unprotect(stored.PasswordEncrypted);
                if (decrypted is null)
                {
                    return Results.Ok(new TestEmailMailboxConnectionResponse(
                        false,
                        "Stored credentials could not be decrypted. Re-enter the app password."));
                }

                password = decrypted;
            }

            var passwordError = ValidatePassword(password, required: true);
            if (passwordError is not null)
            {
                return Results.BadRequest(new { error = passwordError });
            }

            var result = await imap.TestConnectionAsync(
                new ImapConnectionSettings(
                    host,
                    request.Port,
                    username,
                    password,
                    request.UseSsl),
                ct);
            return Results.Ok(new TestEmailMailboxConnectionResponse(result.Success, result.Error));
        });
    }

    private static string? ValidateMailboxFields(string label, string host, int port, string username)
    {
        if (label.Length is 0 or > MaxLabelLength)
        {
            return $"Label is required and must be {MaxLabelLength} characters or fewer.";
        }

        if (host.Length is 0 or > MaxHostLength || host.Any(char.IsWhiteSpace))
        {
            return $"IMAP host is required and must be {MaxHostLength} characters or fewer without spaces.";
        }

        if (port is < 1 or > 65535)
        {
            return "Port must be between 1 and 65535.";
        }

        if (username.Length is 0 or > MaxUsernameLength)
        {
            return $"Username is required and must be {MaxUsernameLength} characters or fewer.";
        }

        return null;
    }

    private static string? ValidatePassword(string password, bool required)
    {
        if (string.IsNullOrWhiteSpace(password))
        {
            return required ? "App password is required." : null;
        }

        if (password.Length > MaxPasswordLength)
        {
            return $"App password must be {MaxPasswordLength} characters or fewer.";
        }

        return null;
    }

    private static EmailMailboxDto ToDto(EmailMailbox mailbox) =>
        new(
            mailbox.Id,
            mailbox.Label,
            mailbox.Host,
            mailbox.Port,
            mailbox.Username,
            mailbox.UseSsl,
            mailbox.SummariesEnabled,
            mailbox.SuggestionsEnabled,
            HasPassword: !string.IsNullOrWhiteSpace(mailbox.PasswordEncrypted),
            mailbox.LastSyncAt,
            mailbox.CreatedAt,
            mailbox.UpdatedAt);
}
