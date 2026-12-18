using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Options;
using WebPush;
using WebPushSubscription = WebPush.PushSubscription;

namespace Atrium.Api.Notifications;

/// <summary>
/// Concrete <see cref="IPushSender"/> backed by the Web Push protocol
/// (encrypted payload + VAPID authorization) using self-hosted keys.
/// </summary>
public sealed class WebPushSender : IPushSender
{
    public const string HttpClientName = "WebPush";

    private static readonly JsonSerializerOptions PayloadJsonOptions = new(JsonSerializerDefaults.Web);

    private readonly PushOptions _options;
    private readonly IHttpClientFactory _httpClientFactory;

    public WebPushSender(IOptions<PushOptions> options, IHttpClientFactory httpClientFactory)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(httpClientFactory);
        _options = options.Value;
        _httpClientFactory = httpClientFactory;
    }

    public bool IsConfigured
    {
        get
        {
            if (!_options.HasKeyMaterial)
            {
                return false;
            }

            try
            {
                VapidHelper.ValidatePublicKey(_options.VapidPublicKey!);
                VapidHelper.ValidatePrivateKey(_options.VapidPrivateKey!);
                VapidHelper.ValidateSubject(_options.ResolvedSubject);
                return true;
            }
            catch (Exception ex) when (ex is ArgumentException or FormatException)
            {
                return false;
            }
        }
    }

    public async Task<PushSendResult> SendAsync(
        PushTarget target,
        PushPayload payload,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(target);
        ArgumentNullException.ThrowIfNull(payload);

        if (!IsConfigured)
        {
            return new PushSendResult(PushSendOutcome.Failed, null, "Push notifications are not configured.");
        }

        var subscription = new WebPushSubscription(target.Endpoint, target.P256dh, target.Auth);
        var vapidDetails = new VapidDetails(
            _options.ResolvedSubject,
            _options.VapidPublicKey!,
            _options.VapidPrivateKey!);
        var options = new Dictionary<string, object>
        {
            ["vapidDetails"] = vapidDetails,
            ["TTL"] = 3600,
        };

        var serializedPayload = JsonSerializer.Serialize(payload, PayloadJsonOptions);

        try
        {
            using var client = new WebPushClient(_httpClientFactory.CreateClient(HttpClientName));
            await client.SendNotificationAsync(subscription, serializedPayload, options, ct);
            return new PushSendResult(PushSendOutcome.Sent);
        }
        catch (WebPushException ex)
        {
            var statusCode = (int?)ex.StatusCode;
            return ex.StatusCode switch
            {
                HttpStatusCode.Gone => new PushSendResult(PushSendOutcome.Gone, statusCode),
                HttpStatusCode.NotFound => new PushSendResult(PushSendOutcome.NotFound, statusCode),
                _ => new PushSendResult(PushSendOutcome.Failed, statusCode, ex.Message),
            };
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            return new PushSendResult(PushSendOutcome.Failed, null, ex.Message);
        }
    }
}
