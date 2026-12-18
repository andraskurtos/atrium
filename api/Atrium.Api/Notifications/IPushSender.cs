namespace Atrium.Api.Notifications;

/// <summary>Delivery target for a single device subscription.</summary>
public sealed record PushTarget(string Endpoint, string P256dh, string Auth);

/// <summary>Logical notification payload delivered to a device.</summary>
public sealed record PushPayload(
    string Title,
    string Body,
    string? Url = null,
    string? Tag = null);

public enum PushSendOutcome
{
    Sent,
    NotFound,
    Gone,
    Failed,
}

/// <summary>Result of one push delivery attempt. Dead subscriptions (404/410) are cleaned up.</summary>
public sealed record PushSendResult(PushSendOutcome Outcome, int? StatusCode = null, string? Error = null)
{
    public bool IsDead => Outcome is PushSendOutcome.Gone or PushSendOutcome.NotFound;

    public bool IsSuccess => Outcome == PushSendOutcome.Sent;
}

/// <summary>
/// Port wrapping the Web Push client so delivery can be faked in tests and
/// reused by the notification dispatcher.
/// </summary>
public interface IPushSender
{
    bool IsConfigured { get; }

    Task<PushSendResult> SendAsync(PushTarget target, PushPayload payload, CancellationToken ct = default);
}
