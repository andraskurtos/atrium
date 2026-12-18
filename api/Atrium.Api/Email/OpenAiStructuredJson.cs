using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Atrium.Api.Chat;

namespace Atrium.Api.Email;

/// <summary>
/// Shared OpenAI-compatible structured JSON call helper used by the scheduled
/// email workflows (digest and change extraction). Resolves the chat
/// completions URL, performs the non-streaming model HTTP call, extracts the
/// choice content, strips an optional Markdown fence, and deserializes the
/// result while letting callers keep their own logging.
/// </summary>
public static class OpenAiStructuredJson
{
    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static string ResolveChatCompletionsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        return trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : $"{trimmed}/chat/completions";
    }

    public static string StripMarkdownFence(string json)
    {
        var trimmed = json.Trim();
        if (trimmed.StartsWith("```", StringComparison.Ordinal))
        {
            var firstNewline = trimmed.IndexOf('\n');
            if (firstNewline >= 0)
            {
                trimmed = trimmed[(firstNewline + 1)..];
            }

            var lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
            if (lastFence >= 0)
            {
                trimmed = trimmed[..lastFence];
            }
        }

        return trimmed.Trim();
    }

    public static string? Truncate(string? value, int maxLen)
    {
        if (string.IsNullOrEmpty(value))
        {
            return value;
        }

        return value.Length <= maxLen ? value : value[..maxLen];
    }

    public static async Task<T?> CallAsync<T>(
        IHttpClientFactory httpClientFactory,
        ResolvedChatModel model,
        string systemPrompt,
        string userContent,
        Action<int> onHttpFailure,
        Action<string> onCallFailure,
        Action<string> onInvalidJson,
        CancellationToken ct)
        where T : class
    {
        var url = ResolveChatCompletionsUrl(model.BaseUrl);
        var body = new
        {
            model = model.ModelId,
            stream = false,
            messages = new object[]
            {
                new { role = "system", content = systemPrompt },
                new { role = "user", content = userContent },
            },
        };

        try
        {
            var client = httpClientFactory.CreateClient(OpenAiChatService.HttpClientName);
            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Content = new StringContent(
                JsonSerializer.Serialize(body, JsonOptions),
                Encoding.UTF8,
                "application/json");
            if (!string.IsNullOrWhiteSpace(model.ApiKey))
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", model.ApiKey);
            }

            using var response = await client.SendAsync(request, ct);
            var responseText = await response.Content.ReadAsStringAsync(ct);
            if (!response.IsSuccessStatusCode)
            {
                onHttpFailure((int)response.StatusCode);
                return null;
            }

            var json = ExtractContent(responseText);
            json = StripMarkdownFence(json);
            try
            {
                return JsonSerializer.Deserialize<T>(json, JsonOptions);
            }
            catch (JsonException)
            {
                onInvalidJson(json);
                return null;
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            onCallFailure(ex.Message);
            return null;
        }
    }

    private static string ExtractContent(string responseText)
    {
        try
        {
            using var doc = JsonDocument.Parse(responseText);
            if (doc.RootElement.TryGetProperty("choices", out var choices)
                && choices.ValueKind == JsonValueKind.Array
                && choices.GetArrayLength() > 0
                && choices[0].TryGetProperty("message", out var message)
                && message.TryGetProperty("content", out var content))
            {
                return content.GetString() ?? responseText;
            }
        }
        catch (JsonException)
        {
            return responseText;
        }

        return responseText;
    }
}
