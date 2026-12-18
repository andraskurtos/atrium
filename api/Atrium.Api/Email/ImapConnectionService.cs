using System.Globalization;
using Atrium.Api.Data.Entities;
using MailKit;
using MailKit.Net.Imap;
using MailKit.Search;
using MailKit.Security;
using MimeKit;

namespace Atrium.Api.Email;

public sealed record ImapConnectionSettings(
    string Host,
    int Port,
    string Username,
    string Password,
    bool UseSsl);

/// <summary>
/// Shared construction of <see cref="ImapConnectionSettings"/> from a stored
/// mailbox row plus its decrypted app password.
/// </summary>
public static class EmailImapSettings
{
    public static ImapConnectionSettings FromMailbox(EmailMailbox mailbox, string password) =>
        new(mailbox.Host, mailbox.Port, mailbox.Username, password, mailbox.UseSsl);
}

public sealed record ImapConnectionTestResult(bool Success, string? Error);

public sealed record ImapEmailSummary(
    string Uid,
    string? From,
    string? Subject,
    DateTimeOffset? Date,
    string Snippet);

public sealed record ImapEmailBody(
    string Uid,
    string? From,
    string? To,
    string? Subject,
    DateTimeOffset? Date,
    string BodyText);

public sealed record ImapReadResult<T>(bool Success, T? Value, string? Error)
    where T : class;

public sealed record ImapRecentMessage(
    string? FromName,
    string? FromAddress,
    string? Subject,
    DateTimeOffset ReceivedAt,
    bool IsRead,
    string BodyText);

public interface IImapConnectionService
{
    Task<ImapConnectionTestResult> TestConnectionAsync(
        ImapConnectionSettings settings,
        CancellationToken cancellationToken);

    Task<ImapReadResult<IReadOnlyList<ImapEmailSummary>>> SearchMessagesAsync(
        ImapConnectionSettings settings,
        string? query,
        int limit,
        CancellationToken cancellationToken);

    Task<ImapReadResult<ImapEmailBody>> ReadMessageAsync(
        ImapConnectionSettings settings,
        string uid,
        CancellationToken cancellationToken);

    Task<ImapReadResult<IReadOnlyList<ImapRecentMessage>>> ReadRecentMessagesAsync(
        ImapConnectionSettings settings,
        DateTimeOffset sinceUtc,
        int limit,
        CancellationToken cancellationToken);
}

/// <summary>
/// Read-only IMAP access backed by MailKit. Mailboxes are always opened with
/// <see cref="FolderAccess.ReadOnly"/> and no SMTP client is referenced anywhere
/// in the Email domain, so outbound mail is impossible.
/// </summary>
public sealed class MailKitImapConnectionService : IImapConnectionService
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(15);

    public async Task<ImapConnectionTestResult> TestConnectionAsync(
        ImapConnectionSettings settings,
        CancellationToken cancellationToken)
    {
        try
        {
            using var client = new ImapClient
            {
                Timeout = (int)Timeout.TotalMilliseconds,
            };
            await client.ConnectAsync(settings.Host, settings.Port, ResolveSocketOptions(settings), cancellationToken);
            await client.AuthenticateAsync(settings.Username, settings.Password, cancellationToken);
            await client.DisconnectAsync(quit: true, cancellationToken);
            return new ImapConnectionTestResult(true, null);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (AuthenticationException)
        {
            return new ImapConnectionTestResult(
                false,
                "Authentication failed. Check the username and app password.");
        }
        catch (Exception ex)
        {
            return new ImapConnectionTestResult(false, ex.Message);
        }
    }

    public async Task<ImapReadResult<IReadOnlyList<ImapEmailSummary>>> SearchMessagesAsync(
        ImapConnectionSettings settings,
        string? query,
        int limit,
        CancellationToken cancellationToken)
    {
        try
        {
            using var client = await ConnectReadOnlyAsync(settings, cancellationToken);
            var inbox = client.Inbox;
            await inbox.OpenAsync(FolderAccess.ReadOnly, cancellationToken);

            var searchQuery = BuildSearchQuery(query);
            var uids = await inbox.SearchAsync(searchQuery, cancellationToken);
            var take = Math.Clamp(limit, 1, 25);
            var selected = uids.Count > take
                ? uids.Skip(uids.Count - take).ToList()
                : uids.ToList();

            var summaries = new List<ImapEmailSummary>(selected.Count);
            if (selected.Count > 0)
            {
                var fetched = await inbox.FetchAsync(
                    selected,
                    MessageSummaryItems.Envelope | MessageSummaryItems.PreviewText,
                    cancellationToken);
                foreach (var summary in fetched)
                {
                    var envelope = summary.Envelope;
                    summaries.Add(new ImapEmailSummary(
                        summary.UniqueId.Id.ToString(CultureInfo.InvariantCulture),
                        envelope?.From?.ToString(),
                        envelope?.Subject,
                        envelope?.Date,
                        summary.PreviewText ?? string.Empty));
                }
            }

            await client.DisconnectAsync(quit: true, cancellationToken);
            return new ImapReadResult<IReadOnlyList<ImapEmailSummary>>(true, summaries, null);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (AuthenticationException)
        {
            return new ImapReadResult<IReadOnlyList<ImapEmailSummary>>(
                false,
                null,
                "Authentication failed. Check the username and app password.");
        }
        catch (Exception ex)
        {
            return new ImapReadResult<IReadOnlyList<ImapEmailSummary>>(false, null, ex.Message);
        }
    }

    public async Task<ImapReadResult<ImapEmailBody>> ReadMessageAsync(
        ImapConnectionSettings settings,
        string uid,
        CancellationToken cancellationToken)
    {
        if (!uint.TryParse(uid, NumberStyles.None, CultureInfo.InvariantCulture, out var parsedUid) || parsedUid == 0)
        {
            return new ImapReadResult<ImapEmailBody>(false, null, "Invalid message uid.");
        }

        try
        {
            using var client = await ConnectReadOnlyAsync(settings, cancellationToken);
            var inbox = client.Inbox;
            await inbox.OpenAsync(FolderAccess.ReadOnly, cancellationToken);

            var message = await inbox.GetMessageAsync(new UniqueId(parsedUid), cancellationToken);
            var bodyText = message.TextBody ?? message.HtmlBody ?? string.Empty;

            await client.DisconnectAsync(quit: true, cancellationToken);
            return new ImapReadResult<ImapEmailBody>(
                true,
                new ImapEmailBody(
                    uid,
                    message.From.ToString(),
                    message.To.ToString(),
                    message.Subject,
                    message.Date,
                    bodyText),
                null);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (AuthenticationException)
        {
            return new ImapReadResult<ImapEmailBody>(
                false,
                null,
                "Authentication failed. Check the username and app password.");
        }
        catch (Exception ex)
        {
            return new ImapReadResult<ImapEmailBody>(false, null, ex.Message);
        }
    }

    public async Task<ImapReadResult<IReadOnlyList<ImapRecentMessage>>> ReadRecentMessagesAsync(
        ImapConnectionSettings settings,
        DateTimeOffset sinceUtc,
        int limit,
        CancellationToken cancellationToken)
    {
        try
        {
            using var client = await ConnectReadOnlyAsync(settings, cancellationToken);
            var inbox = client.Inbox;
            await inbox.OpenAsync(FolderAccess.ReadOnly, cancellationToken);

            var uids = await inbox.SearchAsync(
                SearchQuery.DeliveredAfter(sinceUtc.UtcDateTime),
                cancellationToken);
            var take = Math.Clamp(limit, 1, EmailConstants.MaxMessagesPerMailbox);
            var selected = uids.Count > take
                ? uids.Skip(uids.Count - take).ToList()
                : uids.ToList();

            var messages = new List<ImapRecentMessage>(selected.Count);
            if (selected.Count > 0)
            {
                var summaries = await inbox.FetchAsync(
                    selected,
                    MessageSummaryItems.Envelope | MessageSummaryItems.Flags | MessageSummaryItems.PreviewText,
                    cancellationToken);
                foreach (var summary in summaries)
                {
                    var envelope = summary.Envelope;
                    var from = envelope?.From?.OfType<MailboxAddress>().FirstOrDefault();
                    var isRead = (summary.Flags & MessageFlags.Seen) != 0;
                    var bodyText = summary.PreviewText ?? string.Empty;
                    if (!isRead)
                    {
                        var message = await inbox.GetMessageAsync(summary.UniqueId, cancellationToken);
                        bodyText = message.TextBody ?? message.HtmlBody ?? bodyText;
                    }

                    if (bodyText.Length > EmailConstants.MaxFetchedBodyChars)
                    {
                        bodyText = bodyText[..EmailConstants.MaxFetchedBodyChars];
                    }

                    messages.Add(new ImapRecentMessage(
                        from?.Name,
                        from?.Address,
                        envelope?.Subject,
                        envelope?.Date ?? summary.Date,
                        isRead,
                        bodyText));
                }
            }

            await client.DisconnectAsync(quit: true, cancellationToken);
            return new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(true, messages, null);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (AuthenticationException)
        {
            return new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(
                false,
                null,
                "Authentication failed. Check the username and app password.");
        }
        catch (Exception ex)
        {
            return new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(false, null, ex.Message);
        }
    }

    private static async Task<ImapClient> ConnectReadOnlyAsync(
        ImapConnectionSettings settings,
        CancellationToken cancellationToken)
    {
        var client = new ImapClient
        {
            Timeout = (int)Timeout.TotalMilliseconds,
        };
        try
        {
            await client.ConnectAsync(settings.Host, settings.Port, ResolveSocketOptions(settings), cancellationToken);
            await client.AuthenticateAsync(settings.Username, settings.Password, cancellationToken);
            return client;
        }
        catch
        {
            client.Dispose();
            throw;
        }
    }

    private static SecureSocketOptions ResolveSocketOptions(ImapConnectionSettings settings) =>
        settings.UseSsl ? SecureSocketOptions.SslOnConnect : SecureSocketOptions.Auto;

    private static SearchQuery BuildSearchQuery(string? query)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            return SearchQuery.All;
        }

        var term = query.Trim();
        return SearchQuery.Or(
            SearchQuery.FromContains(term),
            SearchQuery.Or(
                SearchQuery.SubjectContains(term),
                SearchQuery.BodyContains(term)));
    }
}
