namespace Atrium.Api.Email;

public sealed record EmailMailboxDto(
    Guid Id,
    string Label,
    string Host,
    int Port,
    string Username,
    bool UseSsl,
    bool SummariesEnabled,
    bool SuggestionsEnabled,
    bool HasPassword,
    DateTimeOffset? LastSyncAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record CreateEmailMailboxRequest(
    string Label,
    string Host,
    int Port,
    string Username,
    string Password,
    bool UseSsl = true,
    bool SummariesEnabled = true,
    bool SuggestionsEnabled = true);

public sealed record UpdateEmailMailboxRequest(
    string Label,
    string Host,
    int Port,
    string Username,
    string? Password = null,
    bool UseSsl = true,
    bool SummariesEnabled = true,
    bool SuggestionsEnabled = true);

public sealed record TestEmailMailboxConnectionRequest(
    string Host,
    int Port,
    string Username,
    string? Password = null,
    bool UseSsl = true,
    Guid? MailboxId = null);

public sealed record TestEmailMailboxConnectionResponse(
    bool Success,
    string? Error);
