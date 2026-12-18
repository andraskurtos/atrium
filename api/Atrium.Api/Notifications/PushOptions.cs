namespace Atrium.Api.Notifications;

/// <summary>
/// Self-hosted Web Push (VAPID) configuration. Keys are read from
/// <c>Atrium:Push:*</c>; the private key never leaves the server.
/// </summary>
public sealed class PushOptions
{
    public const string SectionName = "Atrium:Push";
    public const string EnableDispatcherKey = SectionName + ":EnableDispatcher";
    public const string DefaultVapidSubject = "mailto:admin@atrium.local";

    public string? VapidPublicKey { get; set; }
    public string? VapidPrivateKey { get; set; }
    public string VapidSubject { get; set; } = DefaultVapidSubject;

    public bool HasKeyMaterial =>
        !string.IsNullOrWhiteSpace(VapidPublicKey) &&
        !string.IsNullOrWhiteSpace(VapidPrivateKey);

    public string ResolvedSubject =>
        string.IsNullOrWhiteSpace(VapidSubject) ? DefaultVapidSubject : VapidSubject.Trim();
}
