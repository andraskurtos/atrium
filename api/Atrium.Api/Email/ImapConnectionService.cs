using MailKit.Net.Imap;
using MailKit.Security;

namespace Atrium.Api.Email;

public sealed record ImapConnectionSettings(
    string Host,
    int Port,
    string Username,
    string Password,
    bool UseSsl);

public sealed record ImapConnectionTestResult(bool Success, string? Error);

public interface IImapConnectionService
{
    Task<ImapConnectionTestResult> TestConnectionAsync(
        ImapConnectionSettings settings,
        CancellationToken cancellationToken);
}

/// <summary>
/// Read-only IMAP connectivity check backed by MailKit. No SMTP client is
/// referenced anywhere in the Email domain, so outbound mail is impossible.
/// </summary>
public sealed class MailKitImapConnectionService : IImapConnectionService
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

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
            var socketOptions = settings.UseSsl
                ? SecureSocketOptions.SslOnConnect
                : SecureSocketOptions.Auto;
            await client.ConnectAsync(settings.Host, settings.Port, socketOptions, cancellationToken);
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
}
