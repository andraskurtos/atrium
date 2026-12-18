using Atrium.Api.Auth;
using Atrium.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Email;

public sealed record EmailSearchHit(
    Guid MailboxId,
    string MailboxLabel,
    string Uid,
    string? From,
    string? Subject,
    DateTimeOffset? Date,
    string Snippet);

public sealed record EmailSearchPayload(
    IReadOnlyList<EmailSearchHit> Messages,
    IReadOnlyList<string> Errors);

public sealed record EmailMessageDetail(
    Guid MailboxId,
    string MailboxLabel,
    string Uid,
    string? From,
    string? To,
    string? Subject,
    DateTimeOffset? Date,
    string Body,
    bool Truncated);

public sealed record EmailReadOutcome(bool Success, object? Data, string? Error);

/// <summary>
/// Owner-scoped, read-only email access for the built-in chat agent. Fetches
/// through <see cref="IImapConnectionService"/> and never persists message
/// content in the Atrium database.
/// </summary>
public sealed class EmailReadService(
    AppDbContext db,
    SecretProtector secretProtector,
    IImapConnectionService imap)
{
    public const int MaxSearchResults = 10;
    public const int DefaultSearchResults = 5;
    public const int MaxBodyChars = 8000;
    public const int MaxSnippetChars = 280;

    public async Task<EmailReadOutcome> ReadAsync(
        Guid userId,
        string? query,
        Guid? mailboxId,
        string? uid,
        int limit,
        CancellationToken ct)
    {
        var mailboxQuery = db.EmailMailboxes
            .AsNoTracking()
            .Where(m => m.UserId == userId);
        if (mailboxId.HasValue)
        {
            mailboxQuery = mailboxQuery.Where(m => m.Id == mailboxId.Value);
        }

        var mailboxes = await mailboxQuery.ToListAsync(ct);
        mailboxes = mailboxes
            .OrderBy(m => m.CreatedAt)
            .ThenBy(m => m.Id)
            .ToList();

        if (mailboxId.HasValue && mailboxes.Count == 0)
        {
            return new EmailReadOutcome(false, null, "Mailbox not found.");
        }

        if (mailboxes.Count == 0)
        {
            return new EmailReadOutcome(false, null, "No email mailboxes are connected. Add one in Account settings.");
        }

        if (!string.IsNullOrWhiteSpace(uid))
        {
            return await ReadMessageAsync(mailboxes, mailboxId, uid.Trim(), ct);
        }

        return await SearchAsync(mailboxes, query, limit, ct);
    }

    private async Task<EmailReadOutcome> ReadMessageAsync(
        List<Data.Entities.EmailMailbox> mailboxes,
        Guid? mailboxId,
        string uid,
        CancellationToken ct)
    {
        var mailbox = mailboxId.HasValue ? mailboxes[0] : mailboxes.Count == 1 ? mailboxes[0] : null;
        if (mailbox is null)
        {
            return new EmailReadOutcome(
                false,
                null,
                "mailboxId is required when reading a message by uid and multiple mailboxes are connected.");
        }

        var password = secretProtector.Unprotect(mailbox.PasswordEncrypted);
        if (password is null)
        {
            return new EmailReadOutcome(
                false,
                null,
                $"Stored credentials for mailbox '{mailbox.Label}' could not be decrypted. Re-enter the app password in Account settings.");
        }

        var result = await imap.ReadMessageAsync(ToSettings(mailbox, password), uid, ct);
        if (!result.Success || result.Value is null)
        {
            return new EmailReadOutcome(false, null, result.Error ?? "Could not read the email message.");
        }

        var body = result.Value.BodyText ?? string.Empty;
        var truncated = body.Length > MaxBodyChars;
        if (truncated)
        {
            body = body[..MaxBodyChars];
        }

        var detail = new EmailMessageDetail(
            mailbox.Id,
            mailbox.Label,
            result.Value.Uid,
            result.Value.From,
            result.Value.To,
            result.Value.Subject,
            result.Value.Date,
            body,
            truncated);
        return new EmailReadOutcome(true, detail, null);
    }

    private async Task<EmailReadOutcome> SearchAsync(
        List<Data.Entities.EmailMailbox> mailboxes,
        string? query,
        int limit,
        CancellationToken ct)
    {
        var take = Math.Clamp(limit <= 0 ? DefaultSearchResults : limit, 1, MaxSearchResults);
        var hits = new List<EmailSearchHit>();
        var errors = new List<string>();

        foreach (var mailbox in mailboxes)
        {
            if (hits.Count >= take)
            {
                break;
            }

            var password = secretProtector.Unprotect(mailbox.PasswordEncrypted);
            if (password is null)
            {
                errors.Add($"Mailbox '{mailbox.Label}': stored credentials could not be decrypted.");
                continue;
            }

            var remaining = take - hits.Count;
            var result = await imap.SearchMessagesAsync(ToSettings(mailbox, password), query, remaining, ct);
            if (!result.Success || result.Value is null)
            {
                errors.Add($"Mailbox '{mailbox.Label}': {result.Error ?? "search failed"}");
                continue;
            }

            foreach (var message in result.Value.Take(remaining))
            {
                var snippet = message.Snippet ?? string.Empty;
                if (snippet.Length > MaxSnippetChars)
                {
                    snippet = snippet[..MaxSnippetChars];
                }

                hits.Add(new EmailSearchHit(
                    mailbox.Id,
                    mailbox.Label,
                    message.Uid,
                    message.From,
                    message.Subject,
                    message.Date,
                    snippet));
            }
        }

        return new EmailReadOutcome(true, new EmailSearchPayload(hits, errors), null);
    }

    private static ImapConnectionSettings ToSettings(Data.Entities.EmailMailbox mailbox, string password) =>
        new(mailbox.Host, mailbox.Port, mailbox.Username, password, mailbox.UseSsl);
}
