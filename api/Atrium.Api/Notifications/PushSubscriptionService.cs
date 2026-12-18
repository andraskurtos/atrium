using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notifications;

public sealed class PushSubscriptionValidationException(string message) : Exception(message);

/// <summary>A device target together with its subscription id (for dead-device cleanup).</summary>
public sealed record PushDeviceTarget(Guid SubscriptionId, PushTarget Target);

public sealed class PushSubscriptionService(
    AppDbContext db,
    IPushSender pushSender,
    TimeProvider timeProvider)
{
    private const int MaxDeviceLabelLength = 100;
    private const int ExpectedP256dhBytes = 65;
    private const int ExpectedAuthBytes = 16;

    public async Task<PushSubscriptionDto> SubscribeAsync(
        Guid userId,
        SubscribePushRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        var endpoint = (request.Endpoint ?? string.Empty).Trim();
        if (!IsValidEndpoint(endpoint))
        {
            throw new PushSubscriptionValidationException(
                "Endpoint must be an absolute https URL.");
        }

        var p256dh = (request.P256dh ?? string.Empty).Trim();
        if (!IsValidBase64UrlKey(p256dh, ExpectedP256dhBytes))
        {
            throw new PushSubscriptionValidationException(
                "p256dh must be a base64url-encoded 65-byte P-256 public key.");
        }

        var auth = (request.Auth ?? string.Empty).Trim();
        if (!IsValidBase64UrlKey(auth, ExpectedAuthBytes))
        {
            throw new PushSubscriptionValidationException(
                "auth must be a base64url-encoded 16-byte secret.");
        }

        var deviceLabel = NormalizeDeviceLabel(request.DeviceLabel);
        var now = timeProvider.GetUtcNow();

        var existing = await db.PushSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == userId && s.Endpoint == endpoint, ct);

        if (existing is not null)
        {
            existing.P256dh = p256dh;
            existing.Auth = auth;
            existing.DeviceLabel = deviceLabel;
            existing.UpdatedAt = now;
        }
        else
        {
            existing = new PushSubscription
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                Endpoint = endpoint,
                P256dh = p256dh,
                Auth = auth,
                DeviceLabel = deviceLabel,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.PushSubscriptions.Add(existing);
        }

        await db.SaveChangesAsync(ct);
        return ToDto(existing);
    }

    public async Task<List<PushSubscriptionDto>> ListAsync(Guid userId, CancellationToken ct)
    {
        var subscriptions = await LoadOrderedSubscriptionsAsync(userId, tracking: false, ct);
        return subscriptions.Select(ToDto).ToList();
    }

    /// <summary>
    /// Lists the delivery targets for a user's registered devices, ordered oldest first.
    /// Used by the notification dispatcher; keeps key material out of DTOs.
    /// </summary>
    public async Task<List<PushDeviceTarget>> ListTargetsAsync(Guid userId, CancellationToken ct)
    {
        var subscriptions = await LoadOrderedSubscriptionsAsync(userId, tracking: false, ct);
        return subscriptions
            .Select(s => new PushDeviceTarget(
                s.Id,
                new PushTarget(s.Endpoint, s.P256dh, s.Auth)))
            .ToList();
    }

    /// <summary>
    /// Removes the given subscriptions owned by the user (dead-device cleanup shared by
    /// the dispatcher delivery path and the manual test push). Does not save changes.
    /// </summary>
    public async Task<int> RemoveByIdsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> subscriptionIds,
        CancellationToken ct)
    {
        if (subscriptionIds.Count == 0)
        {
            return 0;
        }

        var deadSubscriptions = await db.PushSubscriptions
            .Where(s => s.UserId == userId && subscriptionIds.Contains(s.Id))
            .ToListAsync(ct);
        db.PushSubscriptions.RemoveRange(deadSubscriptions);
        return deadSubscriptions.Count;
    }

    public async Task<bool> UnsubscribeAsync(Guid userId, Guid subscriptionId, CancellationToken ct)
    {
        var existing = await db.PushSubscriptions
            .FirstOrDefaultAsync(s => s.UserId == userId && s.Id == subscriptionId, ct);
        if (existing is null)
        {
            return false;
        }

        db.PushSubscriptions.Remove(existing);
        await db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>
    /// Manually sends a test notification to every device registered by the user
    /// and removes subscriptions the push service reports as gone (410/404).
    /// </summary>
    public async Task<TestPushResponseDto> SendTestAsync(Guid userId, CancellationToken ct)
    {
        var subscriptions = await LoadOrderedSubscriptionsAsync(userId, tracking: true, ct);

        if (!pushSender.IsConfigured)
        {
            return new TestPushResponseDto(false, subscriptions.Count, 0, 0, 0);
        }

        var sent = 0;
        var failed = 0;
        var deadSubscriptionIds = new List<Guid>();
        var payload = new PushPayload(
            "Atrium test notification",
            "Push notifications are working on this device.",
            "/#account",
            "atrium-test-push");

        foreach (var subscription in subscriptions)
        {
            var result = await pushSender.SendAsync(
                new PushTarget(subscription.Endpoint, subscription.P256dh, subscription.Auth),
                payload,
                ct);

            if (result.IsSuccess)
            {
                sent++;
            }
            else if (result.IsDead)
            {
                deadSubscriptionIds.Add(subscription.Id);
            }
            else
            {
                failed++;
            }
        }

        var removed = await RemoveByIdsAsync(userId, deadSubscriptionIds, ct);
        if (removed > 0)
        {
            await db.SaveChangesAsync(ct);
        }

        return new TestPushResponseDto(true, subscriptions.Count, sent, removed, failed);
    }

    private async Task<List<PushSubscription>> LoadOrderedSubscriptionsAsync(
        Guid userId,
        bool tracking,
        CancellationToken ct)
    {
        var query = db.PushSubscriptions.Where(s => s.UserId == userId);
        if (!tracking)
        {
            query = query.AsNoTracking();
        }

        var subscriptions = await query.ToListAsync(ct);
        return subscriptions
            .OrderBy(s => s.CreatedAt)
            .ThenBy(s => s.Id)
            .ToList();
    }

    private static PushSubscriptionDto ToDto(PushSubscription subscription) =>
        new(subscription.Id, subscription.DeviceLabel, subscription.CreatedAt, subscription.UpdatedAt);

    private static bool IsValidEndpoint(string endpoint) =>
        Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) &&
        uri.Scheme == Uri.UriSchemeHttps &&
        !string.IsNullOrWhiteSpace(uri.Host);

    private static bool IsValidBase64UrlKey(string value, int expectedBytes)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return false;
        }

        try
        {
            var decoded = WebEncoders.Base64UrlDecode(value);
            return decoded.Length == expectedBytes;
        }
        catch (FormatException)
        {
            return false;
        }
    }

    private static string NormalizeDeviceLabel(string? label)
    {
        var trimmed = (label ?? string.Empty).Trim();
        if (trimmed.Length == 0)
        {
            return "This device";
        }

        return trimmed.Length <= MaxDeviceLabelLength
            ? trimmed
            : trimmed[..MaxDeviceLabelLength];
    }
}
