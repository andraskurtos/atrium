namespace Atrium.Api.Notifications;

public sealed record PushPublicKeyDto(bool Enabled, string? PublicKey);

public sealed record SubscribePushRequest(
    string Endpoint,
    string P256dh,
    string Auth,
    string? DeviceLabel);

public sealed record PushSubscriptionDto(
    Guid Id,
    string DeviceLabel,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record TestPushResponseDto(
    bool Enabled,
    int SubscriptionCount,
    int Sent,
    int Removed,
    int Failed);
