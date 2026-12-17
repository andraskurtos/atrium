using System.Globalization;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class LearnEndpoints
{
    private const int MaxMessageChars = 16_000;
    private const int MaxHistoryMessages = 40;
    private const int MaxPageQaSummaryChars = 800;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private static readonly HashSet<string> AllowedClientEventKinds = new(StringComparer.OrdinalIgnoreCase)
    {
        LearnConstants.EventQuizResult,
        LearnConstants.EventStageTransition,
        LearnConstants.EventSideQuestion,
        LearnConstants.EventCheckIn,
        LearnConstants.EventPageGeneration,
    };

    public static void MapLearnEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/learn/sessions");

        group.MapPost("/", async (
            CreateLearnSessionRequest request,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await sessions.CreateSessionAsync(userId.Value, request, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Created($"/api/learn/sessions/{result.Value.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/", async (
            string? stage,
            Guid? courseId,
            Guid? activityItemId,
            Guid? curriculumId,
            Guid? topicId,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var result = await sessions.ListSessionsAsync(
                principal,
                enforceAgentPrivacy: false,
                stage,
                courseId,
                activityItemId,
                curriculumId,
                topicId,
                ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapGet("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var result = await sessions.GetSessionAsync(principal, enforceAgentPrivacy: false, id, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPatch("/{id:guid}/page", async (
            Guid id,
            UpdateLearnActivePageRequest request,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await sessions.SetActivePageAsync(userId.Value, id, request.PageIndex, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapDelete("/{id:guid}", async (
            Guid id,
            bool? removeGraphLinks,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await sessions.DeleteSessionAsync(userId.Value, id, removeGraphLinks ?? false, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/{id:guid}/stream", async (
            Guid id,
            StreamLearnTurnRequest request,
            HttpContext httpContext,
            ClaimsPrincipal principal,
            AppDbContext db,
            AiConfigService aiConfigService,
            ChatAttachmentService attachmentService,
            LearnSessionService sessions,
            OpenAiChatService chatService,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var message = (request.Message ?? string.Empty).Trim();
            if (message.Length is 0 or > MaxMessageChars)
            {
                return Results.BadRequest(new { error = $"Message must be 1–{MaxMessageChars} characters." });
            }

            string? normalizedEventKind = null;
            if (!string.IsNullOrWhiteSpace(request.EventKind))
            {
                var rawKind = request.EventKind.Trim().ToLowerInvariant();
                if (!AllowedClientEventKinds.Contains(rawKind))
                {
                    return Results.BadRequest(new { error = "Unsupported Learn eventKind." });
                }

                normalizedEventKind = rawKind;
            }

            var session = await db.LearnSessions
                .Include(s => s.Pages)
                .Include(s => s.ChatThread)
                .FirstOrDefaultAsync(s => s.Id == id && s.UserId == userId.Value, ct);
            if (session is null)
            {
                return Results.NotFound(new { error = "Learn session not found." });
            }

            if (request.PageIndex.HasValue
                && (request.PageIndex.Value < 0 || request.PageIndex.Value >= session.Pages.Count))
            {
                return Results.BadRequest(new { error = "pageIndex is out of range for this Learn session." });
            }

            if (request.AdvanceToPageIndex.HasValue
                && (request.AdvanceToPageIndex.Value < 0 || request.AdvanceToPageIndex.Value >= session.Pages.Count))
            {
                return Results.BadRequest(new { error = "advanceToPageIndex is out of range for this Learn session." });
            }

            var attCheck = await attachmentService.ValidateAttachmentIdsAsync(
                userId.Value,
                session.ChatThreadId,
                request.AttachmentIds,
                ct);
            if (!attCheck.Success)
            {
                return Results.BadRequest(new { error = attCheck.Error ?? "Invalid attachment IDs." });
            }

            var resolvedModel = await aiConfigService.ResolveModelForChatAsync(
                userId.Value,
                request.ModelId ?? session.ChatThread.LastModelId,
                attCheck.HasImages,
                ct);
            if (!resolvedModel.Success || resolvedModel.Model is null)
            {
                return Results.BadRequest(new
                {
                    error = resolvedModel.ErrorMessage ?? "AI Assistant is not configured yet.",
                });
            }

            var isPageGenerationTurn = string.Equals(
                normalizedEventKind,
                LearnConstants.EventPageGeneration,
                StringComparison.Ordinal);
            string? pageQaSummary = null;
            if (request.AdvanceToPageIndex.HasValue && !isPageGenerationTurn)
            {
                var sourcePageIndex = request.PageIndex ?? session.CurrentPageIndex;
                pageQaSummary = await BuildPageQaSummaryAsync(db, userId.Value, session.ChatThreadId, sourcePageIndex, ct);
                session.CurrentPageIndex = request.AdvanceToPageIndex.Value;
            }

            int? userLearnPageIndex = request.AdvanceToPageIndex.HasValue && !isPageGenerationTurn
                ? request.AdvanceToPageIndex.Value
                : request.PageIndex.HasValue
                    ? request.PageIndex.Value
                    : session.Stage == LearnConstants.StageTeaching && session.Pages.Count > 0
                        ? session.CurrentPageIndex
                        : null;

            return await StreamLearnTurnCoreAsync(
                httpContext,
                principal,
                userId.Value,
                session,
                resolvedModel,
                message,
                userLearnPageIndex,
                normalizedEventKind,
                request.AttachmentIds,
                request.EnableWebSearch,
                pageQaSummary,
                request.PageIndex,
                db,
                attachmentService,
                sessions,
                chatService,
                ct);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/{id:guid}/quiz-result", async (
            Guid id,
            LearnQuizResultStreamRequest request,
            HttpContext httpContext,
            ClaimsPrincipal principal,
            AppDbContext db,
            AiConfigService aiConfigService,
            ChatAttachmentService attachmentService,
            LearnSessionService sessions,
            OpenAiChatService chatService,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var session = await db.LearnSessions
                .Include(s => s.Pages)
                .Include(s => s.ChatThread)
                .FirstOrDefaultAsync(s => s.Id == id && s.UserId == userId.Value, ct);
            if (session is null)
            {
                return Results.NotFound(new { error = "Learn session not found." });
            }

            var quiz = await db.UniversityQuizzes
                .AsNoTracking()
                .FirstOrDefaultAsync(q => q.Id == request.QuizId && q.UserId == userId.Value, ct);
            if (quiz is null)
            {
                return Results.NotFound(new { error = "Quiz not found." });
            }

            var isLinkedQuiz = quiz.LearnSessionId == session.Id
                || session.DiagnosticQuizId == quiz.Id
                || session.VerificationQuizId == quiz.Id;
            if (!isLinkedQuiz)
            {
                return Results.BadRequest(new { error = "Quiz is not linked to this Learn session." });
            }

            var attempt = await db.QuizAttempts
                .AsNoTracking()
                .Include(a => a.QuestionAttempts)
                .FirstOrDefaultAsync(
                    a => a.Id == request.AttemptId && a.QuizId == quiz.Id && a.UserId == userId.Value,
                    ct);
            if (attempt is null)
            {
                return Results.NotFound(new { error = "Quiz attempt not found." });
            }

            var resolvedModel = await aiConfigService.ResolveModelForChatAsync(
                userId.Value,
                request.ModelId ?? session.ChatThread.LastModelId,
                turnHasImages: false,
                ct);
            if (!resolvedModel.Success || resolvedModel.Model is null)
            {
                return Results.BadRequest(new
                {
                    error = resolvedModel.ErrorMessage ?? "AI Assistant is not configured yet.",
                });
            }

            var resultPrompt = FormatQuizResultMessage(quiz, attempt);

            return await StreamLearnTurnCoreAsync(
                httpContext,
                principal,
                userId.Value,
                session,
                resolvedModel,
                resultPrompt,
                userLearnPageIndex: null,
                eventKind: LearnConstants.EventQuizResult,
                attachmentIds: null,
                enableWebSearch: request.EnableWebSearch,
                pageQaSummary: null,
                explicitPageIndex: null,
                db,
                attachmentService,
                sessions,
                chatService,
                ct);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);
    }

    private static async Task<IResult> StreamLearnTurnCoreAsync(
        HttpContext httpContext,
        ClaimsPrincipal principal,
        Guid userId,
        LearnSession session,
        ResolvedChatModelResult resolvedModel,
        string userPrompt,
        int? userLearnPageIndex,
        string? eventKind,
        IReadOnlyList<Guid>? attachmentIds,
        bool enableWebSearch,
        string? pageQaSummary,
        int? explicitPageIndex,
        AppDbContext db,
        ChatAttachmentService attachmentService,
        LearnSessionService sessions,
        OpenAiChatService chatService,
        CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        if (resolvedModel.UserSelectedModelId.HasValue)
        {
            session.ChatThread.LastModelId = resolvedModel.UserSelectedModelId;
        }

        session.ChatThread.UpdatedAt = now;
        session.UpdatedAt = now;

        var userMsg = new ChatMessageEntity
        {
            Id = Guid.NewGuid(),
            ThreadId = session.ChatThreadId,
            UserId = userId,
            Role = "user",
            Content = userPrompt,
            LearnPageIndex = userLearnPageIndex,
            LearnEventKind = eventKind,
            CreatedAt = now,
        };
        db.ChatMessages.Add(userMsg);
        await db.SaveChangesAsync(ct);

        if (attachmentIds is { Count: > 0 })
        {
            await attachmentService.BindToMessageAsync(
                userId,
                session.ChatThreadId,
                userMsg.Id,
                attachmentIds,
                ct);
        }

        var historyEntities = (await db.ChatMessages
            .AsNoTracking()
            .Where(m => m.ThreadId == session.ChatThreadId && m.UserId == userId)
            .ToListAsync(ct))
            .OrderBy(m => m.CreatedAt)
            .ToList();

        if (historyEntities.Count > MaxHistoryMessages)
        {
            historyEntities = historyEntities.Skip(historyEntities.Count - MaxHistoryMessages).ToList();
        }

        var historyInputs = historyEntities
            .Select(m => new ChatMessageInput(m.Role, m.Content))
            .ToList();

        var userTimezone = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => u.Timezone)
            .FirstOrDefaultAsync(ct) ?? "UTC";

        httpContext.Response.StatusCode = StatusCodes.Status200OK;
        httpContext.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
        httpContext.Response.Headers.CacheControl = "no-cache";
        httpContext.Response.Headers["X-Accel-Buffering"] = "no";

        async Task WriteEventAsync(object evt)
        {
            var line = "data: " + JsonSerializer.Serialize(evt, JsonOptions) + "\n\n";
            await httpContext.Response.WriteAsync(line, ct);
            await httpContext.Response.Body.FlushAsync(ct);
        }

        var initialDetail = await sessions.BuildDetailDtoAsync(userId, session, ct);
        await WriteEventAsync(new { type = "learn_state", session = initialDetail });

        if (resolvedModel.SwitchedToVision)
        {
            await WriteEventAsync(new
            {
                type = "status",
                message = $"Switched to {resolvedModel.Model!.DisplayName} for image input…",
            });
        }

        var summary = await chatService.StreamLearnChatAsync(
            principal,
            userId,
            session,
            resolvedModel.Model!.BaseUrl,
            resolvedModel.Model.ModelId,
            resolvedModel.Model.ApiKey,
            historyInputs,
            WriteEventAsync,
            ct,
            supportsVision: resolvedModel.Model.SupportsVision,
            userTimezone: userTimezone,
            enableWebSearch: enableWebSearch,
            pageQaSummary: pageQaSummary,
            eventKind: eventKind);

        var trimmedReply = summary.AssistantText.Trim();
        var trimmedReasoning = string.IsNullOrWhiteSpace(summary.ReasoningText) ? null : summary.ReasoningText.Trim();
        if (trimmedReply.Length > 0 || trimmedReasoning is not null)
        {
            var replyTime = DateTimeOffset.UtcNow;
            var hasPublishedPage = session.Pages.Any(p => !string.IsNullOrWhiteSpace(p.MarkdownContent));
            int? assistantPageIndex = session.Stage == LearnConstants.StageTeaching && hasPublishedPage
                ? session.CurrentPageIndex
                : explicitPageIndex;

            db.ChatMessages.Add(new ChatMessageEntity
            {
                Id = Guid.NewGuid(),
                ThreadId = session.ChatThreadId,
                UserId = userId,
                Role = "assistant",
                Content = trimmedReply,
                Reasoning = trimmedReasoning,
                CitationsJson = summary.Citations.Count > 0
                    ? JsonSerializer.Serialize(summary.Citations, JsonOptions)
                    : null,
                LearnPageIndex = assistantPageIndex,
                LearnEventKind = eventKind,
                CreatedAt = replyTime,
            });
            session.ChatThread.UpdatedAt = replyTime;
            session.UpdatedAt = replyTime;
            await db.SaveChangesAsync(CancellationToken.None);
        }

        return Results.Empty;
    }

    private static async Task<string?> BuildPageQaSummaryAsync(
        AppDbContext db,
        Guid userId,
        Guid threadId,
        int pageIndex,
        CancellationToken ct)
    {
        var pageMessages = (await db.ChatMessages
            .AsNoTracking()
            .Where(m => m.ThreadId == threadId && m.UserId == userId && m.LearnPageIndex == pageIndex)
            .ToListAsync(ct))
            .OrderBy(m => m.CreatedAt)
            .ToList();

        if (pageMessages.Count == 0) return null;

        var userOrQa = pageMessages
            .Where(m => m.Role == "user" && m.LearnEventKind != LearnConstants.EventPageGeneration)
            .TakeLast(6)
            .ToList();
        if (userOrQa.Count == 0) return null;

        var sb = new StringBuilder();
        foreach (var msg in userOrQa)
        {
            var snippet = msg.Content.ReplaceLineEndings(" ").Trim();
            if (snippet.Length > 180)
            {
                snippet = snippet[..179].TrimEnd() + "…";
            }

            var line = $"- Learner asked: {snippet}";
            if (sb.Length + line.Length + 1 > MaxPageQaSummaryChars)
            {
                break;
            }

            sb.AppendLine(line);
        }

        return sb.Length == 0 ? null : sb.ToString().TrimEnd();
    }

    private static string FormatQuizResultMessage(UniversityQuiz quiz, QuizAttempt attempt)
    {
        List<QuizQuestionDto> questions = [];
        if (!string.IsNullOrWhiteSpace(quiz.QuestionsJson))
        {
            try
            {
                questions = JsonSerializer.Deserialize<List<QuizQuestionDto>>(quiz.QuestionsJson, JsonOptions) ?? [];
            }
            catch (JsonException)
            {
                questions = [];
            }
        }

        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture,
            $"Quiz result submitted for \"{quiz.Title}\" (purpose: {quiz.Purpose}): {attempt.Score}/{attempt.TotalQuestions} ({attempt.Percent}%).");

        var missed = attempt.QuestionAttempts
            .Where(qa => !qa.IsCorrect)
            .OrderBy(qa => qa.QuestionIndex)
            .Take(12)
            .ToList();

        if (missed.Count == 0)
        {
            sb.AppendLine("All questions answered correctly.");
        }
        else
        {
            sb.AppendLine("Missed questions:");
            foreach (var qa in missed)
            {
                var qDto = qa.QuestionIndex >= 0 && qa.QuestionIndex < questions.Count
                    ? questions[qa.QuestionIndex]
                    : null;
                var prompt = qDto?.Prompt ?? $"Question #{qa.QuestionIndex + 1}";
                var selected = qDto is not null && qa.SelectedOptionIndex >= 0 && qa.SelectedOptionIndex < qDto.Options.Count
                    ? qDto.Options[qa.SelectedOptionIndex]
                    : $"Option {qa.SelectedOptionIndex}";
                var correct = qDto is not null && qa.CorrectOptionIndex >= 0 && qa.CorrectOptionIndex < qDto.Options.Count
                    ? qDto.Options[qa.CorrectOptionIndex]
                    : $"Option {qa.CorrectOptionIndex}";
                var concepts = qDto?.Concepts is { Count: > 0 } ? $" [Concepts: {string.Join(", ", qDto.Concepts)}]" : string.Empty;
                sb.AppendLine(CultureInfo.InvariantCulture,
                    $"- Q{qa.QuestionIndex + 1}: {prompt} | Selected: \"{selected}\" | Correct: \"{correct}\"{concepts}");
            }
        }

        return sb.ToString().TrimEnd();
    }

    private static IResult ToHttpResult<T>(KnowledgeResult<T> result) => result.StatusCode switch
    {
        StatusCodes.Status200OK => Results.Ok(result.Value),
        StatusCodes.Status201Created => Results.Ok(result.Value),
        StatusCodes.Status400BadRequest => Results.BadRequest(new { error = result.Error }),
        StatusCodes.Status401Unauthorized => Results.Unauthorized(),
        StatusCodes.Status403Forbidden => Results.Forbid(),
        StatusCodes.Status404NotFound => Results.NotFound(new { error = result.Error }),
        StatusCodes.Status409Conflict => Results.Conflict(new { error = result.Error }),
        _ => Results.Json(new { error = result.Error ?? "Unexpected error." }, statusCode: result.StatusCode),
    };
}
