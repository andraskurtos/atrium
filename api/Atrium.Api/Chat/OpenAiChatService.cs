using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Email;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.Proposals;
using Atrium.Api.Recipes;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Chat;

public sealed partial class OpenAiChatService(
    IHttpClientFactory httpClientFactory,
    KnowledgeReadService knowledge,
    KnowledgeWriteService writeService,
    RecipeService recipeService,
    LearningService learningService,
    LearnHarnessService learnHarnessService,
    MasteryService masteryService,
    KnowledgeGraphService graphService,
    ChatAttachmentService attachmentService,
    WebToolsService webToolsService,
    PlotRunnerService plotRunnerService,
    EmailReadService emailReadService,
    ProposalService proposalService,
    AppDbContext db,
    ILogger<OpenAiChatService> logger)
{
    public const string HttpClientName = "AtriumOpenAiChat";
    private const int MaxToolRounds = 16;
    private const int MaxToolOutputChars = 24_000;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public async Task<ChatStreamSummary> StreamChatAsync(
        ClaimsPrincipal principal,
        Guid userId,
        string inferenceBaseUrl,
        string model,
        string? apiKey,
        IReadOnlyList<ChatMessageInput> messages,
        Guid? courseId,
        string? courseName,
        Func<object, Task> writeEventAsync,
        CancellationToken ct,
        Guid? threadId = null,
        bool supportsVision = false,
        string userTimezone = "UTC",
        bool enableWebSearch = true,
        bool allowWriteTools = true,
        bool enableEmailRead = false,
        bool allowEmailSuggestions = false)
    {
        var citations = new Dictionary<(string SourceType, Guid Id), ChatCitationDto>();
        var totalAssistantText = new StringBuilder();
        var totalReasoningText = new StringBuilder();

        var enablePlotRunner = plotRunnerService.IsEnabled;
        var systemPrompt = BuildSystemPrompt(courseId, courseName, enableWebSearch, allowWriteTools, enablePlotRunner, enableEmailRead, allowEmailSuggestions);
        if (threadId.HasValue)
        {
            var manifest = await attachmentService.BuildThreadManifestAsync(userId, threadId.Value, ct);
            if (!string.IsNullOrWhiteSpace(manifest))
            {
                systemPrompt = systemPrompt + "\n\n" + manifest;
            }
        }

        var conversation = await BuildConversationWithImagesAsync(
            userId,
            threadId,
            systemPrompt,
            messages,
            supportsVision,
            ct);

        var tools = BuildToolsSchema(courseId.HasValue, enableWebSearch, allowWriteTools, enablePlotRunner, enableEmailRead, allowEmailSuggestions);
        var endpointUrl = ResolveCompletionsUrl(inferenceBaseUrl);
        var client = httpClientFactory.CreateClient(HttpClientName);
        var needsParagraphBreak = false;

        async Task EmitTrackedEventAsync(object evt)
        {
            if (evt is DeltaEvent delta)
            {
                if (needsParagraphBreak)
                {
                    needsParagraphBreak = false;
                    totalAssistantText.Append("\n\n");
                    await writeEventAsync(new DeltaEvent("\n\n"));
                }

                totalAssistantText.Append(delta.Text);
                await writeEventAsync(delta);
                return;
            }

            if (evt is ReasoningEvent reasoning)
            {
                totalReasoningText.Append(reasoning.Text);
                await writeEventAsync(reasoning);
                return;
            }

            await writeEventAsync(evt);
        }

        for (var round = 0; round < MaxToolRounds; round++)
        {
            var isLastRound = round == MaxToolRounds - 1;
            var payload = new JsonObject
            {
                ["model"] = model,
                ["messages"] = new JsonArray(conversation.Select(m => m.DeepClone()).ToArray()),
                ["stream"] = true,
            };

            if (!isLastRound)
            {
                payload["tools"] = tools.DeepClone();
                payload["tool_choice"] = "auto";
            }

            var roundResult = await SendStreamingRoundAsync(client, endpointUrl, apiKey, payload, EmitTrackedEventAsync, ct);

            // If the provider rejected tool-calling on the first round, gracefully fall back to single-shot RAG
            if (!roundResult.Success
                && round == 0
                && !isLastRound
                && roundResult.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.UnprocessableEntity or HttpStatusCode.NotFound)
            {
                await writeEventAsync(new { type = "status", message = "Searching knowledge base…" });
                var ragContext = await BuildFallbackRagContextAsync(principal, messages[^1].Content, courseId, citations, ct);
                var fallbackMessages = new JsonArray
                {
                    new JsonObject
                    {
                        ["role"] = "system",
                        ["content"] = BuildSystemPrompt(courseId, courseName, enableWebSearch, allowWriteTools, enablePlotRunner, enableEmailRead) + "\n\nRelevant context from Atrium:\n" + ragContext,
                    },
                };
                foreach (var msg in messages)
                {
                    fallbackMessages.Add(new JsonObject
                    {
                        ["role"] = msg.Role,
                        ["content"] = msg.Content,
                    });
                }

                var fallbackPayload = new JsonObject
                {
                    ["model"] = model,
                    ["messages"] = fallbackMessages,
                    ["stream"] = true,
                };

                var fallbackResult = await SendStreamingRoundAsync(client, endpointUrl, apiKey, fallbackPayload, EmitTrackedEventAsync, ct);
                if (!fallbackResult.Success)
                {
                    await writeEventAsync(new { type = "error", message = fallbackResult.ErrorMessage ?? "Inference request failed." });
                    return new ChatStreamSummary(
                        totalAssistantText.ToString(),
                        totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
                        citations.Values.ToList(),
                        HadError: true);
                }

                if (citations.Count > 0)
                {
                    await writeEventAsync(new { type = "citations", citations = citations.Values.ToList() });
                }

                await writeEventAsync(new { type = "done" });
                return new ChatStreamSummary(
                    totalAssistantText.ToString(),
                    totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
                    citations.Values.ToList(),
                    HadError: false);
            }

            if (!roundResult.Success)
            {
                await writeEventAsync(new { type = "error", message = roundResult.ErrorMessage ?? "Inference request failed." });
                return new ChatStreamSummary(
                    totalAssistantText.ToString(),
                    totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
                    citations.Values.ToList(),
                    HadError: true);
            }

            if (roundResult.ToolCalls.Count == 0)
            {
                if (citations.Count > 0)
                {
                    await writeEventAsync(new { type = "citations", citations = citations.Values.ToList() });
                }

                await writeEventAsync(new { type = "done" });
                return new ChatStreamSummary(
                    totalAssistantText.ToString(),
                    totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
                    citations.Values.ToList(),
                    HadError: false);
            }

            conversation.Add(BuildAssistantToolCallsTurn(roundResult, ref needsParagraphBreak));

            foreach (var tc in roundResult.ToolCalls)
            {
                await writeEventAsync(new { type = "status", message = DescribeToolStatus(tc.Name, courseName) });
                var toolOutput = await ExecuteToolAsync(principal, userId, threadId, userTimezone, enableWebSearch, allowWriteTools, enableEmailRead, allowEmailSuggestions, tc.Name, tc.Arguments, courseId, citations, writeEventAsync, ct);
                if (toolOutput.Length > MaxToolOutputChars)
                {
                    toolOutput = toolOutput[..MaxToolOutputChars] + "\n...[truncated]";
                }

                conversation.Add(new JsonObject
                {
                    ["role"] = "tool",
                    ["tool_call_id"] = tc.Id,
                    ["content"] = toolOutput,
                });
            }
        }

        if (citations.Count > 0)
        {
            await writeEventAsync(new { type = "citations", citations = citations.Values.ToList() });
        }

        await writeEventAsync(new { type = "done" });
        return new ChatStreamSummary(
            totalAssistantText.ToString(),
            totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
            citations.Values.ToList(),
            HadError: false);
    }

    public async Task<ChatStreamSummary> StreamLearnChatAsync(
        ClaimsPrincipal principal,
        Guid userId,
        Data.Entities.LearnSession session,
        string inferenceBaseUrl,
        string model,
        string? apiKey,
        IReadOnlyList<ChatMessageInput> messages,
        Func<object, Task> writeEventAsync,
        CancellationToken ct,
        bool supportsVision = false,
        string userTimezone = "UTC",
        bool enableWebSearch = true,
        string? pageQaSummary = null,
        string? eventKind = null)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(messages);

        var citations = new Dictionary<(string SourceType, Guid Id), ChatCitationDto>();
        var totalAssistantText = new StringBuilder();
        var totalReasoningText = new StringBuilder();

        var enablePlotRunner = plotRunnerService.IsEnabled;
        var learnScope = await learnHarnessService.BuildScopeFilterAsync(userId, session, ct);
        var effectiveWebSearch = enableWebSearch && learnScope.AllowWebSearch;

        var sourceManifest = await learnHarnessService.BuildSourceManifestAsync(userId, session, learnScope, ct);
        var threadManifest = await attachmentService.BuildThreadManifestAsync(userId, session.ChatThreadId, ct);
        var combinedManifest = string.IsNullOrWhiteSpace(threadManifest)
            ? sourceManifest
            : string.IsNullOrWhiteSpace(sourceManifest)
                ? threadManifest
                : sourceManifest + "\n\n" + threadManifest;

        var systemPrompt = learnHarnessService.BuildSystemPrompt(
            session,
            learnScope,
            combinedManifest,
            pageQaSummary,
            effectiveWebSearch,
            enablePlotRunner);

        var conversation = await BuildConversationWithImagesAsync(
            userId,
            session.ChatThreadId,
            systemPrompt,
            messages,
            supportsVision,
            ct);

        var tools = learnHarnessService.BuildToolsForStage(
            session,
            learnScope,
            effectiveWebSearch,
            enablePlotRunner);

        var endpointUrl = ResolveCompletionsUrl(inferenceBaseUrl);
        var client = httpClientFactory.CreateClient(HttpClientName);
        var needsParagraphBreak = false;
        var pauseAfterQuiz = false;

        async Task EmitTrackedEventAsync(object evt)
        {
            if (evt is DeltaEvent delta)
            {
                if (needsParagraphBreak)
                {
                    needsParagraphBreak = false;
                    totalAssistantText.Append("\n\n");
                    await writeEventAsync(new DeltaEvent("\n\n"));
                }

                totalAssistantText.Append(delta.Text);
                await writeEventAsync(delta);
                return;
            }

            if (evt is ReasoningEvent reasoning)
            {
                totalReasoningText.Append(reasoning.Text);
                await writeEventAsync(reasoning);
                return;
            }

            await writeEventAsync(evt);
        }

        for (var round = 0; round < MaxToolRounds; round++)
        {
            var isLastRound = round == MaxToolRounds - 1;
            var payload = new JsonObject
            {
                ["model"] = model,
                ["messages"] = new JsonArray(conversation.Select(m => m.DeepClone()).ToArray()),
                ["stream"] = true,
            };

            if (!isLastRound && !pauseAfterQuiz)
            {
                payload["tools"] = tools.DeepClone();
                payload["tool_choice"] = "auto";
            }

            var roundResult = await SendStreamingRoundAsync(client, endpointUrl, apiKey, payload, EmitTrackedEventAsync, ct);
            if (!roundResult.Success)
            {
                await writeEventAsync(new { type = "error", message = roundResult.ErrorMessage ?? "Inference request failed." });
                return new ChatStreamSummary(
                    totalAssistantText.ToString(),
                    totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
                    citations.Values.ToList(),
                    HadError: true);
            }

            if (roundResult.ToolCalls.Count == 0)
            {
                foreach (var webCit in LearnCitationSanitizer.ExtractWebCitations(totalAssistantText.ToString()))
                {
                    citations.TryAdd(("web", webCit.Id), webCit);
                }

                if (citations.Count > 0)
                {
                    await writeEventAsync(new { type = "citations", citations = citations.Values.ToList() });
                }

                await writeEventAsync(new { type = "done" });
                return new ChatStreamSummary(
                    totalAssistantText.ToString(),
                    totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
                    citations.Values.ToList(),
                    HadError: false);
            }

            conversation.Add(BuildAssistantToolCallsTurn(roundResult, ref needsParagraphBreak));

            var refreshStageContext = false;
            foreach (var tc in roundResult.ToolCalls)
            {
                string toolOutput;
                if (LearnHarnessService.IsLearnTool(tc.Name))
                {
                    await writeEventAsync(new { type = "status", message = LearnHarnessService.DescribeLearnToolStatus(tc.Name) });
                    try
                    {
                        using var argsDoc = JsonDocument.Parse(string.IsNullOrWhiteSpace(tc.Arguments) ? "{}" : tc.Arguments);
                        var execRes = await learnHarnessService.ExecuteLearnToolAsync(
                            principal,
                            userId,
                            session,
                            learnScope,
                            tc.Name,
                            argsDoc.RootElement,
                            citations,
                            writeEventAsync,
                            ct,
                            eventKind);
                        toolOutput = execRes.OutputJson;
                        if (execRes.PauseAfterTurn)
                        {
                            pauseAfterQuiz = true;
                        }

                        if (execRes.RefreshPromptAndTools)
                        {
                            refreshStageContext = true;
                        }
                    }
                    catch (JsonException)
                    {
                        toolOutput = JsonSerializer.Serialize(new { error = "Invalid JSON arguments." }, JsonOptions);
                    }
                    catch (Exception ex) when (ex is not OperationCanceledException)
                    {
                        toolOutput = JsonSerializer.Serialize(new { error = $"Tool '{tc.Name}' failed: {ex.Message}" }, JsonOptions);
                    }
                }
                else
                {
                    await writeEventAsync(new { type = "status", message = DescribeToolStatus(tc.Name, session.Title) });
                    toolOutput = await ExecuteToolAsync(
                        principal,
                        userId,
                        session.ChatThreadId,
                        userTimezone,
                        effectiveWebSearch,
                        allowWriteTools: false,
                        enableEmailRead: false,
                        allowEmailSuggestions: false,
                        tc.Name,
                        tc.Arguments,
                        lockedCourseId: null,
                        citations,
                        writeEventAsync,
                        ct,
                        learnScope: learnScope,
                        learnSession: session);
                }

                if (toolOutput.Length > MaxToolOutputChars)
                {
                    toolOutput = toolOutput[..MaxToolOutputChars] + "\n...[truncated]";
                }

                conversation.Add(new JsonObject
                {
                    ["role"] = "tool",
                    ["tool_call_id"] = tc.Id,
                    ["content"] = toolOutput,
                });
            }

            if (refreshStageContext)
            {
                conversation[0]["content"] = learnHarnessService.BuildSystemPrompt(
                    session,
                    learnScope,
                    combinedManifest,
                    pageQaSummary,
                    effectiveWebSearch,
                    enablePlotRunner);
                tools = learnHarnessService.BuildToolsForStage(
                    session,
                    learnScope,
                    effectiveWebSearch,
                    enablePlotRunner);
            }
        }

        if (citations.Count > 0)
        {
            await writeEventAsync(new { type = "citations", citations = citations.Values.ToList() });
        }

        await writeEventAsync(new { type = "done" });
        return new ChatStreamSummary(
            totalAssistantText.ToString(),
            totalReasoningText.Length > 0 ? totalReasoningText.ToString() : null,
            citations.Values.ToList(),
            HadError: false);
    }

    private static JsonObject BuildAssistantToolCallsTurn(StreamRoundResult roundResult, ref bool needsParagraphBreak)
    {
        var toolCallsArray = new JsonArray();
        foreach (var tc in roundResult.ToolCalls)
        {
            var tcObj = new JsonObject
            {
                ["id"] = tc.Id,
                ["type"] = "function",
                ["function"] = new JsonObject
                {
                    ["name"] = tc.Name,
                    ["arguments"] = tc.Arguments,
                },
            };
            if (tc.ExtraContent is not null)
            {
                tcObj["extra_content"] = tc.ExtraContent.DeepClone();
            }

            if (!string.IsNullOrEmpty(tc.ThoughtSignature))
            {
                tcObj["thought_signature"] = tc.ThoughtSignature;
            }

            toolCallsArray.Add(tcObj);
        }

        var assistantTurn = new JsonObject
        {
            ["role"] = "assistant",
            ["tool_calls"] = toolCallsArray,
        };
        if (roundResult.ExtraContent is not null)
        {
            assistantTurn["extra_content"] = roundResult.ExtraContent.DeepClone();
        }

        if (roundResult.ReasoningDetails is not null && roundResult.ReasoningDetails.Count > 0)
        {
            assistantTurn["reasoning_details"] = roundResult.ReasoningDetails.DeepClone();
        }

        if (!string.IsNullOrEmpty(roundResult.AssistantText))
        {
            assistantTurn["content"] = roundResult.AssistantText;
            if (!roundResult.AssistantText.EndsWith("\n\n", StringComparison.Ordinal))
            {
                needsParagraphBreak = true;
            }
        }

        return assistantTurn;
    }

    private async Task<List<JsonObject>> BuildConversationWithImagesAsync(
        Guid userId,
        Guid? threadId,
        string systemPrompt,
        IReadOnlyList<ChatMessageInput> messages,
        bool supportsVision,
        CancellationToken ct)
    {
        var conversation = new List<JsonObject>
        {
            new()
            {
                ["role"] = "system",
                ["content"] = systemPrompt,
            },
        };

        var userImagesByTurn = await LoadUserTurnImagesAsync(userId, threadId, ct);
        var userTurnIndices = new List<int>();
        for (var i = 0; i < messages.Count; i++)
        {
            if (messages[i].Role == "user") userTurnIndices.Add(i);
        }

        // Pre-allocate image data URLs newest-first up to the 8 MB history budget when vision is enabled
        var resolvedImageParts = new Dictionary<int, List<(string FileName, string? DataUrl)>>();
        long remainingBudget = ChatAttachmentService.MaxHistoryImageBudgetBytes;
        for (var uIdx = userTurnIndices.Count - 1; uIdx >= 0; uIdx--)
        {
            var msgIdx = userTurnIndices[uIdx];
            if (!userImagesByTurn.TryGetValue(uIdx, out var imgs) || imgs.Count == 0) continue;

            var list = new List<(string FileName, string? DataUrl)>(imgs.Count);
            foreach (var img in imgs)
            {
                if (supportsVision && img.SizeBytes <= remainingBudget)
                {
                    var (dataUrl, byteLen) = await attachmentService.LoadImageDataUrlAsync(img, ct);
                    if (dataUrl is not null && byteLen <= remainingBudget)
                    {
                        remainingBudget -= byteLen;
                        list.Add((img.FileName, dataUrl));
                        continue;
                    }
                }

                list.Add((img.FileName, null));
            }

            resolvedImageParts[msgIdx] = list;
        }

        for (var i = 0; i < messages.Count; i++)
        {
            var msg = messages[i];
            if (resolvedImageParts.TryGetValue(i, out var imgList) && imgList.Count > 0)
            {
                var inlineImages = imgList.Where(x => x.DataUrl is not null).ToList();
                var textPlaceholders = imgList.Where(x => x.DataUrl is null).Select(x => $"[Image attached: {x.FileName}]").ToList();
                var augmentedText = textPlaceholders.Count > 0
                    ? msg.Content + "\n" + string.Join("\n", textPlaceholders)
                    : msg.Content;

                if (inlineImages.Count > 0)
                {
                    var parts = new JsonArray
                    {
                        new JsonObject
                        {
                            ["type"] = "text",
                            ["text"] = augmentedText,
                        },
                    };
                    foreach (var (_, dataUrl) in inlineImages)
                    {
                        parts.Add(new JsonObject
                        {
                            ["type"] = "image_url",
                            ["image_url"] = new JsonObject { ["url"] = dataUrl },
                        });
                    }

                    conversation.Add(new JsonObject
                    {
                        ["role"] = msg.Role,
                        ["content"] = parts,
                    });
                    continue;
                }

                conversation.Add(new JsonObject
                {
                    ["role"] = msg.Role,
                    ["content"] = augmentedText,
                });
                continue;
            }

            conversation.Add(new JsonObject
            {
                ["role"] = msg.Role,
                ["content"] = msg.Content,
            });
        }

        return conversation;
    }

    private sealed record DeltaEvent(string Text)
    {
        public string Type { get; } = "delta";
    }

    private sealed record ReasoningEvent(string Text)
    {
        public string Type { get; } = "reasoning";
    }

    private sealed record AccumulatedToolCall(
        string Id,
        string Name,
        string Arguments,
        JsonNode? ExtraContent = null,
        string? ThoughtSignature = null);

    private sealed record StreamRoundResult(
        bool Success,
        HttpStatusCode? StatusCode,
        string? ErrorMessage,
        string AssistantText,
        List<AccumulatedToolCall> ToolCalls,
        JsonNode? ExtraContent = null,
        JsonArray? ReasoningDetails = null);

    private async Task<StreamRoundResult> SendStreamingRoundAsync(
        HttpClient client,
        string endpointUrl,
        string? apiKey,
        JsonObject payload,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, endpointUrl);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (!string.IsNullOrWhiteSpace(apiKey))
        {
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        }

        req.Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json");

        HttpResponseMessage res;
        try
        {
            res = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        }
        catch (HttpRequestException ex)
        {
            LogInferenceRequestFailed(logger, ex);
            return new StreamRoundResult(false, null, $"Could not reach inference server: {ex.Message}", string.Empty, []);
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            return new StreamRoundResult(false, HttpStatusCode.GatewayTimeout, "Inference server timed out.", string.Empty, []);
        }

        using (res)
        {
            if (!res.IsSuccessStatusCode)
            {
                var errBody = await res.Content.ReadAsStringAsync(ct);
                var snippet = errBody.Length > 300 ? errBody[..300] : errBody;
                return new StreamRoundResult(
                    false,
                    res.StatusCode,
                    $"Inference server returned {(int)res.StatusCode}: {snippet}",
                    string.Empty,
                    []);
            }

            var contentType = res.Content.Headers.ContentType?.MediaType ?? string.Empty;
            if (!contentType.Contains("event-stream", StringComparison.OrdinalIgnoreCase))
            {
                // Some OpenAI-compatible servers ignore stream:true and return a single JSON completion
                var json = await res.Content.ReadAsStringAsync(ct);
                return await ParseNonStreamingResponseAsync(json, writeEventAsync);
            }

            var assistantText = new StringBuilder();
            var toolBuilders = new SortedDictionary<int, (string Id, string Name, StringBuilder Args, JsonNode? ExtraContent, string? ThoughtSignature)>();
            JsonNode? messageExtraContent = null;
            JsonArray? reasoningDetails = null;
            var thinkSplitter = new ThinkTagSplitter();

            await using var stream = await res.Content.ReadAsStreamAsync(ct);
            using var reader = new StreamReader(stream, Encoding.UTF8);

            while (await reader.ReadLineAsync(ct) is { } line)
            {
                ct.ThrowIfCancellationRequested();
                if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;

                var data = line["data:".Length..].Trim();
                if (string.IsNullOrEmpty(data) || data == "[DONE]") continue;

                try
                {
                    using var doc = JsonDocument.Parse(data);
                    if (!doc.RootElement.TryGetProperty("choices", out var choices)
                        || choices.ValueKind != JsonValueKind.Array
                        || choices.GetArrayLength() == 0)
                    {
                        continue;
                    }

                    var choice = choices[0];
                    if (!choice.TryGetProperty("delta", out var delta) || delta.ValueKind != JsonValueKind.Object)
                    {
                        continue;
                    }

                    var reasoningChunk = ExtractReasoningString(delta);
                    if (!string.IsNullOrEmpty(reasoningChunk))
                    {
                        await writeEventAsync(new ReasoningEvent(reasoningChunk));
                    }

                    if (delta.TryGetProperty("content", out var contentEl)
                        && contentEl.ValueKind == JsonValueKind.String)
                    {
                        var chunk = contentEl.GetString();
                        if (!string.IsNullOrEmpty(chunk))
                        {
                            foreach (var (isReasoning, textPart) in thinkSplitter.Feed(chunk))
                            {
                                if (isReasoning)
                                {
                                    await writeEventAsync(new ReasoningEvent(textPart));
                                }
                                else
                                {
                                    assistantText.Append(textPart);
                                    await writeEventAsync(new DeltaEvent(textPart));
                                }
                            }
                        }
                    }

                    if (delta.TryGetProperty("extra_content", out var msgExtraEl) && msgExtraEl.ValueKind != JsonValueKind.Null)
                    {
                        messageExtraContent = JsonNode.Parse(msgExtraEl.GetRawText());
                    }

                    if (delta.TryGetProperty("reasoning_details", out var rdEl) && rdEl.ValueKind == JsonValueKind.Array)
                    {
                        reasoningDetails ??= [];
                        foreach (var item in rdEl.EnumerateArray())
                        {
                            var node = JsonNode.Parse(item.GetRawText());
                            if (node is not null) reasoningDetails.Add(node);
                        }
                    }

                    if (delta.TryGetProperty("tool_calls", out var tcArray) && tcArray.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var tcEl in tcArray.EnumerateArray())
                        {
                            var idx = tcEl.TryGetProperty("index", out var idxEl) && idxEl.TryGetInt32(out var parsedIdx)
                                ? parsedIdx
                                : 0;

                            if (!toolBuilders.TryGetValue(idx, out var builder))
                            {
                                builder = (string.Empty, string.Empty, new StringBuilder(), null, null);
                            }

                            if (tcEl.TryGetProperty("id", out var idEl) && idEl.ValueKind == JsonValueKind.String)
                            {
                                var idVal = idEl.GetString();
                                if (!string.IsNullOrEmpty(idVal)) builder.Id = idVal;
                            }

                            if (tcEl.TryGetProperty("extra_content", out var tcExtraEl) && tcExtraEl.ValueKind != JsonValueKind.Null)
                            {
                                builder.ExtraContent = JsonNode.Parse(tcExtraEl.GetRawText());
                            }

                            if (tcEl.TryGetProperty("thought_signature", out var tsEl) && tsEl.ValueKind == JsonValueKind.String)
                            {
                                var tsVal = tsEl.GetString();
                                if (!string.IsNullOrEmpty(tsVal)) builder.ThoughtSignature = tsVal;
                            }

                            if (tcEl.TryGetProperty("function", out var fnEl) && fnEl.ValueKind == JsonValueKind.Object)
                            {
                                if (fnEl.TryGetProperty("name", out var nameEl) && nameEl.ValueKind == JsonValueKind.String)
                                {
                                    var nameVal = nameEl.GetString();
                                    if (!string.IsNullOrEmpty(nameVal)) builder.Name += nameVal;
                                }

                                if (fnEl.TryGetProperty("arguments", out var argsEl) && argsEl.ValueKind == JsonValueKind.String)
                                {
                                    var argsVal = argsEl.GetString();
                                    if (!string.IsNullOrEmpty(argsVal)) builder.Args.Append(argsVal);
                                }
                            }

                            toolBuilders[idx] = builder;
                        }
                    }
                }
                catch (JsonException)
                {
                    // Skip malformed SSE frame
                }
            }

            foreach (var (isReasoning, textPart) in thinkSplitter.Flush())
            {
                if (isReasoning)
                {
                    await writeEventAsync(new ReasoningEvent(textPart));
                }
                else
                {
                    assistantText.Append(textPart);
                    await writeEventAsync(new DeltaEvent(textPart));
                }
            }

            var finalizedCalls = toolBuilders
                .Where(kvp => !string.IsNullOrWhiteSpace(kvp.Value.Name))
                .Select((kvp, i) => new AccumulatedToolCall(
                    string.IsNullOrWhiteSpace(kvp.Value.Id) ? $"call_{i}" : kvp.Value.Id,
                    kvp.Value.Name,
                    kvp.Value.Args.Length == 0 ? "{}" : kvp.Value.Args.ToString(),
                    kvp.Value.ExtraContent,
                    kvp.Value.ThoughtSignature))
                .ToList();

            return new StreamRoundResult(true, res.StatusCode, null, assistantText.ToString(), finalizedCalls, messageExtraContent, reasoningDetails);
        }
    }

    private static async Task<StreamRoundResult> ParseNonStreamingResponseAsync(
        string json,
        Func<object, Task> writeEventAsync)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var message = doc.RootElement.GetProperty("choices")[0].GetProperty("message");
            var text = message.TryGetProperty("content", out var cEl) && cEl.ValueKind == JsonValueKind.String
                ? cEl.GetString() ?? string.Empty
                : string.Empty;

            JsonNode? messageExtraContent = message.TryGetProperty("extra_content", out var msgExtraEl) && msgExtraEl.ValueKind != JsonValueKind.Null
                ? JsonNode.Parse(msgExtraEl.GetRawText())
                : null;
            JsonArray? reasoningDetails = message.TryGetProperty("reasoning_details", out var rdEl) && rdEl.ValueKind == JsonValueKind.Array
                ? JsonNode.Parse(rdEl.GetRawText()) as JsonArray
                : null;

            var calls = new List<AccumulatedToolCall>();
            if (message.TryGetProperty("tool_calls", out var tcEl) && tcEl.ValueKind == JsonValueKind.Array)
            {
                var i = 0;
                foreach (var item in tcEl.EnumerateArray())
                {
                    var id = item.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? $"call_{i}" : $"call_{i}";
                    var fn = item.GetProperty("function");
                    var name = fn.GetProperty("name").GetString() ?? string.Empty;
                    var args = fn.TryGetProperty("arguments", out var aEl) ? aEl.GetString() ?? "{}" : "{}";
                    var extraContent = item.TryGetProperty("extra_content", out var ecEl) && ecEl.ValueKind != JsonValueKind.Null
                        ? JsonNode.Parse(ecEl.GetRawText())
                        : null;
                    var thoughtSig = item.TryGetProperty("thought_signature", out var tsEl) && tsEl.ValueKind == JsonValueKind.String
                        ? tsEl.GetString()
                        : null;
                    if (!string.IsNullOrWhiteSpace(name))
                    {
                        calls.Add(new AccumulatedToolCall(id, name, args, extraContent, thoughtSig));
                    }

                    i++;
                }
            }

            var reasoning = ExtractReasoningString(message);
            if (!string.IsNullOrEmpty(reasoning))
            {
                await writeEventAsync(new ReasoningEvent(reasoning));
            }

            var cleanedText = new StringBuilder();
            if (calls.Count == 0 && !string.IsNullOrEmpty(text))
            {
                var splitter = new ThinkTagSplitter();
                foreach (var (isReasoning, part) in splitter.Feed(text).Concat(splitter.Flush()))
                {
                    if (isReasoning)
                    {
                        await writeEventAsync(new ReasoningEvent(part));
                    }
                    else
                    {
                        cleanedText.Append(part);
                        await writeEventAsync(new DeltaEvent(part));
                    }
                }
            }

            return new StreamRoundResult(true, HttpStatusCode.OK, null, cleanedText.Length > 0 ? cleanedText.ToString() : text, calls, messageExtraContent, reasoningDetails);
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException)
        {
            return new StreamRoundResult(false, HttpStatusCode.BadGateway, "Unexpected response format from inference server.", string.Empty, []);
        }
    }

    private static readonly HashSet<string> WriteToolNames = new(StringComparer.Ordinal)
    {
        "create_note",
        "update_note",
        "extract_pdf_images",
        "create_checklist_item",
        "toggle_checklist_item",
        "create_event",
        "create_course",
        "create_activity",
        "create_activity_item",
        "create_activity_items",
        "create_quiz",
        "create_flashcards",
        "create_explainer",
        "update_explainer",
        "patch_explainer",
        "create_recipe",
        "update_recipe",
        "create_curriculum",
        "update_curriculum_structure",
    };

    private async Task<string> ExecuteToolAsync(
        ClaimsPrincipal principal,
        Guid userId,
        Guid? threadId,
        string userTimezone,
        bool enableWebSearch,
        bool allowWriteTools,
        bool enableEmailRead,
        bool allowEmailSuggestions,
        string toolName,
        string argumentsJson,
        Guid? lockedCourseId,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct,
        LearnScopeFilter? learnScope = null,
        Data.Entities.LearnSession? learnSession = null)
    {
        if (!enableWebSearch && toolName is "web_search" or "fetch_url" && learnScope is not null)
        {
            return JsonSerializer.Serialize(new { error = "Web tools are disabled for this Learn session." }, JsonOptions);
        }

        if (!allowWriteTools && learnScope is null && WriteToolNames.Contains(toolName))
        {
            return JsonSerializer.Serialize(new { error = "Write tools are disabled (chat is in Read-only mode)." }, JsonOptions);
        }

        if (!allowEmailSuggestions && string.Equals(toolName, "propose_change", StringComparison.Ordinal))
        {
            return JsonSerializer.Serialize(new { error = "Email suggestions are disabled for this chat." }, JsonOptions);
        }

        if (!enableWebSearch && string.Equals(toolName, "web_search", StringComparison.Ordinal))
        {
            return JsonSerializer.Serialize(new { error = "Web search is disabled for this chat." }, JsonOptions);
        }

        if (!enableEmailRead && string.Equals(toolName, "read_email", StringComparison.Ordinal))
        {
            return JsonSerializer.Serialize(new { error = "Email reading is disabled for this chat." }, JsonOptions);
        }
        JsonDocument argsDoc;
        try
        {
            argsDoc = JsonDocument.Parse(string.IsNullOrWhiteSpace(argumentsJson) ? "{}" : argumentsJson);
        }
        catch (JsonException)
        {
            return JsonSerializer.Serialize(new { error = "Invalid JSON arguments." }, JsonOptions);
        }

        using (argsDoc)
        {
            var root = argsDoc.RootElement;
            try
            {
                if (learnScope is not null)
                {
                    return await ExecuteLearnScopedToolAsync(
                        principal,
                        userId,
                        threadId,
                        userTimezone,
                        toolName,
                        root,
                        learnScope,
                        learnSession,
                        citations,
                        writeEventAsync,
                        ct);
                }

                if (lockedCourseId.HasValue)
                {
                    return toolName switch
                    {
                        "get_course" => await RunGetCourseAsync(principal, lockedCourseId.Value, null, ct),
                        "search_knowledge" => await RunSearchKnowledgeAsync(principal, root, lockedCourseId, null, citations, ct),
                        "read_note" => await RunReadNoteAsync(principal, userId, root, lockedCourseId, null, citations, ct),
                        "list_artifacts" => await RunListArtifactsAsync(principal, userId, root, lockedCourseId, null, ct),
                        "read_artifact_text" => await RunReadArtifactTextAsync(principal, userId, root, lockedCourseId, null, citations, ct),
                        "create_note" => await RunCreateNoteAsync(principal, userId, root, lockedCourseId, citations, writeEventAsync, ct),
                        "update_note" => await RunUpdateNoteAsync(principal, userId, root, lockedCourseId, citations, writeEventAsync, ct),
                        "extract_pdf_images" => await RunExtractPdfImagesAsync(principal, userId, root, lockedCourseId, ct),
                        "create_activity_item" => await RunCreateActivityItemAsync(principal, userId, root, lockedCourseId, writeEventAsync, ct),
                        "create_activity_items" => await RunCreateActivityItemsBatchAsync(principal, userId, root, lockedCourseId, writeEventAsync, ct),
                        "create_quiz" => await RunCreateQuizAsync(principal, userId, root, lockedCourseId, writeEventAsync, ct),
                        "create_flashcards" => await RunCreateFlashcardsAsync(principal, userId, root, lockedCourseId, writeEventAsync, ct),
                        "create_explainer" => await RunCreateExplainerAsync(principal, userId, threadId, root, lockedCourseId, null, null, writeEventAsync, ct),
                        "read_explainer" => await RunReadExplainerAsync(principal, userId, root, lockedCourseId, ct),
                        "update_explainer" => await RunUpdateExplainerAsync(principal, userId, threadId, root, lockedCourseId, writeEventAsync, ct),
                        "patch_explainer" => await RunPatchExplainerAsync(principal, userId, threadId, root, lockedCourseId, writeEventAsync, ct),
                        "web_search" => await webToolsService.WebSearchAsync(userId, GetOptionalString(root, "query") ?? string.Empty, GetOptionalInt(root, "maxResults", 5), ct),
                        "fetch_url" => await RunFetchUrlAsync(root, citations, ct),
                        "read_email" => await RunReadEmailAsync(userId, root, ct),
                        "query_chat_ics" => await RunQueryChatIcsAsync(userId, threadId, userTimezone, root, ct),
                        "read_chat_attachment" => await RunReadChatAttachmentAsync(userId, threadId, root, ct),
                        "render_plot" => await RunRenderPlotAsync(userId, root, lockedCourseId, null, ct),
                        "propose_change" => await RunProposeChangeAsync(userId, root, ct),
                        _ => JsonSerializer.Serialize(new { error = "Tool is not available in course-scoped chat." }, JsonOptions),
                    };
                }

                return toolName switch
                {
                    "get_day" => SerializeResult(await knowledge.GetDayAsync(principal, false, GetOptionalString(root, "date"), ct)),
                    "list_events" => SerializeResult(await knowledge.ListEventsAsync(
                        principal,
                        false,
                        GetOptionalDateTimeOffset(root, "from"),
                        GetOptionalDateTimeOffset(root, "to"),
                        GetOptionalGuid(root, "calendarId"),
                        ct)),
                    "list_courses" => SerializeResult(await knowledge.ListCoursesAsync(
                        principal,
                        false,
                        GetOptionalString(root, "semester"),
                        GetOptionalString(root, "status"),
                        ct)),
                    "get_course" => await RunGetCourseAsync(principal, GetOptionalGuid(root, "courseId"), null, ct),
                    "list_notes_tree" => SerializeResult(await knowledge.ListNotesTreeAsync(
                        principal,
                        false,
                        GetOptionalBool(root, "includeUniversity", true),
                        GetOptionalBool(root, "includeEvents", true),
                        GetOptionalBool(root, "includeDaily", true),
                        ct)),
                    "read_note" => await RunReadNoteAsync(principal, userId, root, null, null, citations, ct),
                    "list_artifacts" => await RunListArtifactsAsync(principal, userId, root, null, null, ct),
                    "read_artifact_text" => await RunReadArtifactTextAsync(principal, userId, root, null, null, citations, ct),
                    "search_knowledge" => await RunSearchKnowledgeAsync(principal, root, null, null, citations, ct),
                    "create_note" => await RunCreateNoteAsync(principal, userId, root, null, citations, writeEventAsync, ct),
                    "update_note" => await RunUpdateNoteAsync(principal, userId, root, null, citations, writeEventAsync, ct),
                    "extract_pdf_images" => await RunExtractPdfImagesAsync(principal, userId, root, null, ct),
                    "create_checklist_item" => await RunCreateChecklistItemAsync(principal, root, writeEventAsync, ct),
                    "toggle_checklist_item" => await RunToggleChecklistItemAsync(principal, root, writeEventAsync, ct),
                    "create_event" => await RunCreateEventAsync(principal, root, writeEventAsync, ct),
                    "create_course" => await RunCreateCourseAsync(principal, root, writeEventAsync, ct),
                    "create_activity" => await RunCreateActivityAsync(principal, root, writeEventAsync, ct),
                    "create_activity_item" => await RunCreateActivityItemAsync(principal, userId, root, null, writeEventAsync, ct),
                    "create_activity_items" => await RunCreateActivityItemsBatchAsync(principal, userId, root, null, writeEventAsync, ct),
                    "create_quiz" => await RunCreateQuizAsync(principal, userId, root, null, writeEventAsync, ct),
                    "create_flashcards" => await RunCreateFlashcardsAsync(principal, userId, root, null, writeEventAsync, ct),
                    "list_curriculums" => SerializeResult(await learningService.ListCurriculumsAsync(principal, false, GetOptionalString(root, "status"), ct)),
                    "get_curriculum" => await RunGetCurriculumAsync(principal, root, null, ct),
                    "get_review_recommendations" => SerializeResult(await masteryService.GetRecommendationsAsync(principal, false, GetOptionalInt(root, "limit", 20), ct)),
                    "create_curriculum" => await RunCreateCurriculumAsync(principal, root, writeEventAsync, ct),
                    "update_curriculum_structure" => await RunUpdateCurriculumStructureAsync(principal, root, writeEventAsync, ct),
                    "create_explainer" => await RunCreateExplainerAsync(principal, userId, threadId, root, null, null, null, writeEventAsync, ct),
                    "read_explainer" => await RunReadExplainerAsync(principal, userId, root, null, ct),
                    "update_explainer" => await RunUpdateExplainerAsync(principal, userId, threadId, root, null, writeEventAsync, ct),
                    "patch_explainer" => await RunPatchExplainerAsync(principal, userId, threadId, root, null, writeEventAsync, ct),
                    "list_ingredients" => JsonSerializer.Serialize(await recipeService.ListIngredientsAsync(
                        GetOptionalString(root, "query"),
                        GetOptionalString(root, "category"),
                        GetOptionalInt(root, "limit", 100),
                        ct), JsonOptions),
                    "list_recipes" => JsonSerializer.Serialize(await recipeService.ListRecipesAsync(
                        userId,
                        enforceAgentPrivacy: false,
                        GetOptionalString(root, "query"),
                        GetOptionalGuid(root, "ingredientId"),
                        GetOptionalNullableBool(root, "sharedOnly"),
                        ct), JsonOptions),
                    "get_recipe" => await RunGetRecipeAsync(userId, root, citations, ct),
                    "create_recipe" => await RunCreateRecipeAsync(userId, root, citations, writeEventAsync, ct),
                    "update_recipe" => await RunUpdateRecipeAsync(userId, root, citations, writeEventAsync, ct),
                    "web_search" => await webToolsService.WebSearchAsync(userId, GetOptionalString(root, "query") ?? string.Empty, GetOptionalInt(root, "maxResults", 5), ct),
                    "fetch_url" => await RunFetchUrlAsync(root, citations, ct),
                    "read_email" => await RunReadEmailAsync(userId, root, ct),
                    "query_chat_ics" => await RunQueryChatIcsAsync(userId, threadId, userTimezone, root, ct),
                    "read_chat_attachment" => await RunReadChatAttachmentAsync(userId, threadId, root, ct),
                    "render_plot" => await RunRenderPlotAsync(userId, root, null, null, ct),
                    "propose_change" => await RunProposeChangeAsync(userId, root, ct),
                    "query_knowledge_graph" => await RunQueryKnowledgeGraphAsync(principal, root, ct),
                    _ => JsonSerializer.Serialize(new { error = $"Unknown tool: {toolName}" }, JsonOptions),
                };
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                return JsonSerializer.Serialize(new { error = $"Tool '{toolName}' failed: {ex.Message}" }, JsonOptions);
            }
        }
    }

    private async Task<string> RunReadEmailAsync(
        Guid userId,
        JsonElement root,
        CancellationToken ct)
    {
        var query = GetOptionalString(root, "query");
        var uid = GetOptionalString(root, "uid");
        var limit = GetOptionalInt(root, "limit", EmailReadService.DefaultSearchResults);

        Guid? mailboxId = null;
        var rawMailboxId = GetOptionalString(root, "mailboxId");
        if (!string.IsNullOrWhiteSpace(rawMailboxId))
        {
            if (!Guid.TryParse(rawMailboxId, out var parsed))
            {
                return JsonSerializer.Serialize(new { error = "mailboxId must be a mailbox GUID." }, JsonOptions);
            }

            mailboxId = parsed;
        }

        var outcome = await emailReadService.ReadAsync(userId, query, mailboxId, uid, limit, ct);
        if (!outcome.Success || outcome.Data is null)
        {
            return JsonSerializer.Serialize(new { error = outcome.Error ?? "Could not read email." }, JsonOptions);
        }

        return JsonSerializer.Serialize(outcome.Data, outcome.Data.GetType(), JsonOptions);
    }

    private async Task<string> RunProposeChangeAsync(Guid userId, JsonElement root, CancellationToken ct)
    {
        var targetType = GetOptionalScalarString(root, "targetType") ?? string.Empty;
        Guid? targetId = null;
        var targetIdRaw = GetOptionalScalarString(root, "targetId");
        if (!string.IsNullOrWhiteSpace(targetIdRaw))
        {
            if (!Guid.TryParse(targetIdRaw.Trim(), out var parsedTargetId))
            {
                return JsonSerializer.Serialize(new { error = "targetId must be a GUID." }, JsonOptions);
            }

            targetId = parsedTargetId;
        }

        if (!root.TryGetProperty("changes", out var changesEl) || changesEl.ValueKind != JsonValueKind.Array)
        {
            return JsonSerializer.Serialize(new { error = "changes must be an array of { field, oldValue, newValue }." }, JsonOptions);
        }

        var changes = new List<ProposalChangeDto>();
        foreach (var item in changesEl.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                return JsonSerializer.Serialize(new { error = "Each change must be an object." }, JsonOptions);
            }

            var field = GetOptionalScalarString(item, "field");
            if (string.IsNullOrWhiteSpace(field))
            {
                return JsonSerializer.Serialize(new { error = "Each change requires a field name." }, JsonOptions);
            }

            changes.Add(new ProposalChangeDto(
                field,
                GetOptionalScalarString(item, "oldValue"),
                GetOptionalScalarString(item, "newValue")));
        }

        if (changes.Count == 0)
        {
            return JsonSerializer.Serialize(new { error = "At least one change is required." }, JsonOptions);
        }

        string? sourceSender = null;
        string? sourceSubject = null;
        string? sourceSnippet = null;
        Guid? sourceMailboxId = null;
        if (root.TryGetProperty("source", out var sourceEl) && sourceEl.ValueKind == JsonValueKind.Object)
        {
            sourceSender = GetOptionalScalarString(sourceEl, "sender");
            sourceSubject = GetOptionalScalarString(sourceEl, "subject");
            sourceSnippet = GetOptionalScalarString(sourceEl, "snippet");
            var mailboxRaw = GetOptionalScalarString(sourceEl, "mailboxId");
            if (!string.IsNullOrWhiteSpace(mailboxRaw))
            {
                if (!Guid.TryParse(mailboxRaw.Trim(), out var parsedMailboxId))
                {
                    return JsonSerializer.Serialize(new { error = "source.mailboxId must be a GUID." }, JsonOptions);
                }

                sourceMailboxId = parsedMailboxId;
            }
        }

        var sourceType = GetOptionalScalarString(root, "sourceType")
            ?? (sourceMailboxId.HasValue ? ProposalConstants.SourceEmail : ProposalConstants.SourceChat);

        try
        {
            var proposal = await proposalService.CreateProposalAsync(
                userId,
                new CreateProposalInput(
                    sourceType,
                    sourceMailboxId,
                    sourceSender,
                    sourceSubject,
                    sourceSnippet,
                    targetType,
                    targetId,
                    changes),
                ct);
            return JsonSerializer.Serialize(new { ok = true, proposal }, JsonOptions);
        }
        catch (ProposalValidationException ex)
        {
            return JsonSerializer.Serialize(new { error = ex.Message }, JsonOptions);
        }
    }

    private static string? GetOptionalScalarString(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var el))
        {
            return null;
        }

        return el.ValueKind switch
        {
            JsonValueKind.String => el.GetString(),
            JsonValueKind.Number => el.GetRawText(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => null,
        };
    }

    private async Task<string> RunFetchUrlAsync(
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var url = GetOptionalString(root, "url") ?? string.Empty;
        var maxChars = GetOptionalInt(root, "maxChars", 16_000);
        var rawResult = await webToolsService.FetchUrlAsync(url, maxChars, ct);

        try
        {
            using var doc = JsonDocument.Parse(rawResult);
            if (!doc.RootElement.TryGetProperty("error", out _))
            {
                var finalUrl = doc.RootElement.TryGetProperty("finalUrl", out var fEl) ? fEl.GetString() : url;
                var title = doc.RootElement.TryGetProperty("title", out var tEl) ? tEl.GetString() : null;
                if (LearnCitationSanitizer.TryCreateWebCitation(finalUrl ?? url, title, out var webCit))
                {
                    citations[("web", webCit.Id)] = webCit;
                }
            }
        }
        catch (JsonException)
        {
            // Ignore malformed tool payload
        }

        return rawResult;
    }

    private async Task<string> RunQueryKnowledgeGraphAsync(ClaimsPrincipal principal, JsonElement root, CancellationToken ct)
    {
        var topic = GetOptionalString(root, "topic")?.Trim() ?? string.Empty;
        if (topic.Length == 0)
        {
            return JsonSerializer.Serialize(new { error = "topic is required." }, JsonOptions);
        }

        var mode = GetOptionalString(root, "mode")?.Trim().ToLowerInvariant() ?? "mastery";
        var currentDomain = GetOptionalString(root, "currentDomain")?.Trim();
        var maxResults = GetOptionalInt(root, "maxResults", 8);

        var result = await graphService.QueryGraphAsync(principal, false, topic, mode, currentDomain, maxResults, ct);
        return result.IsSuccess
            ? JsonSerializer.Serialize(result.Value, JsonOptions)
            : JsonSerializer.Serialize(new { error = result.Error ?? "Knowledge graph query failed." }, JsonOptions);
    }

    private async Task<string> RunCreateNoteAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var title = GetOptionalString(root, "title");
        var content = GetOptionalString(root, "content");
        var readAloudScript = GetOptionalString(root, "readAloudScript");
        var folderId = lockedCourseId.HasValue ? null : GetOptionalGuid(root, "folderId");
        var courseId = lockedCourseId ?? GetOptionalGuid(root, "universityCourseId");
        var itemId = GetOptionalGuid(root, "universityActivityItemId");
        var eventId = lockedCourseId.HasValue ? null : GetOptionalGuid(root, "calendarEventId");
        var occStart = lockedCourseId.HasValue ? null : GetOptionalDateTimeOffset(root, "occurrenceStartAt");
        var dailyDate = lockedCourseId.HasValue ? null : GetOptionalString(root, "dailyDate");

        if (lockedCourseId.HasValue && itemId.HasValue)
        {
            var belongs = await db.UniversityActivityItems.AnyAsync(
                i => i.Id == itemId.Value && i.UserId == userId && i.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: lecture item does not belong to the selected course." }, JsonOptions);
            }
        }

        var normalizedContent = content is not null
            ? LearnCitationSanitizer.NormalizeMarkdownLinks(content)
            : null;

        var result = await writeService.CreateNoteAsync(
            principal,
            false,
            title,
            normalizedContent,
            folderId,
            courseId,
            itemId,
            eventId,
            occStart,
            dailyDate,
            ct,
            readAloudScript: readAloudScript);
        if (result.IsSuccess && result.Value is not null)
        {
            citations[("note", result.Value.Id)] = new ChatCitationDto("note", result.Value.Id, result.Value.Title, result.Value.LinkLabel, null);
            await writeEventAsync(new { type = "mutation", domain = "notes", id = result.Value.Id, title = result.Value.Title });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunUpdateNoteAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var noteId = GetOptionalGuid(root, "noteId");
        if (!noteId.HasValue) return JsonSerializer.Serialize(new { error = "noteId is required." }, JsonOptions);

        if (lockedCourseId.HasValue)
        {
            var belongs = await db.Notes.AnyAsync(
                n => n.Id == noteId.Value && n.UserId == userId && n.DeletedAt == null && n.UniversityCourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: note does not belong to the selected course." }, JsonOptions);
            }
        }

        var rawContent = GetOptionalString(root, "content");
        var normalizedContent = rawContent is not null
            ? LearnCitationSanitizer.NormalizeMarkdownLinks(rawContent)
            : null;

        var result = await writeService.UpdateNoteAsync(
            principal,
            false,
            noteId.Value,
            GetOptionalString(root, "title"),
            normalizedContent,
            ct,
            readAloudScript: GetOptionalString(root, "readAloudScript"));
        if (result.IsSuccess && result.Value is not null)
        {
            citations[("note", result.Value.Id)] = new ChatCitationDto("note", result.Value.Id, result.Value.Title, result.Value.LinkLabel, null);
            await writeEventAsync(new { type = "mutation", domain = "notes", id = result.Value.Id, title = result.Value.Title });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunExtractPdfImagesAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        CancellationToken ct)
    {
        var attachmentId = GetOptionalGuid(root, "attachmentId");
        var noteId = GetOptionalGuid(root, "noteId");
        if (!attachmentId.HasValue || !noteId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "attachmentId and noteId are required." }, JsonOptions);
        }

        if (lockedCourseId.HasValue)
        {
            var noteInCourse = await db.Notes.AnyAsync(
                n => n.Id == noteId.Value && n.UserId == userId && n.DeletedAt == null && n.UniversityCourseId == lockedCourseId.Value,
                ct);
            var attInCourse = await db.Attachments.AnyAsync(
                a => a.Id == attachmentId.Value && a.UserId == userId && a.DeletedAt == null && a.UniversityCourseId == lockedCourseId.Value,
                ct);
            if (!noteInCourse || !attInCourse)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: PDF or note does not belong to the selected course." }, JsonOptions);
            }
        }

        var startPage = root.TryGetProperty("startPage", out var spEl) && spEl.TryGetInt32(out var sp) ? sp : (int?)null;
        var endPage = root.TryGetProperty("endPage", out var epEl) && epEl.TryGetInt32(out var ep) ? ep : (int?)null;
        var maxImages = GetOptionalInt(root, "maxImages", 4);
        List<int>? pages = null;
        if (root.TryGetProperty("pages", out var pagesEl) && pagesEl.ValueKind == JsonValueKind.Array)
        {
            pages = [];
            foreach (var pEl in pagesEl.EnumerateArray())
            {
                if (pEl.TryGetInt32(out var pNum)) pages.Add(pNum);
            }
        }

        var result = await writeService.ExtractPdfImagesAsync(principal, false, attachmentId.Value, noteId.Value, startPage, endPage, maxImages, ct, pages);
        return SerializeResult(result);
    }

    private async Task<string> RunCreateChecklistItemAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var result = await writeService.CreateChecklistItemAsync(
            principal,
            false,
            GetOptionalString(root, "date"),
            GetOptionalString(root, "title"),
            GetOptionalString(root, "dueTime"),
            ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new { type = "mutation", domain = "tasks", id = result.Value.Id, title = result.Value.Title });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunToggleChecklistItemAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var itemId = GetOptionalGuid(root, "itemId");
        if (!itemId.HasValue) return JsonSerializer.Serialize(new { error = "itemId is required." }, JsonOptions);
        var result = await writeService.ToggleChecklistItemAsync(
            principal,
            false,
            itemId.Value,
            GetOptionalBool(root, "isCompleted", true),
            ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new { type = "mutation", domain = "tasks", id = result.Value.Id, title = result.Value.Title });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateEventAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var startAt = GetOptionalDateTimeOffset(root, "startAt");
        var endAt = GetOptionalDateTimeOffset(root, "endAt");
        if (!startAt.HasValue || !endAt.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "startAt and endAt ISO-8601 timestamps are required." }, JsonOptions);
        }

        var result = await writeService.CreateEventAsync(
            principal,
            false,
            GetOptionalString(root, "title"),
            startAt.Value,
            endAt.Value,
            GetOptionalGuid(root, "calendarId"),
            GetOptionalBool(root, "isAllDay", false),
            GetOptionalString(root, "location"),
            GetOptionalString(root, "description"),
            GetOptionalString(root, "recurrenceRule"),
            ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new { type = "mutation", domain = "calendar", id = result.Value.Id, title = result.Value.Title });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateCourseAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        decimal? credits = root.TryGetProperty("credits", out var crEl) && crEl.TryGetDecimal(out var cr) ? cr : null;
        var result = await writeService.CreateCourseAsync(
            principal,
            false,
            GetOptionalString(root, "name"),
            GetOptionalString(root, "code"),
            GetOptionalString(root, "semester"),
            GetOptionalString(root, "instructor"),
            credits,
            GetOptionalString(root, "color"),
            GetOptionalString(root, "description"),
            ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new { type = "mutation", domain = "university", id = result.Value.Id, title = result.Value.Name });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateActivityAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var courseId = GetOptionalGuid(root, "courseId");
        if (!courseId.HasValue) return JsonSerializer.Serialize(new { error = "courseId is required." }, JsonOptions);
        int? minCount = root.TryGetProperty("minAttendanceCount", out var mcEl) && mcEl.TryGetInt32(out var mc) ? mc : null;
        decimal? minPct = root.TryGetProperty("minAttendancePercent", out var mpEl) && mpEl.TryGetDecimal(out var mp) ? mp : null;
        int? planned = root.TryGetProperty("plannedTotalCount", out var ptEl) && ptEl.TryGetInt32(out var pt) ? pt : null;

        var result = await writeService.CreateActivityAsync(
            principal,
            false,
            courseId.Value,
            GetOptionalString(root, "activityType"),
            GetOptionalString(root, "title"),
            GetOptionalString(root, "defaultLocation"),
            minCount,
            minPct,
            planned,
            ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new { type = "mutation", domain = "university", id = result.Value.Id, title = result.Value.Title ?? result.Value.ActivityType });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateActivityItemAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var activityId = GetOptionalGuid(root, "activityId");
        if (!activityId.HasValue) return JsonSerializer.Serialize(new { error = "activityId is required." }, JsonOptions);

        if (lockedCourseId.HasValue)
        {
            var belongs = await db.UniversityCourseActivities.AnyAsync(
                a => a.Id == activityId.Value && a.UserId == userId && a.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: activity does not belong to the selected course." }, JsonOptions);
            }
        }

        int? seq = root.TryGetProperty("sequenceNumber", out var seqEl) && seqEl.TryGetInt32(out var sv) ? sv : null;
        var result = await writeService.CreateActivityItemAsync(
            principal,
            false,
            activityId.Value,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "theme"),
            GetOptionalString(root, "notes"),
            seq,
            GetOptionalDateTimeOffset(root, "startAt"),
            GetOptionalDateTimeOffset(root, "endAt"),
            GetOptionalBool(root, "isAllDay", false),
            GetOptionalString(root, "location"),
            ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new { type = "mutation", domain = "university", id = result.Value.Id, title = result.Value.Title });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateActivityItemsBatchAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var activityId = GetOptionalGuid(root, "activityId");
        if (!activityId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "activityId is required." }, JsonOptions);
        }

        if (lockedCourseId.HasValue)
        {
            var belongs = await db.UniversityCourseActivities.AnyAsync(
                a => a.Id == activityId.Value && a.UserId == userId && a.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: activity does not belong to the selected course." }, JsonOptions);
            }
        }

        if (!root.TryGetProperty("items", out var itemsEl) || itemsEl.ValueKind != JsonValueKind.Array)
        {
            return JsonSerializer.Serialize(new { error = "items array is required." }, JsonOptions);
        }

        var batch = new List<BatchActivityItemInput>();
        foreach (var itemEl in itemsEl.EnumerateArray())
        {
            if (itemEl.ValueKind != JsonValueKind.Object) continue;
            int? seq = itemEl.TryGetProperty("sequenceNumber", out var seqEl) && seqEl.TryGetInt32(out var sv) ? sv : null;
            batch.Add(new BatchActivityItemInput(
                GetOptionalString(itemEl, "title") ?? string.Empty,
                GetOptionalString(itemEl, "theme"),
                GetOptionalString(itemEl, "notes"),
                seq,
                GetOptionalDateTimeOffset(itemEl, "startAt"),
                GetOptionalDateTimeOffset(itemEl, "endAt"),
                GetOptionalBool(itemEl, "isAllDay", false),
                GetOptionalString(itemEl, "location")));
        }

        var result = await writeService.CreateActivityItemsBatchAsync(principal, false, activityId.Value, batch, ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new
            {
                type = "mutation",
                domain = "university",
                id = result.Value.ActivityId,
                title = $"Created {result.Value.CreatedCount} items",
            });
        }

        return SerializeResult(result);
    }

    private async Task<string> ExecuteLearnScopedToolAsync(
        ClaimsPrincipal principal,
        Guid userId,
        Guid? threadId,
        string userTimezone,
        string toolName,
        JsonElement root,
        LearnScopeFilter learnScope,
        Data.Entities.LearnSession? learnSession,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (toolName is "render_plot" or "create_explainer"
            && learnSession is not null
            && !string.Equals(learnSession.Stage, LearnConstants.StageTeaching, StringComparison.Ordinal))
        {
            return JsonSerializer.Serialize(
                new { error = $"{toolName} is only available during the teaching stage in Learn mode." },
                JsonOptions);
        }

        return toolName switch
        {
            "get_course" => await RunGetCourseAsync(principal, GetOptionalGuid(root, "courseId"), learnScope, ct),
            "get_curriculum" => await RunGetCurriculumAsync(principal, root, learnScope, ct),
            "search_knowledge" => await RunSearchKnowledgeAsync(principal, root, null, learnScope, citations, ct),
            "read_note" => await RunReadNoteAsync(principal, userId, root, null, learnScope, citations, ct),
            "list_artifacts" => await RunListArtifactsAsync(principal, userId, root, null, learnScope, ct),
            "read_artifact_text" => await RunReadArtifactTextAsync(principal, userId, root, null, learnScope, citations, ct),
            "create_explainer" => await RunCreateExplainerAsync(principal, userId, threadId, root, null, learnScope, learnSession?.Id, writeEventAsync, ct),
            "render_plot" => await RunRenderPlotAsync(userId, root, null, learnScope, ct),
            "web_search" => await webToolsService.WebSearchAsync(userId, GetOptionalString(root, "query") ?? string.Empty, GetOptionalInt(root, "maxResults", 5), ct),
            "fetch_url" => await RunFetchUrlAsync(root, citations, ct),
            "query_chat_ics" => await RunQueryChatIcsAsync(userId, threadId, userTimezone, root, ct),
            "read_chat_attachment" => await RunReadChatAttachmentAsync(userId, threadId, root, ct),
            _ => JsonSerializer.Serialize(new { error = $"Tool '{toolName}' is not available in Learn mode." }, JsonOptions),
        };
    }

    private async Task<string> RunGetCurriculumAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        LearnScopeFilter? learnScope,
        CancellationToken ct)
    {
        if (!TryGetOptionalGuid(root, "curriculumId", out var curriculumId, out var idErr))
        {
            return JsonSerializer.Serialize(new { error = idErr }, JsonOptions);
        }

        if (!curriculumId.HasValue && learnScope is not null && learnScope.CurriculumIdsContainingAllowedTopics.Count == 1)
        {
            curriculumId = learnScope.CurriculumIdsContainingAllowedTopics.First();
        }

        if (!curriculumId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "curriculumId is required." }, JsonOptions);
        }

        if (learnScope is not null && !learnScope.HasAnyTopicInCurriculum(curriculumId.Value))
        {
            return JsonSerializer.Serialize(new { error = "Access denied: curriculum is outside this Learn session's scope." }, JsonOptions);
        }

        var result = await learningService.GetCurriculumAsync(principal, false, curriculumId.Value, ct);
        if (learnScope is not null && result.IsSuccess && result.Value is not null && !learnScope.IsCurriculumAllowed(curriculumId.Value))
        {
            var filteredModules = result.Value.Modules
                .Select(m => m with
                {
                    Topics = m.Topics.Where(t => learnScope.IsTopicAllowed(t.Id)).ToList(),
                })
                .Where(m => m.Topics.Count > 0)
                .ToList();
            result = KnowledgeResult.Ok(result.Value with
            {
                Modules = filteredModules,
                ModuleCount = filteredModules.Count,
                TopicCount = filteredModules.Sum(m => m.Topics.Count),
            });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateCurriculumAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        List<CreateCurriculumModuleInput>? modules = null;
        if (root.TryGetProperty("modules", out var modulesEl) && modulesEl.ValueKind != JsonValueKind.Null)
        {
            if (!TryParseCurriculumModules(modulesEl, out modules, out var parseErr))
            {
                return JsonSerializer.Serialize(new { error = parseErr }, JsonOptions);
            }
        }

        var request = new CreateCurriculumRequest(
            GetOptionalString(root, "title") ?? string.Empty,
            GetOptionalString(root, "description"),
            GetOptionalString(root, "goal"),
            GetOptionalString(root, "color"),
            GetOptionalString(root, "status"),
            modules);

        var result = await writeService.CreateCurriculumAsync(principal, false, request, ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new
            {
                type = "mutation",
                domain = "learning",
                id = result.Value.Id,
                title = result.Value.Title,
            });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunUpdateCurriculumStructureAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!TryGetOptionalGuid(root, "curriculumId", out var curriculumId, out var idErr))
        {
            return JsonSerializer.Serialize(new { error = idErr }, JsonOptions);
        }

        if (!curriculumId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "curriculumId is required." }, JsonOptions);
        }

        List<CreateCurriculumModuleInput>? addModules = null;
        if (root.TryGetProperty("addModules", out var addModEl) && addModEl.ValueKind != JsonValueKind.Null)
        {
            if (!TryParseCurriculumModules(addModEl, out addModules, out var modErr))
            {
                return JsonSerializer.Serialize(new { error = modErr }, JsonOptions);
            }
        }

        List<AddCurriculumTopicInput>? addTopics = null;
        if (root.TryGetProperty("addTopics", out var addTopEl) && addTopEl.ValueKind != JsonValueKind.Null)
        {
            if (!TryParseAddTopics(addTopEl, out addTopics, out var topErr))
            {
                return JsonSerializer.Serialize(new { error = topErr }, JsonOptions);
            }
        }

        List<UpdateCurriculumTopicInput>? updateTopics = null;
        if (root.TryGetProperty("updateTopics", out var updTopEl) && updTopEl.ValueKind != JsonValueKind.Null)
        {
            if (!TryParseUpdateTopics(updTopEl, out updateTopics, out var updErr))
            {
                return JsonSerializer.Serialize(new { error = updErr }, JsonOptions);
            }
        }

        var request = new UpdateCurriculumStructureRequest(
            addModules,
            addTopics,
            updateTopics,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "description"),
            GetOptionalString(root, "goal"),
            GetOptionalString(root, "color"),
            GetOptionalString(root, "status"));

        var result = await writeService.UpdateCurriculumStructureAsync(principal, false, curriculumId.Value, request, ct);
        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new
            {
                type = "mutation",
                domain = "learning",
                id = result.Value.Id,
                title = result.Value.Title,
            });
        }

        return SerializeResult(result);
    }

    private static bool TryParseStudyParentGuids(
        JsonElement root,
        out Guid? courseId,
        out Guid? itemId,
        out Guid? learningCurriculumId,
        out Guid? learningTopicId,
        out Guid? learnSessionId,
        out string? error)
    {
        courseId = null;
        itemId = null;
        learningCurriculumId = null;
        learningTopicId = null;
        learnSessionId = null;

        return TryGetOptionalGuid(root, "courseId", out courseId, out error)
            && TryGetOptionalGuid(root, "universityActivityItemId", out itemId, out error)
            && TryGetOptionalGuid(root, "learningCurriculumId", out learningCurriculumId, out error)
            && TryGetOptionalGuid(root, "learningTopicId", out learningTopicId, out error)
            && TryGetOptionalGuid(root, "learnSessionId", out learnSessionId, out error);
    }

    private async Task<string> RunCreateQuizAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!TryParseStudyParentGuids(
            root,
            out var parsedCourseId,
            out var itemId,
            out var learningCurriculumId,
            out var learningTopicId,
            out var learnSessionId,
            out var idErr))
        {
            return JsonSerializer.Serialize(new { error = idErr ?? "Invalid GUID argument." }, JsonOptions);
        }

        if (lockedCourseId.HasValue && (learningCurriculumId.HasValue || learningTopicId.HasValue || learnSessionId.HasValue))
        {
            return JsonSerializer.Serialize(
                new { error = "Access denied: learning curriculums and topics are not accessible in course-scoped chat." },
                JsonOptions);
        }

        var courseId = lockedCourseId ?? parsedCourseId;

        if (lockedCourseId.HasValue && itemId.HasValue)
        {
            var belongs = await db.UniversityActivityItems.AnyAsync(
                i => i.Id == itemId.Value && i.UserId == userId && i.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: activity item does not belong to the selected course." }, JsonOptions);
            }
        }

        if (!root.TryGetProperty("questions", out var questionsEl) || questionsEl.ValueKind != JsonValueKind.Array)
        {
            return JsonSerializer.Serialize(new { error = "questions array is required." }, JsonOptions);
        }

        var questions = new List<University.QuizQuestionDto>();
        var qIndex = 0;
        var scopedUniTargetIds = new HashSet<Guid>();
        foreach (var qEl in questionsEl.EnumerateArray())
        {
            qIndex++;
            if (qEl.ValueKind != JsonValueKind.Object) continue;
            var opts = new List<string>();
            if (qEl.TryGetProperty("options", out var optsEl) && optsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var o in optsEl.EnumerateArray())
                {
                    if (o.ValueKind == JsonValueKind.String)
                    {
                        var val = o.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(val)) opts.Add(val);
                    }
                }
            }

            List<string>? concepts = null;
            if (qEl.TryGetProperty("concepts", out var conceptsEl) && conceptsEl.ValueKind == JsonValueKind.Array)
            {
                concepts = [];
                foreach (var c in conceptsEl.EnumerateArray())
                {
                    if (c.ValueKind == JsonValueKind.String)
                    {
                        var cVal = c.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(cVal)) concepts.Add(cVal);
                    }
                }
            }

            var targetKind = GetOptionalString(qEl, "targetKind");
            if (!TryGetOptionalGuid(qEl, "targetId", out var targetId, out var tErr))
            {
                return JsonSerializer.Serialize(new { error = $"Question #{qIndex}: {tErr}" }, JsonOptions);
            }

            if (lockedCourseId.HasValue && !string.IsNullOrWhiteSpace(targetKind))
            {
                var normalizedKind = targetKind.Trim().ToLowerInvariant();
                if (normalizedKind == LearningConstants.MasteryTargetLearningTopic)
                {
                    return JsonSerializer.Serialize(
                        new { error = "Access denied: learning topics are not accessible in course-scoped chat." },
                        JsonOptions);
                }

                if (normalizedKind == LearningConstants.MasteryTargetUniItem && targetId.HasValue)
                {
                    scopedUniTargetIds.Add(targetId.Value);
                }
            }

            var correctIndex = GetOptionalInt(qEl, "correctIndex", -1);
            questions.Add(new University.QuizQuestionDto(
                GetOptionalString(qEl, "prompt") ?? string.Empty,
                opts,
                correctIndex,
                GetOptionalString(qEl, "explanation") ?? string.Empty,
                GetOptionalString(qEl, "sourceReference"),
                concepts,
                targetKind,
                targetId));
        }

        if (lockedCourseId.HasValue && scopedUniTargetIds.Count > 0)
        {
            var validCount = await db.UniversityActivityItems.CountAsync(
                i => i.UserId == userId && i.CourseId == lockedCourseId.Value && scopedUniTargetIds.Contains(i.Id),
                ct);
            if (validCount != scopedUniTargetIds.Count)
            {
                return JsonSerializer.Serialize(
                    new { error = "Access denied: question target item does not belong to the selected course." },
                    JsonOptions);
            }
        }

        var result = await writeService.CreateQuizAsync(
            principal,
            false,
            courseId,
            itemId,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "description"),
            questions,
            ct,
            learningCurriculumId,
            learningTopicId,
            learnSessionId,
            GetOptionalString(root, "purpose"));

        if (result.IsSuccess && result.Value is not null)
        {
            var domain = result.Value.CourseId.HasValue ? "university" : "learning";
            await writeEventAsync(new
            {
                type = "mutation",
                domain,
                id = result.Value.Id,
                title = result.Value.Title,
            });
        }

        return SerializeResult(result);
    }

    private async Task<string> RunCreateFlashcardsAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!TryParseStudyParentGuids(
            root,
            out var parsedCourseId,
            out var itemId,
            out var learningCurriculumId,
            out var learningTopicId,
            out var learnSessionId,
            out var idErr))
        {
            return JsonSerializer.Serialize(new { error = idErr ?? "Invalid GUID argument." }, JsonOptions);
        }

        if (lockedCourseId.HasValue && (learningCurriculumId.HasValue || learningTopicId.HasValue || learnSessionId.HasValue))
        {
            return JsonSerializer.Serialize(
                new { error = "Access denied: learning curriculums and topics are not accessible in course-scoped chat." },
                JsonOptions);
        }

        var courseId = lockedCourseId ?? parsedCourseId;

        if (lockedCourseId.HasValue && itemId.HasValue)
        {
            var belongs = await db.UniversityActivityItems.AnyAsync(
                i => i.Id == itemId.Value && i.UserId == userId && i.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: activity item does not belong to the selected course." }, JsonOptions);
            }
        }

        if (!root.TryGetProperty("cards", out var cardsEl) || cardsEl.ValueKind != JsonValueKind.Array)
        {
            return JsonSerializer.Serialize(new { error = "cards array is required." }, JsonOptions);
        }

        var cards = new List<University.FlashcardItemDto>();
        foreach (var cEl in cardsEl.EnumerateArray())
        {
            if (cEl.ValueKind != JsonValueKind.Object) continue;
            cards.Add(new University.FlashcardItemDto(
                GetOptionalString(cEl, "front") ?? string.Empty,
                GetOptionalString(cEl, "back") ?? string.Empty,
                GetOptionalString(cEl, "hint"),
                GetOptionalString(cEl, "category"),
                GetOptionalString(cEl, "sourceReference")));
        }

        var result = await writeService.CreateFlashcardDeckAsync(
            principal,
            false,
            courseId,
            itemId,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "description"),
            cards,
            ct,
            learningCurriculumId,
            learningTopicId,
            learnSessionId);

        if (result.IsSuccess && result.Value is not null)
        {
            var domain = result.Value.CourseId.HasValue ? "university" : "learning";
            await writeEventAsync(new
            {
                type = "mutation",
                domain,
                id = result.Value.Id,
                title = result.Value.Title,
            });
        }

        return SerializeResult(result);
    }

    private static string GetExplainerMutationDomain(University.UniversityExplainerDetailDto explainer) =>
        explainer.CourseId.HasValue
            ? "university"
            : (explainer.LearningCurriculumId.HasValue || explainer.LearningTopicId.HasValue)
                ? "learning"
                : "notes";

    private async Task<string> RunCreateExplainerAsync(
        ClaimsPrincipal principal,
        Guid userId,
        Guid? threadId,
        JsonElement root,
        Guid? lockedCourseId,
        LearnScopeFilter? learnScope,
        Guid? learnSessionId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var courseId = lockedCourseId ?? GetOptionalGuid(root, "courseId");
        var itemId = GetOptionalGuid(root, "universityActivityItemId");
        var learningCurriculumId = lockedCourseId.HasValue ? null : GetOptionalGuid(root, "learningCurriculumId");
        var learningTopicId = lockedCourseId.HasValue ? null : GetOptionalGuid(root, "learningTopicId");

        if (learnScope is not null && learnScope.HasExplicitSources)
        {
            if (itemId.HasValue && !learnScope.IsActivityItemAllowed(itemId.Value))
            {
                return JsonSerializer.Serialize(new { error = "Access denied: activity item is outside this Learn session's scope." }, JsonOptions);
            }

            if (courseId.HasValue && !learnScope.IsCourseAllowed(courseId.Value) && !itemId.HasValue)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: course is outside this Learn session's scope." }, JsonOptions);
            }

            if (learningTopicId.HasValue && !learnScope.IsTopicAllowed(learningTopicId.Value))
            {
                return JsonSerializer.Serialize(new { error = "Access denied: learning topic is outside this Learn session's scope." }, JsonOptions);
            }

            if (learningCurriculumId.HasValue && !learnScope.IsCurriculumAllowed(learningCurriculumId.Value) && !learningTopicId.HasValue)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: learning curriculum is outside this Learn session's scope." }, JsonOptions);
            }
        }

        if (lockedCourseId.HasValue && itemId.HasValue)
        {
            var belongs = await db.UniversityActivityItems.AnyAsync(
                i => i.Id == itemId.Value && i.UserId == userId && i.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: activity item does not belong to the selected course." }, JsonOptions);
            }
        }

        var result = await writeService.CreateExplainerAsync(
            principal,
            false,
            courseId,
            itemId,
            threadId,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "description"),
            GetOptionalString(root, "html"),
            ct,
            learningCurriculumId,
            learningTopicId,
            learnSessionId);

        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new
            {
                type = "mutation",
                domain = GetExplainerMutationDomain(result.Value),
                id = result.Value.Id,
                title = result.Value.Title,
            });

            return JsonSerializer.Serialize(new
            {
                id = result.Value.Id,
                courseId = result.Value.CourseId,
                universityActivityItemId = result.Value.UniversityActivityItemId,
                learningCurriculumId = result.Value.LearningCurriculumId,
                learningTopicId = result.Value.LearningTopicId,
                scope = result.Value.CourseId.HasValue
                    ? "university"
                    : result.Value.LearningCurriculumId.HasValue
                        ? "learning"
                        : "general_notes",
                title = result.Value.Title,
                description = result.Value.Description,
                version = result.Value.Version,
                htmlLength = result.Value.HtmlContent.Length,
            }, JsonOptions);
        }

        return SerializeResult(result);
    }

    private async Task<string> RunReadExplainerAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        CancellationToken ct)
    {
        var explainerId = GetOptionalGuid(root, "explainerId");
        if (!explainerId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "explainerId is required." }, JsonOptions);
        }

        if (lockedCourseId.HasValue)
        {
            var belongs = await db.UniversityExplainers.AnyAsync(
                e => e.Id == explainerId.Value && e.UserId == userId && e.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: explainer does not belong to the selected course." }, JsonOptions);
            }
        }

        var result = await writeService.GetExplainerAsync(principal, false, explainerId.Value, ct);
        return SerializeResult(result);
    }

    private async Task<string> RunUpdateExplainerAsync(
        ClaimsPrincipal principal,
        Guid userId,
        Guid? threadId,
        JsonElement root,
        Guid? lockedCourseId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var explainerId = GetOptionalGuid(root, "explainerId");
        if (!explainerId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "explainerId is required." }, JsonOptions);
        }

        if (lockedCourseId.HasValue)
        {
            var belongs = await db.UniversityExplainers.AnyAsync(
                e => e.Id == explainerId.Value && e.UserId == userId && e.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: explainer does not belong to the selected course." }, JsonOptions);
            }
        }

        var result = await writeService.UpdateExplainerAsync(
            principal,
            false,
            explainerId.Value,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "description"),
            GetOptionalString(root, "html"),
            threadId,
            ct);

        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new
            {
                type = "mutation",
                domain = GetExplainerMutationDomain(result.Value),
                id = result.Value.Id,
                title = result.Value.Title,
            });

            return JsonSerializer.Serialize(new
            {
                id = result.Value.Id,
                title = result.Value.Title,
                description = result.Value.Description,
                version = result.Value.Version,
                htmlLength = result.Value.HtmlContent.Length,
            }, JsonOptions);
        }

        return SerializeResult(result);
    }

    private async Task<string> RunPatchExplainerAsync(
        ClaimsPrincipal principal,
        Guid userId,
        Guid? threadId,
        JsonElement root,
        Guid? lockedCourseId,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var explainerId = GetOptionalGuid(root, "explainerId");
        if (!explainerId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "explainerId is required." }, JsonOptions);
        }

        if (lockedCourseId.HasValue)
        {
            var belongs = await db.UniversityExplainers.AnyAsync(
                e => e.Id == explainerId.Value && e.UserId == userId && e.CourseId == lockedCourseId.Value,
                ct);
            if (!belongs)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: explainer does not belong to the selected course." }, JsonOptions);
            }
        }

        if (!root.TryGetProperty("patches", out var patchesEl) || patchesEl.ValueKind != JsonValueKind.Array)
        {
            return JsonSerializer.Serialize(new { error = "patches array is required." }, JsonOptions);
        }

        var patches = new List<University.ExplainerPatchOperation>();
        foreach (var pEl in patchesEl.EnumerateArray())
        {
            if (pEl.ValueKind != JsonValueKind.Object) continue;
            var find = GetOptionalString(pEl, "find") ?? string.Empty;
            var replace = GetOptionalString(pEl, "replace") ?? string.Empty;
            patches.Add(new University.ExplainerPatchOperation(find, replace));
        }

        var result = await writeService.PatchExplainerAsync(
            principal,
            false,
            explainerId.Value,
            patches,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "description"),
            threadId,
            ct);

        if (result.IsSuccess && result.Value is not null)
        {
            await writeEventAsync(new
            {
                type = "mutation",
                domain = GetExplainerMutationDomain(result.Value),
                id = result.Value.Id,
                title = result.Value.Title,
            });

            return JsonSerializer.Serialize(new
            {
                id = result.Value.Id,
                title = result.Value.Title,
                description = result.Value.Description,
                version = result.Value.Version,
                htmlLength = result.Value.HtmlContent.Length,
                appliedPatches = patches.Count,
            }, JsonOptions);
        }

        return SerializeResult(result);
    }

    private async Task<string> RunQueryChatIcsAsync(
        Guid userId,
        Guid? threadId,
        string userTimezone,
        JsonElement root,
        CancellationToken ct)
    {
        if (!threadId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "No active chat thread." }, JsonOptions);
        }

        var attId = GetOptionalGuid(root, "attachmentId");
        if (!attId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "attachmentId is required." }, JsonOptions);
        }

        return await attachmentService.QueryIcsAsync(
            userId,
            threadId.Value,
            attId.Value,
            GetOptionalString(root, "query"),
            GetOptionalString(root, "startDate"),
            GetOptionalString(root, "endDate"),
            GetOptionalInt(root, "limit", 40),
            userTimezone,
            ct);
    }

    private async Task<string> RunReadChatAttachmentAsync(
        Guid userId,
        Guid? threadId,
        JsonElement root,
        CancellationToken ct)
    {
        if (!threadId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "No active chat thread." }, JsonOptions);
        }

        var attId = GetOptionalGuid(root, "attachmentId");
        if (!attId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "attachmentId is required." }, JsonOptions);
        }

        return await attachmentService.ReadAttachmentAsync(
            userId,
            threadId.Value,
            attId.Value,
            GetOptionalString(root, "query"),
            GetOptionalInt(root, "offset", 0),
            GetOptionalInt(root, "maxChars", 12_000),
            ct);
    }

    private async Task<string> RunRenderPlotAsync(
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        LearnScopeFilter? learnScope,
        CancellationToken ct)
    {
        if (!plotRunnerService.IsEnabled)
        {
            return JsonSerializer.Serialize(new { ok = false, error = "Plot rendering is disabled on this server." }, JsonOptions);
        }

        if (!TryGetOptionalGuid(root, "courseId", out var parsedCourseId, out var idErr)
            || !TryGetOptionalGuid(root, "learningCurriculumId", out var learningCurriculumId, out idErr)
            || !TryGetOptionalGuid(root, "learningTopicId", out var learningTopicId, out idErr))
        {
            return JsonSerializer.Serialize(new { ok = false, error = idErr ?? "Invalid GUID argument." }, JsonOptions);
        }

        if (learnScope is not null && learnScope.HasExplicitSources)
        {
            if (parsedCourseId.HasValue && !learnScope.IsCourseAllowed(parsedCourseId.Value))
            {
                return JsonSerializer.Serialize(new { ok = false, error = "Access denied: courseId is outside this Learn session's scope." }, JsonOptions);
            }

            if (learningTopicId.HasValue && !learnScope.IsTopicAllowed(learningTopicId.Value))
            {
                return JsonSerializer.Serialize(new { ok = false, error = "Access denied: learningTopicId is outside this Learn session's scope." }, JsonOptions);
            }

            if (learningCurriculumId.HasValue && !learnScope.IsCurriculumAllowed(learningCurriculumId.Value))
            {
                return JsonSerializer.Serialize(new { ok = false, error = "Access denied: learningCurriculumId is outside this Learn session's scope." }, JsonOptions);
            }
        }

        if (lockedCourseId.HasValue)
        {
            if (learningCurriculumId.HasValue || learningTopicId.HasValue)
            {
                return JsonSerializer.Serialize(
                    new { ok = false, error = "Access denied: learning curriculums and topics are not accessible in course-scoped chat." },
                    JsonOptions);
            }

            if (parsedCourseId.HasValue && parsedCourseId.Value != lockedCourseId.Value)
            {
                return JsonSerializer.Serialize(
                    new { ok = false, error = "Access denied: courseId does not match the selected course." },
                    JsonOptions);
            }
        }

        var effectiveCourseId = lockedCourseId ?? parsedCourseId;
        var request = new RenderPlotRequest(
            GetOptionalString(root, "code") ?? string.Empty,
            GetOptionalString(root, "title"),
            GetOptionalString(root, "format") ?? "svg",
            GetOptionalDouble(root, "widthInches", 7.0),
            GetOptionalDouble(root, "heightInches", 4.5));

        var result = await plotRunnerService.RenderAndSavePlotAsync(
            userId,
            request,
            effectiveCourseId,
            learningCurriculumId,
            learningTopicId,
            ct);

        if (result.Ok)
        {
            return JsonSerializer.Serialize(
                new { ok = true, attachmentId = result.AttachmentId, markdown = result.Markdown },
                JsonOptions);
        }

        return JsonSerializer.Serialize(
            new { ok = false, error = result.Error ?? "Plot rendering failed." },
            JsonOptions);
    }

    private async Task<Dictionary<int, List<Data.Entities.ChatAttachment>>> LoadUserTurnImagesAsync(
        Guid userId,
        Guid? threadId,
        CancellationToken ct)
    {
        var map = new Dictionary<int, List<Data.Entities.ChatAttachment>>();
        if (!threadId.HasValue) return map;

        var userMessages = (await db.ChatMessages
            .AsNoTracking()
            .Include(m => m.Attachments)
            .Where(m => m.ThreadId == threadId.Value && m.UserId == userId && m.Role == "user")
            .ToListAsync(ct))
            .OrderBy(m => m.CreatedAt)
            .ToList();

        for (var i = 0; i < userMessages.Count; i++)
        {
            var imgs = userMessages[i].Attachments
                .Where(a => a.Kind == ChatAttachmentKinds.Image)
                .OrderBy(a => a.CreatedAt)
                .ToList();
            if (imgs.Count > 0)
            {
                map[i] = imgs;
            }
        }

        return map;
    }

    private async Task<string> RunGetCourseAsync(
        ClaimsPrincipal principal,
        Guid? courseId,
        LearnScopeFilter? learnScope,
        CancellationToken ct)
    {
        if (!courseId.HasValue && learnScope is not null && learnScope.CourseIdsContainingAllowedItems.Count == 1)
        {
            courseId = learnScope.CourseIdsContainingAllowedItems.First();
        }

        if (!courseId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "courseId is required." }, JsonOptions);
        }

        if (learnScope is not null && !learnScope.HasAnyItemInCourse(courseId.Value))
        {
            return JsonSerializer.Serialize(new { error = "Access denied: course is outside this Learn session's scope." }, JsonOptions);
        }

        var result = await knowledge.GetCourseAsync(principal, false, courseId.Value, ct, learnScope);
        if (learnScope is not null && result.IsSuccess && result.Value is not null)
        {
            var wholeCourseAllowed = learnScope.IsCourseAllowed(courseId.Value);
            var filteredNotes = wholeCourseAllowed
                ? result.Value.CourseNotes.Where(n => n.EffectiveAllowAgentRead).ToList()
                : [];
            var filteredArtifacts = wholeCourseAllowed
                ? result.Value.CourseArtifacts.Where(a => a.AllowAgentRead).ToList()
                : [];
            var filteredActivities = wholeCourseAllowed
                ? result.Value.Course.Activities
                : result.Value.Course.Activities
                    .Select(a => a with
                    {
                        Items = a.Items.Where(i => learnScope.IsActivityItemAllowed(i.Id)).ToList(),
                    })
                    .Where(a => a.Items.Count > 0)
                    .ToList();

            var filteredCourse = result.Value.Course with
            {
                Activities = filteredActivities,
                NoteCount = filteredNotes.Count,
                ArtifactCount = filteredArtifacts.Count,
            };
            result = KnowledgeResult.Ok(new KnowledgeCourseDetailDto(
                filteredCourse,
                filteredNotes,
                filteredArtifacts));
        }

        return SerializeResult(result);
    }

    private async Task<string> RunSearchKnowledgeAsync(
        ClaimsPrincipal principal,
        JsonElement root,
        Guid? lockedCourseId,
        LearnScopeFilter? learnScope,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var query = GetOptionalString(root, "query") ?? string.Empty;
        var scope = GetOptionalString(root, "scope") ?? "all";
        var courseId = lockedCourseId ?? GetOptionalGuid(root, "courseId");
        var limit = GetOptionalInt(root, "limit", KnowledgeReadService.DefaultSearchLimit);

        var result = await knowledge.SearchKnowledgeAsync(principal, false, query, scope, courseId, limit, ct, learnScope);
        if (learnScope is null && result.IsSuccess && result.Value is not null)
        {
            foreach (var hit in result.Value.Hits)
            {
                if (string.Equals(hit.SourceType, "note", StringComparison.OrdinalIgnoreCase)
                    && string.IsNullOrWhiteSpace(hit.Snippet))
                {
                    continue;
                }

                citations.TryAdd(
                    (hit.SourceType, hit.Id),
                    new ChatCitationDto(hit.SourceType, hit.Id, hit.Title, hit.LinkLabel, hit.PageLabel));
            }
        }

        return SerializeResult(result);
    }

    private async Task<string> RunReadNoteAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        LearnScopeFilter? learnScope,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var noteId = GetOptionalGuid(root, "noteId");
        if (!noteId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "noteId is required." }, JsonOptions);
        }

        if (learnScope is not null)
        {
            var noteEntity = await db.Notes
                .AsNoTracking()
                .FirstOrDefaultAsync(n => n.Id == noteId.Value && n.UserId == userId && n.DeletedAt == null, ct);
            if (noteEntity is not null && !await knowledge.IsNoteAllowedForLearnAsync(userId, learnScope, noteEntity, ct))
            {
                return JsonSerializer.Serialize(
                    new { error = "Access denied: note is private or outside this Learn session's scope." },
                    JsonOptions);
            }
        }

        var result = await knowledge.ReadNoteAsync(principal, false, noteId.Value, ct, learnScope);
        if (result.IsSuccess && result.Value is not null)
        {
            if (lockedCourseId.HasValue && result.Value.Note.UniversityCourseId != lockedCourseId.Value)
            {
                return JsonSerializer.Serialize(
                    new { error = "Access denied: note does not belong to the selected course." },
                    JsonOptions);
            }

            if (!string.IsNullOrWhiteSpace(result.Value.Note.Content))
            {
                citations[("note", result.Value.Note.Id)] = new ChatCitationDto(
                    "note",
                    result.Value.Note.Id,
                    result.Value.Note.Title,
                    result.Value.Note.LinkLabel,
                    null);
            }
        }

        return SerializeResult(result);
    }

    private async Task<string> RunListArtifactsAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        LearnScopeFilter? learnScope,
        CancellationToken ct)
    {
        if (!TryGetOptionalGuid(root, "noteId", out var noteId, out var idErr)
            || !TryGetOptionalGuid(root, "universityCourseId", out var courseId, out idErr)
            || !TryGetOptionalGuid(root, "universityActivityItemId", out var itemId, out idErr)
            || !TryGetOptionalGuid(root, "learningCurriculumId", out var learningCurriculumId, out idErr)
            || !TryGetOptionalGuid(root, "learningTopicId", out var learningTopicId, out idErr)
            || !TryGetOptionalGuid(root, "calendarEventId", out var eventId, out idErr))
        {
            return JsonSerializer.Serialize(new { error = idErr ?? "Invalid GUID argument." }, JsonOptions);
        }

        if (learnScope is not null)
        {
            if (eventId.HasValue)
            {
                return JsonSerializer.Serialize(
                    new { error = "Access denied: calendar events are outside this Learn session's scope." },
                    JsonOptions);
            }

            return SerializeResult(await knowledge.ListLearnScopedArtifactsAsync(
                userId,
                learnScope,
                ct,
                noteId,
                courseId,
                itemId,
                learningCurriculumId,
                learningTopicId));
        }

        var occStart = GetOptionalDateTimeOffset(root, "occurrenceStartAt");

        if (lockedCourseId.HasValue)
        {
            if (eventId.HasValue)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: calendar events are outside this course scope." }, JsonOptions);
            }

            if (learningCurriculumId.HasValue || learningTopicId.HasValue)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: learning curriculums and topics are outside this course scope." }, JsonOptions);
            }

            if (courseId.HasValue && courseId.Value != lockedCourseId.Value)
            {
                return JsonSerializer.Serialize(new { error = "Access denied: courseId does not match the selected course." }, JsonOptions);
            }

            if (itemId.HasValue)
            {
                var belongs = await db.UniversityActivityItems.AnyAsync(
                    i => i.Id == itemId.Value && i.UserId == userId && i.CourseId == lockedCourseId.Value,
                    ct);
                if (!belongs)
                {
                    return JsonSerializer.Serialize(new { error = "Access denied: activity item does not belong to the selected course." }, JsonOptions);
                }
            }
            else if (noteId.HasValue)
            {
                var belongs = await db.Notes.AnyAsync(
                    n => n.Id == noteId.Value && n.UserId == userId && n.DeletedAt == null && n.UniversityCourseId == lockedCourseId.Value,
                    ct);
                if (!belongs)
                {
                    return JsonSerializer.Serialize(new { error = "Access denied: note does not belong to the selected course." }, JsonOptions);
                }
            }
            else if (!courseId.HasValue)
            {
                courseId = lockedCourseId.Value;
            }
        }

        return SerializeResult(await knowledge.ListArtifactsAsync(
            principal,
            false,
            noteId,
            courseId,
            itemId,
            eventId,
            occStart,
            ct,
            learningCurriculumId,
            learningTopicId));
    }

    private async Task<string> RunReadArtifactTextAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        Guid? lockedCourseId,
        LearnScopeFilter? learnScope,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var attachmentId = GetOptionalGuid(root, "attachmentId");
        if (!attachmentId.HasValue)
        {
            return JsonSerializer.Serialize(new { error = "attachmentId is required." }, JsonOptions);
        }

        if (lockedCourseId.HasValue || learnScope is not null)
        {
            var att = await db.Attachments
                .AsNoTracking()
                .FirstOrDefaultAsync(a => a.Id == attachmentId.Value && a.UserId == userId && a.DeletedAt == null, ct);
            if (att is null)
            {
                return JsonSerializer.Serialize(new { error = "Artifact not found." }, JsonOptions);
            }

            if (learnScope is not null && !await knowledge.IsAttachmentAllowedForLearnAsync(userId, learnScope, att, ct))
            {
                return JsonSerializer.Serialize(
                    new { error = "Access denied: artifact is private or outside this Learn session's scope." },
                    JsonOptions);
            }

            if (lockedCourseId.HasValue)
            {
                var inCourse = att.UniversityCourseId == lockedCourseId.Value;
                if (!inCourse && att.NoteId.HasValue)
                {
                    inCourse = await db.Notes.AnyAsync(
                        n => n.Id == att.NoteId.Value && n.UserId == userId && n.DeletedAt == null && n.UniversityCourseId == lockedCourseId.Value,
                        ct);
                }

                if (!inCourse)
                {
                    return JsonSerializer.Serialize(new { error = "Access denied: artifact does not belong to the selected course." }, JsonOptions);
                }
            }
        }

        var startChunk = GetOptionalInt(root, "startChunk", 0);
        var maxChunks = GetOptionalInt(root, "maxChunks", KnowledgeReadService.DefaultArtifactMaxChunks);
        var result = await knowledge.ReadArtifactTextAsync(principal, false, attachmentId.Value, startChunk, maxChunks, ct);

        if (result.IsSuccess && result.Value is not null)
        {
            var pageLabel = result.Value.Chunks.Count > 0 ? result.Value.Chunks[0].PageLabel : null;
            citations[("artifact", result.Value.AttachmentId)] = new ChatCitationDto(
                "artifact",
                result.Value.AttachmentId,
                result.Value.FileName,
                null,
                pageLabel);
        }

        return SerializeResult(result);
    }

    private async Task<string> BuildFallbackRagContextAsync(
        ClaimsPrincipal principal,
        string userPrompt,
        Guid? courseId,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var sb = new StringBuilder();
        if (courseId.HasValue)
        {
            var courseRes = await knowledge.GetCourseAsync(principal, false, courseId.Value, ct);
            if (courseRes.IsSuccess && courseRes.Value is not null)
            {
                sb.AppendLine(CultureInfo.InvariantCulture, $"Course: {courseRes.Value.Course.Name} ({courseRes.Value.Course.Code})");
            }
        }

        var search = await knowledge.SearchKnowledgeAsync(principal, false, userPrompt, "all", courseId, 6, ct);
        if (search.IsSuccess && search.Value is not null)
        {
            foreach (var hit in search.Value.Hits)
            {
                citations.TryAdd(
                    (hit.SourceType, hit.Id),
                    new ChatCitationDto(hit.SourceType, hit.Id, hit.Title, hit.LinkLabel, hit.PageLabel));
                sb.AppendLine(CultureInfo.InvariantCulture, $"- [{hit.SourceType}] {hit.Title} ({hit.PageLabel ?? hit.LinkLabel ?? "note"}): {hit.Snippet}");
            }
        }

        return sb.Length == 0 ? "(No matching notes or artifacts found.)" : sb.ToString();
    }

    private static string BuildSystemPrompt(
        Guid? courseId,
        string? courseName,
        bool enableWebSearch = true,
        bool allowWriteTools = true,
        bool enablePlotRunner = false,
        bool enableEmailRead = false,
        bool allowEmailSuggestions = false)
    {
        var todayUtc = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var modeNotes = new StringBuilder();
        if (!allowWriteTools)
        {
            modeNotes.AppendLine("MODE: Read-only. You cannot create, edit, or modify any notes, events, tasks, or university items in this chat.");
        }

        if (!enableWebSearch)
        {
            modeNotes.AppendLine("WEB SEARCH: Disabled for this chat (do not attempt web searches; you may still read explicit URLs sent by the user via `fetch_url`).");
        }

        modeNotes.AppendLine(enableEmailRead
            ? "EMAIL: Enabled for this chat. You can use `read_email` to search and read the user's connected mailboxes (read-only; you can never send or draft email)."
            : "EMAIL: Disabled for this chat (do not attempt to read email; the `read_email` tool is unavailable until the user enables the Email toggle).");

        if (allowEmailSuggestions)
        {
            modeNotes.AppendLine("EMAIL SUGGESTIONS: Enabled. Use `propose_change` to record proposed calendar, course, or activity-item changes as pending proposals for the user to approve. Never apply those changes directly; tell the user the proposal is waiting in Agent Proposals.");
        }

        var extraDirectives = modeNotes.Length > 0 ? "\n" + modeNotes.ToString().TrimEnd() : string.Empty;

        var plotGuidance = enablePlotRunner
            ? """
            4. Quantitative Matplotlib Plot (`render_plot` tool):
               - Prefer `render_plot` for quantitative math, function graphs, statistical distributions, data visualizations, signal/phase plots, and scientific charts (`svg` default for crisp scalable figures, or `png` for dense heatmaps/3D).
               - Reserve `svg` fenced blocks for simple conceptual diagrams, schematics, or geometry sketches, and `explainer` fenced blocks (or `create_explainer`) for interactive simulations with user controls.
               - Write clean Python using `matplotlib.pyplot` (`plt`), `numpy` (`np`), or `scipy` (do NOT call `plt.savefig()` or `plt.show()`). Embed the returned `markdown` image link directly in your reply or note. If `render_plot` returns a Python traceback/error, fix your code and retry.
            """
            : string.Empty;

        var explainerGuidance = $"""
            VISUALS & INTERACTIVE EXPLAINERS (use sparingly — default to concise plain Markdown):
            1. Static SVG Illustration (```svg fenced block — works in BOTH chat replies and Markdown notes created/updated via `create_note`/`update_note`):
               - Use when a clean, lightweight static diagram, schematic, architecture sketch, geometry figure, tree/graph drawing, or conceptual illustration clarifies an answer or enriches a note without needing interactive controls.
               - Write clean, valid standalone `<svg viewBox="0 0 W H" xmlns="http://www.w3.org/2000/svg">...</svg>` with explicit `viewBox`, crisp typography, and Atrium CSS variables (`var(--text)`, `var(--text-muted)`, `var(--accent)`, `var(--accent-soft)`, `var(--surface)`, `var(--surface-subtle)`, `var(--border)`, `var(--ok)`, `var(--warn)`) so it adapts to light & dark themes. Zero `<script>` tags, zero event handlers, zero external URLs.
            2. Inline Interactive Explainer (```explainer fenced block, embedded in fullscreen chat):
               - DEFAULT TO NO VISUAL. Most questions should be answered in clean Markdown text.
               - ONLY emit a ```explainer block when: (a) the user explicitly asks for an interactive visual/infographic/simulation, OR (b) the user asks to explain a concrete system, algorithm, data structure, math/physics/engineering mechanism, state machine, or quantitative relationship where manipulating parameters or stepping through visual states genuinely clarifies something prose or a static SVG cannot (e.g. Dijkstra's algorithm, Fourier series, sorting, memory layout, supply/demand curves).
               - NEVER emit one for general knowledge, biographies, "why/how" trivia, or conceptual/humanities questions unless explicitly asked.
               - NEVER build a "tabbed text box" or bullet list disguised as an infographic — if it isn't a real diagram, graph, plot, or interactive simulation, just write Markdown (or a static ```svg if a simple diagram helps).
               - Format: self-contained HTML body fragment (optional <style> + semantic HTML + vanilla <script>), compact (~240–480px tall), Atrium CSS vars, $...$/$$...$$ for math, live theme colors via window.atrium.getCssVar(...) / window.atrium.onThemeChange(...), zero external CDN scripts/fonts.
            3. Full Saved Interactive Explainer (`create_explainer` tool, when write tools are enabled):
               - ONLY call `create_explainer` when the user explicitly asks to create/save a full interactive explainer page (or during an explainer generation/iteration flow). Research via `web_search`/`fetch_url` and/or notes first as needed. Omit `courseId` and `universityActivityItemId` to save to General Notes, or pass them to attach to a university course/lecture. Use `read_explainer` + `patch_explainer` (or `update_explainer`) when iterating on an existing saved explainer.
            {plotGuidance}
            """;

        var noteCitationGuidance = allowWriteTools
            ? """
            When creating or updating Markdown notes via `create_note` or `update_note` that reference uploaded PDFs/slides, other notes, or websites, record clickable inline citations using Atrium's internal citation URLs (use `atrium://` links ONLY inside notes, never in chat replies):
            - PDF / slide citation: `[Short Label](atrium://pdf/<attachmentId>?page=<1-based-page>&quote=<url-encoded-3-to-8-word-excerpt>)` — always use the exact `attachmentId` returned by tools (never invent UUIDs) and the exact 1-based page number from `read_artifact_text`'s `pageLabel` (e.g. `Page 12` -> `page=12`; omit `page` if absent), plus a short verbatim `quote` from that page.
            - Note citation: `[Note Title](atrium://note/<noteId>?section=<url-encoded-heading>&quote=<url-encoded-3-to-8-word-excerpt>)` — always use the exact `noteId` from `read_note` / `search_knowledge` (never invent UUIDs), plus the referenced `section` heading and/or a short verbatim `quote`.
            - Website citation: `[Site or Page Title](atrium://web?url=<url-encoded-https-url>&title=<url-encoded-page-or-site-title>&quote=<optional-url-encoded-short-excerpt>)` — use when citing information from `web_search` or `fetch_url`.
            - Always URL-encode spaces and parentheses (`%20`, `%28`, `%29`) in query parameters (or pick plain-word excerpts without parentheses) so Markdown link syntax stays valid.
            These inline citations render as compact numbered superscripts (`¹`, `²`, …) with hover details, a numbered Sources footer at the bottom of the note, and click-to-open navigation (split-pane jump & highlight for PDFs/notes, external link for websites).
            Whenever creating or updating a study/reference note via `create_note` or `update_note`, also provide an optional `readAloudScript` containing natural spoken narration (read LaTeX formulas in spoken English, describe any embedded images/plots/diagrams verbally, and omit Markdown formatting characters like `#`, `*`, backticks, or raw URLs).
            """
            : string.Empty;

        if (courseId.HasValue)
        {
            return $"""
                You are Atrium's study assistant. Today's UTC date is {todayUtc}.
                You are strictly scoped to the university course "{courseName ?? "Selected Course"}" (courseId: {courseId.Value}).{extraDirectives}
                Use your available tools to inspect exact course notes and uploaded slides/PDFs before answering.
                Be concise, cite the note title or slide/page label when referencing material, and say clearly if the course materials do not contain the answer.
                Format chat replies for a narrow sidebar (prefer short bullet lists or compact 2-3 column tables), while using rich Markdown (headings, Obsidian callouts, GFM tables, code blocks, LaTeX, and embedded PDF figures) inside notes when write tools are enabled.
                {noteCitationGuidance}
                {explainerGuidance}
                """;
        }

        return $"""
            You are Atrium's personal assistant. Today's UTC date is {todayUtc}.{extraDirectives}
            Always use your read tools to look up real data before answering (daily checklist, calendar events, university courses/lectures, structured learning curriculums & spaced-review recommendations, Markdown notes, uploaded study artifacts, attached chat files via `query_chat_ics`/`read_chat_attachment`, web search via `web_search`, and links via `fetch_url`).
            When write tools are enabled and the user asks you to set up a university course from a syllabus URL and/or attached .ics calendar: (1) call `fetch_url` on the syllabus link, (2) call `query_chat_ics` (first without query if needed to inspect distinct course names, then filtered for the target course), (3) call `create_course` and `create_activity` for each component (lecture, laboratory, practice, midterm, homework_assignment, exam, etc.), and (4) call `create_activity_items` in batches (up to 50 items per call) to populate all dated lectures, labs, and assessments with themes, notes, and rooms.
            When the user asks you to save, create, or update a cooking recipe: ALWAYS use `create_recipe` or `update_recipe` (not `create_note`) so that ingredients are tracked structurally in the database and synced into the Markdown note automatically. Before creating or updating a recipe, call `list_ingredients` to reuse existing canonical ingredient names (generic types like "tomato", "tomato paste", "kidney beans" rather than brand names).
            When write tools are enabled and the user asks to design or expand a self-directed study roadmap (outside a university course), use `create_curriculum` (or `update_curriculum_structure`) with modules, topics, and `tempKey`/`prerequisiteTempKeys` dependencies.
            Be concise, helpful, and cite the note title, URL, or file/page label when referencing material.
            Format chat replies for a narrow sidebar (prefer short bullet lists or compact 2-3 column tables), while using rich Markdown inside notes created via `create_note`/`update_note` and recipes created via `create_recipe`/`update_recipe`.
            {noteCitationGuidance}
            {explainerGuidance}
            """;
    }

    private async Task<string> RunGetRecipeAsync(
        Guid userId,
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var recipeId = GetOptionalGuid(root, "recipeId");
        var noteId = GetOptionalGuid(root, "noteId");
        RecipeDetailDto? detail = null;
        if (recipeId.HasValue)
        {
            detail = await recipeService.GetRecipeByIdAsync(userId, recipeId.Value, enforceAgentPrivacy: false, ct);
        }
        else if (noteId.HasValue)
        {
            detail = await recipeService.GetRecipeByNoteIdAsync(userId, noteId.Value, enforceAgentPrivacy: false, ct);
        }
        else
        {
            return JsonSerializer.Serialize(new { error = "Provide either recipeId or noteId." }, JsonOptions);
        }

        if (detail is null)
        {
            return JsonSerializer.Serialize(new { error = "Recipe not found." }, JsonOptions);
        }

        citations[("note", detail.NoteId)] = new ChatCitationDto("note", detail.NoteId, detail.Title, "Recipe", null);
        return JsonSerializer.Serialize(detail, JsonOptions);
    }

    private async Task<string> RunCreateRecipeAsync(
        Guid userId,
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var ingredients = ParseRecipeIngredients(root, out var ingError);
        if (ingError is not null)
        {
            return JsonSerializer.Serialize(new { error = ingError }, JsonOptions);
        }

        var result = await recipeService.CreateRecipeAsync(
            userId,
            new CreateRecipeRequest(
                Title: GetOptionalString(root, "title"),
                Content: GetOptionalString(root, "content"),
                IsShared: GetOptionalBool(root, "isShared", false),
                AllowAgentRead: true,
                Servings: GetOptionalNullableInt(root, "servings"),
                PrepMinutes: GetOptionalNullableInt(root, "prepMinutes"),
                CookMinutes: GetOptionalNullableInt(root, "cookMinutes"),
                SourceUrl: GetOptionalString(root, "sourceUrl"),
                Ingredients: ingredients),
            ct);

        if (!result.IsSuccess || result.Value is null)
        {
            return JsonSerializer.Serialize(new { error = result.Error ?? "Failed to create recipe." }, JsonOptions);
        }

        citations[("note", result.Value.NoteId)] = new ChatCitationDto("note", result.Value.NoteId, result.Value.Title, "Recipe", null);
        await writeEventAsync(new { type = "mutation", domain = "notes", id = result.Value.NoteId, title = result.Value.Title });
        return JsonSerializer.Serialize(result.Value, JsonOptions);
    }

    private async Task<string> RunUpdateRecipeAsync(
        Guid userId,
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var recipeId = GetOptionalGuid(root, "recipeId");
        if (recipeId is null)
        {
            return JsonSerializer.Serialize(new { error = "recipeId is required." }, JsonOptions);
        }

        IReadOnlyList<RecipeIngredientInput>? ingredients = null;
        if (root.TryGetProperty("ingredients", out _))
        {
            ingredients = ParseRecipeIngredients(root, out var ingError);
            if (ingError is not null)
            {
                return JsonSerializer.Serialize(new { error = ingError }, JsonOptions);
            }
        }

        var result = await recipeService.UpdateRecipeAsync(
            userId,
            recipeId.Value,
            new UpdateRecipeRequest(
                Title: GetOptionalString(root, "title"),
                Content: GetOptionalString(root, "content"),
                IsShared: GetOptionalNullableBool(root, "isShared"),
                Servings: GetOptionalNullableInt(root, "servings"),
                PrepMinutes: GetOptionalNullableInt(root, "prepMinutes"),
                CookMinutes: GetOptionalNullableInt(root, "cookMinutes"),
                SourceUrl: GetOptionalString(root, "sourceUrl"),
                Ingredients: ingredients),
            enforceAgentPrivacy: false,
            ct);

        if (!result.IsSuccess || result.Value is null)
        {
            return JsonSerializer.Serialize(new { error = result.Error ?? "Failed to update recipe." }, JsonOptions);
        }

        citations[("note", result.Value.NoteId)] = new ChatCitationDto("note", result.Value.NoteId, result.Value.Title, "Recipe", null);
        await writeEventAsync(new { type = "mutation", domain = "notes", id = result.Value.NoteId, title = result.Value.Title });
        return JsonSerializer.Serialize(result.Value, JsonOptions);
    }

    private static List<RecipeIngredientInput> ParseRecipeIngredients(JsonElement root, out string? error)
    {
        error = null;
        var list = new List<RecipeIngredientInput>();
        if (!root.TryGetProperty("ingredients", out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return list;
        }

        if (el.ValueKind != JsonValueKind.Array)
        {
            error = "ingredients must be an array.";
            return list;
        }

        foreach (var item in el.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                error = "Each ingredient must be an object.";
                return list;
            }

            decimal? qty = null;
            if (item.TryGetProperty("quantity", out var qtyEl) && qtyEl.ValueKind != JsonValueKind.Null)
            {
                if (qtyEl.ValueKind == JsonValueKind.Number && qtyEl.TryGetDecimal(out var parsedQty))
                {
                    qty = parsedQty;
                }
                else if (qtyEl.ValueKind == JsonValueKind.String
                    && decimal.TryParse(qtyEl.GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var parsedStrQty))
                {
                    qty = parsedStrQty;
                }
            }

            list.Add(new RecipeIngredientInput(
                IngredientId: GetOptionalGuid(item, "ingredientId"),
                Name: GetOptionalString(item, "name"),
                Category: GetOptionalString(item, "category"),
                Quantity: qty,
                Unit: GetOptionalString(item, "unit"),
                Preparation: GetOptionalString(item, "preparation"),
                GroupName: GetOptionalString(item, "groupName")));
        }

        return list;
    }

    private static bool? GetOptionalNullableBool(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var el)) return null;
        return el.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            _ => null,
        };
    }

    private static int? GetOptionalNullableInt(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var el) || el.ValueKind != JsonValueKind.Number) return null;
        return el.TryGetInt32(out var val) ? val : null;
    }

    private static JsonArray BuildToolsSchema(
        bool courseScopedOnly,
        bool enableWebSearch = true,
        bool allowWriteTools = true,
        bool enablePlotRunner = false,
        bool enableEmailRead = false,
        bool allowEmailSuggestions = false)
    {
        var arr = new JsonArray();

        if (!courseScopedOnly)
        {
            arr.Add(BuildTool("get_day", "Get the user's daily checklist and daily note for a yyyy-MM-dd date (defaults to today).", new JsonObject
            {
                ["date"] = new JsonObject { ["type"] = "string", ["description"] = "Optional date in yyyy-MM-dd format." },
            }));
            arr.Add(BuildTool("list_events", "List expanded calendar events in a date range (defaults to today + 7 days, max 90 days).", new JsonObject
            {
                ["from"] = new JsonObject { ["type"] = "string", ["description"] = "Optional ISO-8601 start timestamp." },
                ["to"] = new JsonObject { ["type"] = "string", ["description"] = "Optional ISO-8601 end timestamp." },
            }));
            arr.Add(BuildTool("list_courses", "List university courses with attendance, note counts, and artifact counts.", new JsonObject
            {
                ["semester"] = new JsonObject { ["type"] = "string", ["description"] = "Optional semester filter." },
                ["status"] = new JsonObject { ["type"] = "string", ["description"] = "Optional status: active, completed, archived." },
            }));
            arr.Add(BuildTool("list_notes_tree", "List folders, general notes, university notes, learning curriculum notes, event notes, and daily notes.", new JsonObject
            {
                ["includeUniversity"] = new JsonObject { ["type"] = "boolean" },
                ["includeEvents"] = new JsonObject { ["type"] = "boolean" },
                ["includeDaily"] = new JsonObject { ["type"] = "boolean" },
            }));
            arr.Add(BuildTool("list_curriculums", "List self-directed structured learning curriculums with module/topic counts, mastery percentage, and note/artifact counts.", new JsonObject
            {
                ["status"] = new JsonObject { ["type"] = "string", ["description"] = "Optional status filter: active, completed, archived, or all." },
            }));
            arr.Add(BuildTool("get_curriculum", "Get full details of a structured learning curriculum including modules, topics, prerequisites, mastery stats, and weak concepts.", new JsonObject
            {
                ["curriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Learning curriculum GUID." },
            }, ["curriculumId"]));
            arr.Add(BuildTool("get_review_recommendations", "Get prioritized spaced-review recommendations across assessed university lectures/items and structured learning topics.", new JsonObject
            {
                ["limit"] = new JsonObject { ["type"] = "integer", ["description"] = "Maximum recommendations to return (1-100, default 20)." },
            }));
            arr.Add(BuildTool("query_knowledge_graph", "Query the user's personal knowledge graph for known concepts, missing prerequisites, or high-mastery cross-domain analogies.", new JsonObject
            {
                ["topic"] = new JsonObject { ["type"] = "string", ["description"] = "Concept or topic to query." },
                ["mode"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("mastery", "prerequisites", "analogies") },
                ["currentDomain"] = new JsonObject { ["type"] = "string", ["description"] = "Optional current study domain to exclude from analogies." },
                ["maxResults"] = new JsonObject { ["type"] = "integer" },
            }, ["topic"]));
        }

        arr.Add(BuildTool(
            "get_course",
            courseScopedOnly
                ? "Get full details of the selected university course including lectures, schedules, notes, and artifacts."
                : "Get full details of a university course including activities, lectures, notes, and artifacts.",
            courseScopedOnly
                ? new JsonObject()
                : new JsonObject { ["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "Course GUID." } },
            courseScopedOnly ? null : ["courseId"]));

        arr.Add(BuildTool(
            "search_knowledge",
            courseScopedOnly
                ? "Full-text search across notes and extracted artifact text within the selected course."
                : "Full-text search across all notes and extracted artifact text (PDFs, slides, docs).",
            new JsonObject
            {
                ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Search query text." },
                ["scope"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("all", "notes", "artifacts") },
                ["limit"] = new JsonObject { ["type"] = "integer", ["description"] = "Max results (1-25)." },
            },
            ["query"]));

        arr.Add(BuildTool(
            "read_note",
            "Read the full Markdown content and attached artifact metadata of a note by its GUID.",
            new JsonObject
            {
                ["noteId"] = new JsonObject { ["type"] = "string", ["description"] = "Note GUID." },
            },
            ["noteId"]));

        var listArtifactsProperties = new JsonObject
        {
            ["noteId"] = new JsonObject { ["type"] = "string" },
            ["universityCourseId"] = new JsonObject { ["type"] = "string" },
            ["universityActivityItemId"] = new JsonObject { ["type"] = "string" },
        };
        if (!courseScopedOnly)
        {
            listArtifactsProperties["learningCurriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Structured learning curriculum GUID." };
            listArtifactsProperties["learningTopicId"] = new JsonObject { ["type"] = "string", ["description"] = "Structured learning topic GUID." };
        }

        arr.Add(BuildTool(
            "list_artifacts",
            courseScopedOnly
                ? "List uploaded artifacts attached to a course, lecture/activity item, or note."
                : "List uploaded artifacts attached to a course, lecture/activity item, structured learning curriculum/topic, or note.",
            listArtifactsProperties));

        arr.Add(BuildTool(
            "read_artifact_text",
            "Read paginated extracted plain text chunks (by page/slide) from an uploaded artifact.",
            new JsonObject
            {
                ["attachmentId"] = new JsonObject { ["type"] = "string", ["description"] = "Artifact attachment GUID." },
                ["startChunk"] = new JsonObject { ["type"] = "integer", ["description"] = "0-based starting chunk index." },
                ["maxChunks"] = new JsonObject { ["type"] = "integer", ["description"] = "Chunks to read (1-20)." },
            },
            ["attachmentId"]));

        arr.Add(BuildTool(
            "create_note",
            "Create a new Markdown note (supports rich formatting: headings, GFM tables, callouts, code blocks, LaTeX math, and embedded images). Can attach to a university lecture/item or course.",
            new JsonObject
            {
                ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Note title." },
                ["content"] = new JsonObject { ["type"] = "string", ["description"] = "Full Markdown content." },
                ["readAloudScript"] = new JsonObject { ["type"] = "string", ["description"] = "Optional natural spoken narration script for Read Aloud (plain English math, verbal descriptions of images/plots/diagrams, zero Markdown syntax)." },
                ["universityCourseId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional university course GUID." },
                ["universityActivityItemId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional university lecture/item GUID." },
                ["folderId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional folder GUID." },
            },
            ["title", "content"]));

        arr.Add(BuildTool(
            "update_note",
            "Update an existing Markdown note's title and/or content (e.g. to embed extracted PDF images or refine a study guide).",
            new JsonObject
            {
                ["noteId"] = new JsonObject { ["type"] = "string", ["description"] = "Note GUID." },
                ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Optional new title." },
                ["content"] = new JsonObject { ["type"] = "string", ["description"] = "Optional new Markdown content." },
                ["readAloudScript"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated spoken narration script for Read Aloud." },
            },
            ["noteId"]));

        arr.Add(BuildTool(
            "extract_pdf_images",
            "Extract diagrams/figures from specific pages of a PDF artifact (automatically skipping slide backgrounds and rendering vector-diagram slides to PNG), attach them to a target note, and return Markdown embeds ![caption](/api/attachments/id). Always pass the specific slide numbers via 'pages' (e.g. [5, 11, 22]).",
            new JsonObject
            {
                ["attachmentId"] = new JsonObject { ["type"] = "string", ["description"] = "Source PDF artifact GUID." },
                ["noteId"] = new JsonObject { ["type"] = "string", ["description"] = "Target note GUID." },
                ["pages"] = new JsonObject
                {
                    ["type"] = "array",
                    ["items"] = new JsonObject { ["type"] = "integer" },
                    ["description"] = "Specific 1-based page/slide numbers containing diagrams to extract or render (e.g. [5, 11, 39]).",
                },
                ["startPage"] = new JsonObject { ["type"] = "integer" },
                ["endPage"] = new JsonObject { ["type"] = "integer" },
                ["maxImages"] = new JsonObject { ["type"] = "integer", ["description"] = "Max images to extract (1-6)." },
            },
            ["attachmentId", "noteId"]));

        arr.Add(BuildTool(
            "create_activity_item",
            "Create a new lecture, lab, assignment, or exam item under a university course activity.",
            new JsonObject
            {
                ["activityId"] = new JsonObject { ["type"] = "string", ["description"] = "Activity GUID." },
                ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Item title." },
                ["theme"] = new JsonObject { ["type"] = "string" },
                ["notes"] = new JsonObject { ["type"] = "string" },
                ["sequenceNumber"] = new JsonObject { ["type"] = "integer" },
                ["startAt"] = new JsonObject { ["type"] = "string", ["description"] = "Optional ISO-8601 start timestamp." },
                ["endAt"] = new JsonObject { ["type"] = "string", ["description"] = "Optional ISO-8601 end timestamp." },
                ["isAllDay"] = new JsonObject { ["type"] = "boolean" },
                ["location"] = new JsonObject { ["type"] = "string" },
            },
            ["activityId", "title"]));

        if (!courseScopedOnly)
        {
            arr.Add(BuildTool(
                "create_checklist_item",
                "Add a task to the user's daily checklist.",
                new JsonObject
                {
                    ["title"] = new JsonObject { ["type"] = "string" },
                    ["date"] = new JsonObject { ["type"] = "string", ["description"] = "Optional yyyy-MM-dd date." },
                    ["dueTime"] = new JsonObject { ["type"] = "string", ["description"] = "Optional 24h HH:mm time." },
                },
                ["title"]));

            arr.Add(BuildTool(
                "toggle_checklist_item",
                "Mark a daily checklist item completed or incomplete.",
                new JsonObject
                {
                    ["itemId"] = new JsonObject { ["type"] = "string" },
                    ["isCompleted"] = new JsonObject { ["type"] = "boolean" },
                },
                ["itemId", "isCompleted"]));

            arr.Add(BuildTool(
                "create_event",
                "Create a new calendar event.",
                new JsonObject
                {
                    ["title"] = new JsonObject { ["type"] = "string" },
                    ["startAt"] = new JsonObject { ["type"] = "string", ["description"] = "ISO-8601 start timestamp." },
                    ["endAt"] = new JsonObject { ["type"] = "string", ["description"] = "ISO-8601 end timestamp." },
                    ["calendarId"] = new JsonObject { ["type"] = "string" },
                    ["isAllDay"] = new JsonObject { ["type"] = "boolean" },
                    ["location"] = new JsonObject { ["type"] = "string" },
                    ["description"] = new JsonObject { ["type"] = "string" },
                    ["recurrenceRule"] = new JsonObject { ["type"] = "string" },
                },
                ["title", "startAt", "endAt"]));

            arr.Add(BuildTool(
                "create_course",
                "Create a new university course.",
                new JsonObject
                {
                    ["name"] = new JsonObject { ["type"] = "string" },
                    ["code"] = new JsonObject { ["type"] = "string" },
                    ["semester"] = new JsonObject { ["type"] = "string" },
                    ["instructor"] = new JsonObject { ["type"] = "string" },
                    ["credits"] = new JsonObject { ["type"] = "number" },
                    ["color"] = new JsonObject { ["type"] = "string" },
                    ["description"] = new JsonObject { ["type"] = "string" },
                },
                ["name"]));

            arr.Add(BuildTool(
                "create_activity",
                "Create an activity group (lecture, practice, laboratory, homework_assignment, semester_assignment, midterm, exam) inside a university course.",
                new JsonObject
                {
                    ["courseId"] = new JsonObject { ["type"] = "string" },
                    ["activityType"] = new JsonObject { ["type"] = "string" },
                    ["title"] = new JsonObject { ["type"] = "string" },
                    ["defaultLocation"] = new JsonObject { ["type"] = "string" },
                    ["minAttendanceCount"] = new JsonObject { ["type"] = "integer" },
                    ["minAttendancePercent"] = new JsonObject { ["type"] = "number" },
                    ["plannedTotalCount"] = new JsonObject { ["type"] = "integer" },
                },
                ["courseId", "activityType"]));

            arr.Add(BuildTool(
                "create_curriculum",
                "Create a structured learning curriculum with optional nested modules and topics (supporting tempKey and prerequisiteTempKeys links) in one atomic call.",
                new JsonObject
                {
                    ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Curriculum title." },
                    ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Optional curriculum overview." },
                    ["goal"] = new JsonObject { ["type"] = "string", ["description"] = "Optional learning goal." },
                    ["color"] = new JsonObject { ["type"] = "string", ["description"] = "Optional 6-digit hex color (e.g. #2f7d6d)." },
                    ["status"] = new JsonObject { ["type"] = "string", ["description"] = "Optional status: active, completed, or archived." },
                    ["modules"] = BuildCurriculumModulesArraySchema(),
                },
                ["title"]));

            arr.Add(BuildTool(
                "update_curriculum_structure",
                "Expand or refine an existing structured learning curriculum by adding modules/topics or updating existing topics and prerequisites atomically.",
                new JsonObject
                {
                    ["curriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Learning curriculum GUID." },
                    ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated curriculum title." },
                    ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated curriculum description." },
                    ["goal"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated learning goal." },
                    ["color"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated 6-digit hex color." },
                    ["status"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated status: active, completed, or archived." },
                    ["addModules"] = BuildCurriculumModulesArraySchema(),
                    ["addTopics"] = new JsonObject
                    {
                        ["type"] = "array",
                        ["items"] = new JsonObject
                        {
                            ["type"] = "object",
                            ["properties"] = new JsonObject
                            {
                                ["moduleId"] = new JsonObject { ["type"] = "string", ["description"] = "Target module GUID in this curriculum." },
                                ["title"] = new JsonObject { ["type"] = "string" },
                                ["description"] = new JsonObject { ["type"] = "string" },
                                ["sortOrder"] = new JsonObject { ["type"] = "integer" },
                                ["status"] = new JsonObject { ["type"] = "string" },
                                ["targetMasteryPercent"] = new JsonObject { ["type"] = "integer" },
                                ["tempKey"] = new JsonObject { ["type"] = "string" },
                                ["prerequisiteTopicIds"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                                ["prerequisiteTempKeys"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                                ["externalLinks"] = BuildExternalLinksArraySchema(),
                            },
                            ["required"] = new JsonArray("moduleId", "title"),
                        },
                    },
                    ["updateTopics"] = new JsonObject
                    {
                        ["type"] = "array",
                        ["items"] = new JsonObject
                        {
                            ["type"] = "object",
                            ["properties"] = new JsonObject
                            {
                                ["topicId"] = new JsonObject { ["type"] = "string", ["description"] = "Existing topic GUID in this curriculum." },
                                ["title"] = new JsonObject { ["type"] = "string" },
                                ["description"] = new JsonObject { ["type"] = "string" },
                                ["sortOrder"] = new JsonObject { ["type"] = "integer" },
                                ["status"] = new JsonObject { ["type"] = "string" },
                                ["targetMasteryPercent"] = new JsonObject { ["type"] = "integer" },
                                ["moduleId"] = new JsonObject { ["type"] = "string" },
                                ["prerequisiteTopicIds"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                                ["prerequisiteTempKeys"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                                ["externalLinks"] = BuildExternalLinksArraySchema(),
                            },
                            ["required"] = new JsonArray("topicId"),
                        },
                    },
                },
                ["curriculumId"]));
        }

        arr.Add(BuildTool(
            "create_activity_items",
            "Batch-create up to 50 lectures, labs, assignments, or exams for a university course activity in one call (optionally scheduling each on the University calendar).",
            new JsonObject
            {
                ["activityId"] = new JsonObject { ["type"] = "string" },
                ["items"] = new JsonObject
                {
                    ["type"] = "array",
                    ["items"] = new JsonObject
                    {
                        ["type"] = "object",
                        ["properties"] = new JsonObject
                        {
                            ["title"] = new JsonObject { ["type"] = "string" },
                            ["theme"] = new JsonObject { ["type"] = "string" },
                            ["notes"] = new JsonObject { ["type"] = "string" },
                            ["sequenceNumber"] = new JsonObject { ["type"] = "integer" },
                            ["startAt"] = new JsonObject { ["type"] = "string" },
                            ["endAt"] = new JsonObject { ["type"] = "string" },
                            ["isAllDay"] = new JsonObject { ["type"] = "boolean" },
                            ["location"] = new JsonObject { ["type"] = "string" },
                        },
                        ["required"] = new JsonArray("title"),
                    },
                },
            },
            ["activityId", "items"]));

        var quizProperties = new JsonObject
        {
            ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Concise quiz title." },
            ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Short summary of quiz scope/difficulty." },
            ["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "University course GUID (optional when course-scoped or when universityActivityItemId is provided)." },
            ["universityActivityItemId"] = new JsonObject { ["type"] = "string", ["description"] = "University lecture/item GUID (omit for a whole-course quiz)." },
        };
        if (!courseScopedOnly)
        {
            quizProperties["learningCurriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Structured learning curriculum GUID (when quizzing a learning curriculum without a university course)." };
            quizProperties["learningTopicId"] = new JsonObject { ["type"] = "string", ["description"] = "Structured learning topic GUID (when quizzing a learning topic without a university course)." };
        }

        quizProperties["purpose"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("practice", "diagnostic", "verification"), ["description"] = "Optional quiz purpose (defaults to practice)." };
        quizProperties["questions"] = new JsonObject
        {
            ["type"] = "array",
            ["items"] = new JsonObject
            {
                ["type"] = "object",
                ["properties"] = new JsonObject
                {
                    ["prompt"] = new JsonObject { ["type"] = "string", ["description"] = "Question text (supports Markdown and LaTeX $...$)." },
                    ["options"] = new JsonObject
                    {
                        ["type"] = "array",
                        ["items"] = new JsonObject { ["type"] = "string" },
                        ["description"] = "2 to 6 answer choices (typically 4).",
                    },
                    ["correctIndex"] = new JsonObject { ["type"] = "integer", ["description"] = "0-based index of the correct option." },
                    ["explanation"] = new JsonObject { ["type"] = "string", ["description"] = "Clear explanation of why the correct answer is right (and why key distractors are wrong)." },
                    ["sourceReference"] = new JsonObject { ["type"] = "string", ["description"] = "Optional slide/page or note title reference." },
                    ["concepts"] = new JsonObject
                    {
                        ["type"] = "array",
                        ["items"] = new JsonObject { ["type"] = "string" },
                        ["description"] = "Optional 1-3 short concept labels tested by this question.",
                    },
                    ["targetKind"] = new JsonObject
                    {
                        ["type"] = "string",
                        ["enum"] = courseScopedOnly ? new JsonArray("uni_item") : new JsonArray("uni_item", "learning_topic"),
                        ["description"] = "Optional target kind for per-question mastery attribution.",
                    },
                    ["targetId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional target entity GUID matching targetKind." },
                },
                ["required"] = new JsonArray("prompt", "options", "correctIndex", "explanation"),
            },
        };

        arr.Add(BuildTool(
            "create_quiz",
            courseScopedOnly
                ? "Create a playable multiple-choice quiz with explanations for a university lecture/activity item or the selected course."
                : "Create a playable multiple-choice quiz with explanations for a university course/lecture or a structured learning curriculum/topic.",
            quizProperties,
            ["title", "questions"]));

        var flashcardProperties = new JsonObject
        {
            ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Concise flashcard deck title." },
            ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Short summary of deck scope/focus." },
            ["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "University course GUID (optional when course-scoped or when universityActivityItemId is provided)." },
            ["universityActivityItemId"] = new JsonObject { ["type"] = "string", ["description"] = "University lecture/item GUID (omit for a whole-course deck)." },
        };
        if (!courseScopedOnly)
        {
            flashcardProperties["learningCurriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Structured learning curriculum GUID." };
            flashcardProperties["learningTopicId"] = new JsonObject { ["type"] = "string", ["description"] = "Structured learning topic GUID." };
        }

        flashcardProperties["cards"] = new JsonObject
        {
            ["type"] = "array",
            ["items"] = new JsonObject
            {
                ["type"] = "object",
                ["properties"] = new JsonObject
                {
                    ["front"] = new JsonObject { ["type"] = "string", ["description"] = "Front of the card: concise term, concept, question, or formula name (supports Markdown and LaTeX $...$)." },
                    ["back"] = new JsonObject { ["type"] = "string", ["description"] = "Back of the card: clear, accurate definition, explanation, formula, or key takeaway (supports Markdown and LaTeX $...$)." },
                    ["hint"] = new JsonObject { ["type"] = "string", ["description"] = "Optional short memory cue or hint without giving away the full answer." },
                    ["category"] = new JsonObject { ["type"] = "string", ["description"] = "Optional short category tag: Glossary, Concept, Formula, Theorem, Comparison, or Example." },
                    ["sourceReference"] = new JsonObject { ["type"] = "string", ["description"] = "Optional slide/page or note title reference." },
                },
                ["required"] = new JsonArray("front", "back"),
            },
        };

        arr.Add(BuildTool(
            "create_flashcards",
            courseScopedOnly
                ? "Create a playable flashcard deck of key concepts, glossary terms, definitions, formulas, and theorems for a university lecture/activity item or the selected course."
                : "Create a playable flashcard deck of key concepts, glossary terms, definitions, formulas, and theorems for a university course/lecture or structured learning curriculum/topic.",
            flashcardProperties,
            ["title", "cards"]));

        var explainerProperties = new JsonObject
        {
            ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Concise explainer title (e.g. 'How Transformer Attention Works' or 'Dijkstra Shortest-Path Visualizer')." },
            ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Short 1-sentence summary of what the explainer teaches and lets the user interact with." },
            ["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional university course GUID (omit all parent IDs to save to General Notes)." },
            ["universityActivityItemId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional university lecture/activity item GUID (omit for a course-wide or General Notes explainer)." },
        };
        if (!courseScopedOnly)
        {
            explainerProperties["learningCurriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional structured learning curriculum GUID." };
            explainerProperties["learningTopicId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional structured learning topic GUID." };
        }
        explainerProperties["html"] = new JsonObject { ["type"] = "string", ["description"] = "Self-contained HTML body fragment (may include <style> and <script>). Vanilla JS/SVG/Canvas only, no external scripts/CDNs, mobile-responsive." };

        arr.Add(BuildTool(
            "create_explainer",
            courseScopedOnly
                ? "Create a full standalone interactive HTML explainer page saved in General Notes or attached to a university course/lecture. Rendered inside Atrium's Atelier Shell (which already injects Atrium CSS tokens --bg/--surface/--surface-subtle/--border/--text/--text-muted/--accent/--accent-soft/--ok/--warn/--danger/--font-display/--font-body/--font-mono, base card/button/slider/callout classes, live light/dark theme sync, and offline KaTeX for $...$/$$...$$ math). Provide only the body HTML fragment with optional <style> and <script> (vanilla JS/SVG/Canvas only, zero external CDN URLs)."
                : "Create a full standalone interactive HTML explainer page saved in General Notes (omit parent IDs), attached to a university course/lecture, or attached to a structured learning curriculum/topic. Rendered inside Atrium's Atelier Shell (which already injects Atrium CSS tokens --bg/--surface/--surface-subtle/--border/--text/--text-muted/--accent/--accent-soft/--ok/--warn/--danger/--font-display/--font-body/--font-mono, base card/button/slider/callout classes, live light/dark theme sync, and offline KaTeX for $...$/$$...$$ math). Provide only the body HTML fragment with optional <style> and <script> (vanilla JS/SVG/Canvas only, zero external CDN URLs).",
            explainerProperties,
            ["title", "html"]));

        arr.Add(BuildTool(
            "read_explainer",
            "Read the current HTML and metadata of an existing interactive explainer by its GUID before patching or iterating on it.",
            new JsonObject
            {
                ["explainerId"] = new JsonObject { ["type"] = "string", ["description"] = "Interactive explainer GUID." },
            },
            ["explainerId"]));

        arr.Add(BuildTool(
            "patch_explainer",
            "Apply targeted search-and-replace patches to an existing interactive explainer's HTML (preferred for fast iterative tweaks and bug fixes; automatically saves a revision snapshot).",
            new JsonObject
            {
                ["explainerId"] = new JsonObject { ["type"] = "string", ["description"] = "Interactive explainer GUID." },
                ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated title." },
                ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated description." },
                ["patches"] = new JsonObject
                {
                    ["type"] = "array",
                    ["items"] = new JsonObject
                    {
                        ["type"] = "object",
                        ["properties"] = new JsonObject
                        {
                            ["find"] = new JsonObject { ["type"] = "string", ["description"] = "Exact substring in the current explainer HTML to replace." },
                            ["replace"] = new JsonObject { ["type"] = "string", ["description"] = "Replacement string." },
                        },
                        ["required"] = new JsonArray("find", "replace"),
                    },
                },
            },
            ["explainerId", "patches"]));

        arr.Add(BuildTool(
            "update_explainer",
            "Replace an existing interactive explainer's full HTML (and/or title/description) for major redesigns. Automatically saves the previous version as a revision snapshot.",
            new JsonObject
            {
                ["explainerId"] = new JsonObject { ["type"] = "string", ["description"] = "Interactive explainer GUID." },
                ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated title." },
                ["description"] = new JsonObject { ["type"] = "string", ["description"] = "Optional updated description." },
                ["html"] = new JsonObject { ["type"] = "string", ["description"] = "Full replacement HTML body fragment." },
            },
            ["explainerId", "html"]));

        arr.Add(BuildTool(
            "web_search",
            "Search the web for current information, references, or documentation.",
            new JsonObject
            {
                ["query"] = new JsonObject { ["type"] = "string" },
                ["maxResults"] = new JsonObject { ["type"] = "integer", ["description"] = "Number of results (1-10, default 5)." },
            },
            ["query"]));

        arr.Add(BuildTool(
            "fetch_url",
            "Fetch and read a public http(s) web page (converting HTML headings and tables to clean Markdown), or extract text/events from a direct PDF/ICS URL.",
            new JsonObject
            {
                ["url"] = new JsonObject { ["type"] = "string" },
                ["maxChars"] = new JsonObject { ["type"] = "integer", ["description"] = "Max characters to return (1000-24000, default 16000)." },
            },
            ["url"]));

        arr.Add(BuildTool(
            "read_email",
            "Search or read messages in the user's connected mailboxes (read-only; sending or drafting is impossible). Omit uid to search/list message summaries; pass uid (and mailboxId when multiple mailboxes are connected) to read a message body.",
            new JsonObject
            {
                ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Optional keyword filter across sender, subject, and body." },
                ["limit"] = new JsonObject { ["type"] = "integer", ["description"] = "Max messages to return (1-10, default 5)." },
                ["mailboxId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional mailbox GUID to restrict the search or read." },
                ["uid"] = new JsonObject { ["type"] = "string", ["description"] = "Optional message uid (from a prior read_email result) to read its body." },
            }));

        arr.Add(BuildTool(
            "query_chat_ics",
            "Query and filter events from an .ics calendar file attached to this chat thread (omit query to see distinct event summaries and counts).",
            new JsonObject
            {
                ["attachmentId"] = new JsonObject { ["type"] = "string" },
                ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Optional keyword filter across summary, description, and location." },
                ["startDate"] = new JsonObject { ["type"] = "string", ["description"] = "Optional yyyy-MM-dd start date filter." },
                ["endDate"] = new JsonObject { ["type"] = "string", ["description"] = "Optional yyyy-MM-dd end date filter." },
                ["limit"] = new JsonObject { ["type"] = "integer", ["description"] = "Max events to return (1-100, default 40)." },
            },
            ["attachmentId"]));

        arr.Add(BuildTool(
            "read_chat_attachment",
            "Read text excerpts or search inside a document file (.pdf, .docx, .pptx, .txt, .md, .csv, .json) attached to this chat thread.",
            new JsonObject
            {
                ["attachmentId"] = new JsonObject { ["type"] = "string" },
                ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Optional keyword to search within the file." },
                ["offset"] = new JsonObject { ["type"] = "integer", ["description"] = "Character offset when reading sequentially." },
                ["maxChars"] = new JsonObject { ["type"] = "integer", ["description"] = "Max characters to return (500-20000, default 12000)." },
            },
            ["attachmentId"]));

        if (!courseScopedOnly)
        {
            var ingredientItemSchema = new JsonObject
            {
                ["type"] = "object",
                ["properties"] = new JsonObject
                {
                    ["ingredientId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional existing ingredient GUID from list_ingredients." },
                    ["name"] = new JsonObject { ["type"] = "string", ["description"] = "Canonical generic ingredient type (e.g. 'tomato', 'tomato paste', 'kidney beans'). Reused case-insensitively or created automatically." },
                    ["category"] = new JsonObject { ["type"] = "string", ["description"] = "Optional grocery category (e.g. 'Produce', 'Pantry', 'Dairy', 'Spices')." },
                    ["quantity"] = new JsonObject { ["type"] = "number", ["description"] = "Optional numeric quantity (e.g. 400, 1.5). Omit for 'to taste'." },
                    ["unit"] = new JsonObject { ["type"] = "string", ["description"] = "Optional unit (e.g. 'g', 'ml', 'tbsp', 'tsp', 'cup', 'pcs', 'clove', 'can')." },
                    ["preparation"] = new JsonObject { ["type"] = "string", ["description"] = "Optional preparation note (e.g. 'diced', 'drained', 'optional')." },
                    ["groupName"] = new JsonObject { ["type"] = "string", ["description"] = "Optional section group (e.g. 'Sauce', 'Dough')." },
                },
            };

            arr.Add(BuildTool(
                "list_ingredients",
                "List or search the household's shared canonical ingredient declarations. Call this before create_recipe/update_recipe to reuse existing canonical ingredient names.",
                new JsonObject
                {
                    ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Optional search filter." },
                    ["category"] = new JsonObject { ["type"] = "string", ["description"] = "Optional category filter." },
                    ["limit"] = new JsonObject { ["type"] = "integer", ["description"] = "Max items (1-500, default 100)." },
                }));

            arr.Add(BuildTool(
                "list_recipes",
                "List the user's recipes and shared household recipes with ingredient counts and metadata.",
                new JsonObject
                {
                    ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Optional search filter matching title, tags, or ingredients." },
                    ["ingredientId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional ingredient GUID filter." },
                    ["sharedOnly"] = new JsonObject { ["type"] = "boolean", ["description"] = "If true, only return household-shared recipes." },
                }));

            arr.Add(BuildTool(
                "get_recipe",
                "Get full details of a recipe including its structured ingredients list, metadata, and synced Markdown note.",
                new JsonObject
                {
                    ["recipeId"] = new JsonObject { ["type"] = "string", ["description"] = "The recipe GUID." },
                    ["noteId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional note GUID if looking up by linked note." },
                }));

            arr.Add(BuildTool(
                "create_recipe",
                "Create a new recipe note with structured tracked ingredients stored in the database and automatically synced into the Markdown note.",
                new JsonObject
                {
                    ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Recipe title." },
                    ["content"] = new JsonObject { ["type"] = "string", ["description"] = "Markdown instructions/notes (the '## Ingredients' section is generated and synced automatically)." },
                    ["ingredients"] = new JsonObject { ["type"] = "array", ["items"] = ingredientItemSchema, ["description"] = "Structured ingredients list." },
                    ["isShared"] = new JsonObject { ["type"] = "boolean", ["description"] = "Share this recipe (read-only) across the household. Defaults to false." },
                    ["servings"] = new JsonObject { ["type"] = "integer", ["description"] = "Optional number of servings." },
                    ["prepMinutes"] = new JsonObject { ["type"] = "integer", ["description"] = "Optional prep time in minutes." },
                    ["cookMinutes"] = new JsonObject { ["type"] = "integer", ["description"] = "Optional cook time in minutes." },
                    ["sourceUrl"] = new JsonObject { ["type"] = "string", ["description"] = "Optional source URL." },
                },
                ["title"]));

            arr.Add(BuildTool(
                "update_recipe",
                "Update an owned recipe's title, instructions Markdown, metadata, sharing flag, and/or structured ingredients list.",
                new JsonObject
                {
                    ["recipeId"] = new JsonObject { ["type"] = "string", ["description"] = "The recipe GUID." },
                    ["title"] = new JsonObject { ["type"] = "string" },
                    ["content"] = new JsonObject { ["type"] = "string", ["description"] = "Updated Markdown content (the DB-synced ingredients block is preserved/updated automatically)." },
                    ["ingredients"] = new JsonObject { ["type"] = "array", ["items"] = ingredientItemSchema.DeepClone(), ["description"] = "Optional replacement list of structured ingredients." },
                    ["isShared"] = new JsonObject { ["type"] = "boolean" },
                    ["servings"] = new JsonObject { ["type"] = "integer" },
                    ["prepMinutes"] = new JsonObject { ["type"] = "integer" },
                    ["cookMinutes"] = new JsonObject { ["type"] = "integer" },
                    ["sourceUrl"] = new JsonObject { ["type"] = "string" },
                },
                ["recipeId"]));
        }

        if (enablePlotRunner)
        {
            var plotProperties = new JsonObject
            {
                ["code"] = new JsonObject { ["type"] = "string", ["description"] = "Python matplotlib script using plt/np/scipy to render a single figure. Do not call plt.savefig() or plt.show()." },
                ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Short descriptive title / alt text for the figure." },
                ["format"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("svg", "png"), ["description"] = "Output format: 'svg' (default) or 'png' (for dense heatmaps/3D)." },
                ["widthInches"] = new JsonObject { ["type"] = "number", ["description"] = "Figure width in inches (default 7)." },
                ["heightInches"] = new JsonObject { ["type"] = "number", ["description"] = "Figure height in inches (default 4.5)." },
            };
            if (!courseScopedOnly)
            {
                plotProperties["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional university course GUID to associate the plot with." };
                plotProperties["learningCurriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional structured learning curriculum GUID." };
                plotProperties["learningTopicId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional structured learning topic GUID." };
            }

            arr.Add(BuildTool(
                "render_plot",
                "Execute a sandboxed Matplotlib Python script to render a quantitative plot as SVG or PNG, returning a persisted Markdown image URL. If execution fails, fix the traceback and retry.",
                plotProperties,
                ["code"]));
        }

        if (allowEmailSuggestions)
        {
            arr.Add(BuildTool(
                "propose_change",
                "Create a pending proposal to update or create a calendar event, university course, or university activity item. Nothing is applied until the user approves it in Agent Proposals.",
                new JsonObject
                {
                    ["targetType"] = new JsonObject
                    {
                        ["type"] = "string",
                        ["enum"] = new JsonArray("calendar_event", "course", "activity_item"),
                        ["description"] = "Type of item this proposal targets.",
                    },
                    ["targetId"] = new JsonObject
                    {
                        ["type"] = "string",
                        ["description"] = "GUID of the existing item to update; omit to propose creating a new item.",
                    },
                    ["changes"] = new JsonObject
                    {
                        ["type"] = "array",
                        ["description"] = "Field changes. For calendar_event use fields like Title, Description, Location, StartAt, EndAt, IsAllDay, Timezone, Status. For course use Name, Code, Semester, Description, Instructor, Credits, Color, Status. For activity_item use Title, Theme, Notes, Location/Room, StartAt, EndAt, IsAllDay, AttendanceStatus, GradePercent, and for creation ActivityId.",
                        ["items"] = new JsonObject
                        {
                            ["type"] = "object",
                            ["properties"] = new JsonObject
                            {
                                ["field"] = new JsonObject { ["type"] = "string", ["description"] = "Target field name." },
                                ["oldValue"] = new JsonObject { ["type"] = "string", ["description"] = "Current value when proposing an update (optional; server fills it if omitted)." },
                                ["newValue"] = new JsonObject { ["type"] = "string", ["description"] = "Proposed new value." },
                            },
                            ["required"] = new JsonArray("field", "newValue"),
                        },
                    },
                    ["source"] = new JsonObject
                    {
                        ["type"] = "object",
                        ["description"] = "Optional source-email metadata for proposals derived from mail.",
                        ["properties"] = new JsonObject
                        {
                            ["sender"] = new JsonObject { ["type"] = "string" },
                            ["subject"] = new JsonObject { ["type"] = "string" },
                            ["snippet"] = new JsonObject { ["type"] = "string" },
                            ["mailboxId"] = new JsonObject { ["type"] = "string" },
                        },
                    },
                },
                ["targetType", "changes"]));
        }


        if (!allowWriteTools || !enableWebSearch || !enableEmailRead || !allowEmailSuggestions)
        {
            var filtered = new JsonArray();
            foreach (var node in arr)
            {
                var name = node?["function"]?["name"]?.GetValue<string>();
                if (name is null) continue;
                if (!allowWriteTools && WriteToolNames.Contains(name)) continue;
                if (!enableWebSearch && string.Equals(name, "web_search", StringComparison.Ordinal)) continue;
                if (!enableEmailRead && string.Equals(name, "read_email", StringComparison.Ordinal)) continue;
                if (!allowEmailSuggestions && string.Equals(name, "propose_change", StringComparison.Ordinal)) continue;
                filtered.Add(node!.DeepClone());
            }

            return filtered;
        }

        return arr;
    }

    private static JsonObject BuildTool(string name, string description, JsonObject properties, string[]? required = null)
    {
        var parameters = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = properties,
        };
        if (required is { Length: > 0 })
        {
            var reqArr = new JsonArray();
            foreach (var r in required) reqArr.Add(r);
            parameters["required"] = reqArr;
        }

        return new JsonObject
        {
            ["type"] = "function",
            ["function"] = new JsonObject
            {
                ["name"] = name,
                ["description"] = description,
                ["parameters"] = parameters,
            },
        };
    }

    private static string ResolveCompletionsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        if (trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
        {
            return trimmed;
        }

        return trimmed + "/chat/completions";
    }

    private static string DescribeToolStatus(string toolName, string? courseName) => toolName switch
    {
        "get_day" => "Checking today's checklist & note…",
        "list_events" => "Checking calendar events…",
        "list_courses" => "Checking university courses…",
        "get_course" => courseName is not null ? $"Reading {courseName} details…" : "Reading course details…",
        "list_notes_tree" => "Browsing notes…",
        "read_note" => "Reading note…",
        "list_artifacts" => "Listing attached files…",
        "read_artifact_text" => "Reading file contents…",
        "search_knowledge" => courseName is not null ? $"Searching {courseName}…" : "Searching knowledge base…",
        "create_note" => "Creating Markdown note…",
        "update_note" => "Updating Markdown note…",
        "extract_pdf_images" => "Extracting diagrams from PDF…",
        "create_checklist_item" => "Adding checklist task…",
        "toggle_checklist_item" => "Updating checklist task…",
        "create_event" => "Creating calendar event…",
        "create_course" => "Creating university course…",
        "create_activity" => "Adding course activity…",
        "create_activity_item" => "Adding lecture/item…",
        "create_activity_items" => "Batch-creating course items…",
        "create_quiz" => "Saving playable quiz…",
        "create_flashcards" => "Saving flashcard deck…",
        "list_curriculums" => "Checking learning curriculums…",
        "get_curriculum" => "Reading curriculum roadmap…",
        "get_review_recommendations" => "Checking review recommendations…",
        "create_curriculum" => "Creating learning curriculum…",
        "update_curriculum_structure" => "Updating learning curriculum…",
        "create_explainer" => "Building interactive explainer…",
        "read_explainer" => "Reading interactive explainer…",
        "patch_explainer" => "Patching interactive explainer…",
        "update_explainer" => "Updating interactive explainer…",
        "list_ingredients" => "Checking shared ingredients…",
        "list_recipes" => "Browsing recipes…",
        "get_recipe" => "Reading recipe…",
        "create_recipe" => "Saving recipe with ingredients…",
        "update_recipe" => "Updating recipe…",
        "web_search" => "Searching the web…",
        "fetch_url" => "Reading web page…",
        "read_email" => "Reading email…",
        "query_chat_ics" => "Inspecting attached calendar…",
        "read_chat_attachment" => "Reading attached file…",
        "render_plot" => "Rendering plot…",
        "query_knowledge_graph" => "Checking your knowledge map…",
        _ => "Looking up information…",
    };

    private static string SerializeResult<T>(KnowledgeResult<T> result) =>
        result.IsSuccess
            ? JsonSerializer.Serialize(result.Value, JsonOptions)
            : JsonSerializer.Serialize(new { error = result.Error ?? "Request failed." }, JsonOptions);

    private static string? GetOptionalString(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String ? el.GetString() : null;

    private static Guid? GetOptionalGuid(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String && Guid.TryParse(el.GetString(), out var g)
            ? g
            : null;

    private static int GetOptionalInt(JsonElement root, string name, int fallback) =>
        root.TryGetProperty(name, out var el) && el.TryGetInt32(out var v) ? v : fallback;

    private static double GetOptionalDouble(JsonElement root, string name, double fallback) =>
        root.TryGetProperty(name, out var el) && el.TryGetDouble(out var v) ? v : fallback;

    private static bool GetOptionalBool(JsonElement root, string name, bool fallback) =>
        root.TryGetProperty(name, out var el) && (el.ValueKind == JsonValueKind.True || el.ValueKind == JsonValueKind.False)
            ? el.GetBoolean()
            : fallback;

    private static int? GetNullableInt(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.TryGetInt32(out var v) ? v : null;

    private static bool TryGetOptionalGuid(JsonElement root, string name, out Guid? value, out string? error)
    {
        value = null;
        error = null;
        if (!root.TryGetProperty(name, out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (el.ValueKind != JsonValueKind.String)
        {
            error = $"'{name}' must be a GUID string.";
            return false;
        }

        var raw = el.GetString();
        if (string.IsNullOrWhiteSpace(raw))
        {
            return true;
        }

        if (!Guid.TryParse(raw.Trim(), out var parsed))
        {
            error = $"'{name}' must be a valid GUID.";
            return false;
        }

        value = parsed;
        return true;
    }

    private static bool TryParseStringArray(JsonElement root, string name, out List<string>? values, out string? error)
    {
        values = null;
        error = null;
        if (!root.TryGetProperty(name, out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (el.ValueKind != JsonValueKind.Array)
        {
            error = $"'{name}' must be an array of strings.";
            return false;
        }

        values = [];
        foreach (var item in el.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.String)
            {
                error = $"'{name}' must contain only strings.";
                return false;
            }

            var val = item.GetString();
            if (!string.IsNullOrWhiteSpace(val))
            {
                values.Add(val.Trim());
            }
        }

        return true;
    }

    private static bool TryParseGuidArray(JsonElement root, string name, out List<Guid>? values, out string? error)
    {
        values = null;
        error = null;
        if (!root.TryGetProperty(name, out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (el.ValueKind != JsonValueKind.Array)
        {
            error = $"'{name}' must be an array of GUID strings.";
            return false;
        }

        values = [];
        foreach (var item in el.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.String || !Guid.TryParse(item.GetString(), out var parsed))
            {
                error = $"'{name}' must contain only valid GUID strings.";
                return false;
            }

            values.Add(parsed);
        }

        return true;
    }

    private static bool TryParseExternalLinks(JsonElement root, out List<TopicExternalLinkDto>? links, out string? error)
    {
        links = null;
        error = null;
        if (!root.TryGetProperty("externalLinks", out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (el.ValueKind != JsonValueKind.Array)
        {
            error = "'externalLinks' must be an array.";
            return false;
        }

        links = [];
        foreach (var item in el.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                error = "'externalLinks' entries must be objects.";
                return false;
            }

            links.Add(new TopicExternalLinkDto(
                GetOptionalString(item, "title") ?? string.Empty,
                GetOptionalString(item, "url") ?? string.Empty));
        }

        return true;
    }

    private static bool TryParseCurriculumModules(
        JsonElement modulesEl,
        out List<CreateCurriculumModuleInput>? modules,
        out string? error)
    {
        modules = null;
        error = null;
        if (modulesEl.ValueKind != JsonValueKind.Array)
        {
            error = "'modules' must be an array.";
            return false;
        }

        modules = [];
        foreach (var modEl in modulesEl.EnumerateArray())
        {
            if (modEl.ValueKind != JsonValueKind.Object)
            {
                error = "Each module entry must be an object.";
                return false;
            }

            List<CreateCurriculumTopicInput>? topics = null;
            if (modEl.TryGetProperty("topics", out var topicsEl) && topicsEl.ValueKind != JsonValueKind.Null)
            {
                if (topicsEl.ValueKind != JsonValueKind.Array)
                {
                    error = "Module 'topics' must be an array.";
                    return false;
                }

                topics = [];
                foreach (var topEl in topicsEl.EnumerateArray())
                {
                    if (topEl.ValueKind != JsonValueKind.Object)
                    {
                        error = "Each topic entry must be an object.";
                        return false;
                    }

                    if (!TryParseGuidArray(topEl, "prerequisiteTopicIds", out var prereqIds, out error)
                        || !TryParseStringArray(topEl, "prerequisiteTempKeys", out var prereqTempKeys, out error)
                        || !TryParseExternalLinks(topEl, out var links, out error))
                    {
                        return false;
                    }

                    topics.Add(new CreateCurriculumTopicInput(
                        GetOptionalString(topEl, "title") ?? string.Empty,
                        GetOptionalString(topEl, "description"),
                        GetNullableInt(topEl, "sortOrder"),
                        GetOptionalString(topEl, "status"),
                        prereqIds,
                        links,
                        GetNullableInt(topEl, "targetMasteryPercent"),
                        GetOptionalString(topEl, "tempKey"),
                        prereqTempKeys));
                }
            }

            modules.Add(new CreateCurriculumModuleInput(
                GetOptionalString(modEl, "title") ?? string.Empty,
                GetOptionalString(modEl, "description"),
                GetNullableInt(modEl, "sortOrder"),
                topics));
        }

        return true;
    }

    private static bool TryParseAddTopics(
        JsonElement topicsEl,
        out List<AddCurriculumTopicInput>? topics,
        out string? error)
    {
        topics = null;
        error = null;
        if (topicsEl.ValueKind != JsonValueKind.Array)
        {
            error = "'addTopics' must be an array.";
            return false;
        }

        topics = [];
        foreach (var topEl in topicsEl.EnumerateArray())
        {
            if (topEl.ValueKind != JsonValueKind.Object)
            {
                error = "Each addTopics entry must be an object.";
                return false;
            }

            if (!TryGetOptionalGuid(topEl, "moduleId", out var moduleId, out error))
            {
                return false;
            }

            if (!moduleId.HasValue)
            {
                error = "Each addTopics entry requires a valid 'moduleId'.";
                return false;
            }

            if (!TryParseGuidArray(topEl, "prerequisiteTopicIds", out var prereqIds, out error)
                || !TryParseStringArray(topEl, "prerequisiteTempKeys", out var prereqTempKeys, out error)
                || !TryParseExternalLinks(topEl, out var links, out error))
            {
                return false;
            }

            topics.Add(new AddCurriculumTopicInput(
                moduleId.Value,
                GetOptionalString(topEl, "title") ?? string.Empty,
                GetOptionalString(topEl, "description"),
                GetNullableInt(topEl, "sortOrder"),
                GetOptionalString(topEl, "status"),
                prereqIds,
                links,
                GetNullableInt(topEl, "targetMasteryPercent"),
                GetOptionalString(topEl, "tempKey"),
                prereqTempKeys));
        }

        return true;
    }

    private static bool TryParseUpdateTopics(
        JsonElement topicsEl,
        out List<UpdateCurriculumTopicInput>? topics,
        out string? error)
    {
        topics = null;
        error = null;
        if (topicsEl.ValueKind != JsonValueKind.Array)
        {
            error = "'updateTopics' must be an array.";
            return false;
        }

        topics = [];
        foreach (var topEl in topicsEl.EnumerateArray())
        {
            if (topEl.ValueKind != JsonValueKind.Object)
            {
                error = "Each updateTopics entry must be an object.";
                return false;
            }

            if (!TryGetOptionalGuid(topEl, "topicId", out var topicId, out error))
            {
                return false;
            }

            if (!topicId.HasValue)
            {
                error = "Each updateTopics entry requires a valid 'topicId'.";
                return false;
            }

            if (!TryGetOptionalGuid(topEl, "moduleId", out var moduleId, out error)
                || !TryParseGuidArray(topEl, "prerequisiteTopicIds", out var prereqIds, out error)
                || !TryParseStringArray(topEl, "prerequisiteTempKeys", out var prereqTempKeys, out error)
                || !TryParseExternalLinks(topEl, out var links, out error))
            {
                return false;
            }

            topics.Add(new UpdateCurriculumTopicInput(
                topicId.Value,
                GetOptionalString(topEl, "title"),
                GetOptionalString(topEl, "description"),
                GetNullableInt(topEl, "sortOrder"),
                GetOptionalString(topEl, "status"),
                prereqIds,
                links,
                GetNullableInt(topEl, "targetMasteryPercent"),
                moduleId,
                prereqTempKeys));
        }

        return true;
    }

    private static JsonObject BuildExternalLinksArraySchema() => new()
    {
        ["type"] = "array",
        ["items"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["title"] = new JsonObject { ["type"] = "string" },
                ["url"] = new JsonObject { ["type"] = "string" },
            },
            ["required"] = new JsonArray("title", "url"),
        },
    };

    private static JsonObject BuildCurriculumModulesArraySchema() => new()
    {
        ["type"] = "array",
        ["items"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["title"] = new JsonObject { ["type"] = "string" },
                ["description"] = new JsonObject { ["type"] = "string" },
                ["sortOrder"] = new JsonObject { ["type"] = "integer" },
                ["topics"] = new JsonObject
                {
                    ["type"] = "array",
                    ["items"] = new JsonObject
                    {
                        ["type"] = "object",
                        ["properties"] = new JsonObject
                        {
                            ["title"] = new JsonObject { ["type"] = "string" },
                            ["description"] = new JsonObject { ["type"] = "string" },
                            ["sortOrder"] = new JsonObject { ["type"] = "integer" },
                            ["status"] = new JsonObject { ["type"] = "string" },
                            ["targetMasteryPercent"] = new JsonObject { ["type"] = "integer" },
                            ["tempKey"] = new JsonObject { ["type"] = "string" },
                            ["prerequisiteTopicIds"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                            ["prerequisiteTempKeys"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                            ["externalLinks"] = BuildExternalLinksArraySchema(),
                        },
                        ["required"] = new JsonArray("title"),
                    },
                },
            },
            ["required"] = new JsonArray("title"),
        },
    };

    private static DateTimeOffset? GetOptionalDateTimeOffset(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el)
        && el.ValueKind == JsonValueKind.String
        && DateTimeOffset.TryParse(
            el.GetString(),
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind | DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
            out var dt)
            ? dt
            : null;

    private static string? ExtractReasoningString(JsonElement obj)
    {
        if (obj.TryGetProperty("reasoning_content", out var rcEl) && rcEl.ValueKind == JsonValueKind.String)
        {
            return rcEl.GetString();
        }

        if (obj.TryGetProperty("reasoning", out var rEl) && rEl.ValueKind == JsonValueKind.String)
        {
            return rEl.GetString();
        }

        return null;
    }

    private sealed class ThinkTagSplitter
    {
        private const string OpenTag = "<think>";
        private const string CloseTag = "</think>";
        private readonly StringBuilder pending = new();
        private bool inThink;

        public List<(bool IsReasoning, string Text)> Feed(string chunk)
        {
            pending.Append(chunk);
            return Drain(final: false);
        }

        public List<(bool IsReasoning, string Text)> Flush() => Drain(final: true);

        private List<(bool IsReasoning, string Text)> Drain(bool final)
        {
            var output = new List<(bool, string)>();
            while (pending.Length > 0)
            {
                var buf = pending.ToString();
                var targetTag = inThink ? CloseTag : OpenTag;
                var idx = buf.IndexOf(targetTag, StringComparison.OrdinalIgnoreCase);
                if (idx >= 0)
                {
                    if (idx > 0)
                    {
                        output.Add((inThink, buf[..idx]));
                    }

                    pending.Remove(0, idx + targetTag.Length);
                    inThink = !inThink;
                    continue;
                }

                if (final)
                {
                    output.Add((inThink, buf));
                    pending.Clear();
                    break;
                }

                // Only hold back a potential partial tag if '<' appears near the end of the buffer
                var lastLt = buf.LastIndexOf('<');
                if (lastLt >= 0 && buf.Length - lastLt < targetTag.Length)
                {
                    if (lastLt > 0)
                    {
                        output.Add((inThink, buf[..lastLt]));
                        pending.Remove(0, lastLt);
                    }
                }
                else
                {
                    output.Add((inThink, buf));
                    pending.Clear();
                }

                break;
            }

            return output;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "OpenAI-compatible inference HTTP request failed.")]
    private static partial void LogInferenceRequestFailed(ILogger logger, Exception exception);
}
