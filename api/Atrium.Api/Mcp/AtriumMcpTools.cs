using System.ComponentModel;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.Recipes;
using Atrium.Api.University;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Atrium.Api.Mcp;

[McpServerToolType]
public sealed class AtriumMcpTools(
    KnowledgeReadService knowledge,
    KnowledgeWriteService writeService,
    RecipeService recipeService,
    LearningService learningService,
    MasteryService masteryService,
    KnowledgeGraphService graphService,
    IHttpContextAccessor httpContextAccessor)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = false,
    };

    [McpServerTool(Name = "get_day", ReadOnly = true, Idempotent = true)]
    [Description("Get a user's daily checklist items and (if permitted by notes:read scope and privacy) daily Markdown note for a yyyy-MM-dd date. Defaults to today in the user's timezone.")]
    public async Task<CallToolResult> GetDayAsync(
        [Description("Optional date in yyyy-MM-dd format. Defaults to today.")] string? date = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.GetDayAsync(principal, enforceAgentPrivacy: true, date, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "list_events", ReadOnly = true, Idempotent = true)]
    [Description("List expanded calendar events (including recurring occurrences) in a date range. Defaults to today through +7 days; maximum span is 90 days.")]
    public async Task<CallToolResult> ListEventsAsync(
        [Description("Optional ISO-8601 start timestamp (UTC or with offset). Defaults to start of today UTC.")] string? from = null,
        [Description("Optional ISO-8601 end timestamp (UTC or with offset). Defaults to from + 7 days; capped at 90 days.")] string? to = null,
        [Description("Optional calendar GUID filter.")] Guid? calendarId = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        if (!TryParseOptionalDateTimeOffset(from, out var parsedFrom))
        {
            return ErrorResult("Invalid 'from' ISO-8601 timestamp.");
        }

        if (!TryParseOptionalDateTimeOffset(to, out var parsedTo))
        {
            return ErrorResult("Invalid 'to' ISO-8601 timestamp.");
        }

        var result = await knowledge.ListEventsAsync(principal, enforceAgentPrivacy: true, parsedFrom, parsedTo, calendarId, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "list_courses", ReadOnly = true, Idempotent = true)]
    [Description("List university courses with attendance summaries, note counts, and artifact counts.")]
    public async Task<CallToolResult> ListCoursesAsync(
        [Description("Optional semester filter (e.g. '2026 Fall') or 'all'.")] string? semester = null,
        [Description("Optional status filter: 'active', 'completed', 'archived', or 'all'.")] string? status = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.ListCoursesAsync(principal, enforceAgentPrivacy: true, semester, status, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "get_course", ReadOnly = true, Idempotent = true)]
    [Description("Get full details for a university course including activities, lectures/items, schedules, attendance, course notes, and artifacts.")]
    public async Task<CallToolResult> GetCourseAsync(
        [Description("The university course GUID.")] Guid courseId,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.GetCourseAsync(principal, enforceAgentPrivacy: true, courseId, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "list_curriculums", ReadOnly = true, Idempotent = true)]
    [Description("List structured learning curriculums with module/topic counts, mastery summaries, and visible note/artifact counts. Requires learning:read scope.")]
    public async Task<CallToolResult> ListCurriculumsAsync(
        [Description("Optional status filter: 'active', 'completed', 'archived', or 'all'.")] string? status = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await learningService.ListCurriculumsAsync(principal, enforceAgentPrivacy: true, status, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "get_curriculum", ReadOnly = true, Idempotent = true)]
    [Description("Get full details for a structured learning curriculum including modules, topics, prerequisite IDs, mastery stats, and visible note/artifact counts. Requires learning:read scope.")]
    public async Task<CallToolResult> GetCurriculumAsync(
        [Description("The learning curriculum GUID.")] Guid curriculumId,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await learningService.GetCurriculumAsync(principal, enforceAgentPrivacy: true, curriculumId, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "get_review_recommendations", ReadOnly = true, Idempotent = true)]
    [Description("Get prioritized spaced-review recommendations across assessed university items and structured learning topics. Requires learning:read scope.")]
    public async Task<CallToolResult> GetReviewRecommendationsAsync(
        [Description("Maximum number of recommendations to return (1-100, default 20).")] int limit = 20,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await masteryService.GetRecommendationsAsync(principal, enforceAgentPrivacy: true, limit, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "query_knowledge_graph", ReadOnly = true, Idempotent = true)]
    [Description("Query the user's personal knowledge graph for known concepts, missing prerequisites, or high-mastery cross-domain analogies. Requires learning:read scope.")]
    public async Task<CallToolResult> QueryKnowledgeGraphAsync(
        [Description("Concept or topic to query.")] string topic,
        [Description("Query mode: 'mastery', 'prerequisites', or 'analogies'.")] string mode = "mastery",
        [Description("Optional current study domain to exclude from analogies.")] string? currentDomain = null,
        [Description("Maximum results to return.")] int maxResults = 8,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await graphService.QueryGraphAsync(principal, enforceAgentPrivacy: true, topic, mode, currentDomain, maxResults, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "list_notes_tree", ReadOnly = true, Idempotent = true)]
    [Description("List agent-readable folders, general notes, tags, and optionally university notes, event notes, and daily notes.")]
    public async Task<CallToolResult> ListNotesTreeAsync(
        [Description("Include university course/item notes tree (requires university:read). Defaults to true.")] bool includeUniversity = true,
        [Description("Include calendar event notes tree (requires calendar:read). Defaults to true.")] bool includeEvents = true,
        [Description("Include daily Markdown notes. Defaults to true.")] bool includeDaily = true,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.ListNotesTreeAsync(
            principal,
            enforceAgentPrivacy: true,
            includeUniversity,
            includeEvents,
            includeDaily,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "read_note", ReadOnly = true, Idempotent = true)]
    [Description("Read the full Markdown content, tags, link context, and visible artifact metadata of a single note.")]
    public async Task<CallToolResult> ReadNoteAsync(
        [Description("The note GUID.")] Guid noteId,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.ReadNoteAsync(principal, enforceAgentPrivacy: true, noteId, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "list_artifacts", ReadOnly = true, Idempotent = true)]
    [Description("List visible uploaded artifacts (PDFs, slides, docs, text files) attached to exactly one target owner: a note, university course, university activity item, structured learning curriculum, structured learning topic, or calendar event.")]
    public async Task<CallToolResult> ListArtifactsAsync(
        [Description("Optional owning note GUID.")] Guid? noteId = null,
        [Description("Optional owning university course GUID.")] Guid? universityCourseId = null,
        [Description("Optional owning university activity item GUID.")] Guid? universityActivityItemId = null,
        [Description("Optional owning calendar event GUID.")] Guid? calendarEventId = null,
        [Description("Optional ISO-8601 occurrence start timestamp for recurring calendar events.")] string? occurrenceStartAt = null,
        [Description("Optional owning structured learning curriculum GUID.")] Guid? learningCurriculumId = null,
        [Description("Optional owning structured learning topic GUID.")] Guid? learningTopicId = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        if (!TryParseOptionalDateTimeOffset(occurrenceStartAt, out var parsedOcc))
        {
            return ErrorResult("Invalid 'occurrenceStartAt' ISO-8601 timestamp.");
        }

        var result = await knowledge.ListArtifactsAsync(
            principal,
            enforceAgentPrivacy: true,
            noteId,
            universityCourseId,
            universityActivityItemId,
            calendarEventId,
            parsedOcc,
            ct,
            learningCurriculumId,
            learningTopicId);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "read_artifact_text", ReadOnly = true, Idempotent = true)]
    [Description("Read paginated extracted plain text chunks (by page/slide/section) from an uploaded artifact. maxChunks defaults to 10 and is clamped to 1..20.")]
    public async Task<CallToolResult> ReadArtifactTextAsync(
        [Description("The artifact attachment GUID.")] Guid attachmentId,
        [Description("0-based starting chunk index. Defaults to 0.")] int startChunk = 0,
        [Description("Maximum number of chunks to return (1..20). Defaults to 10.")] int maxChunks = KnowledgeReadService.DefaultArtifactMaxChunks,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.ReadArtifactTextAsync(
            principal,
            enforceAgentPrivacy: true,
            attachmentId,
            startChunk,
            maxChunks,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "search_knowledge", ReadOnly = true, Idempotent = true)]
    [Description("Full-text search across agent-readable Markdown notes and extracted artifact text (PDFs, slides, docs). Returns ranked snippets with source IDs and page/slide labels.")]
    public async Task<CallToolResult> SearchKnowledgeAsync(
        [Description("Search query text.")] string query,
        [Description("Optional scope: 'all' (default), 'notes', or 'artifacts'.")] string? scope = "all",
        [Description("Optional university course GUID to restrict results to a single course.")] Guid? courseId = null,
        [Description("Maximum number of hits to return (1..25). Defaults to 10.")] int limit = KnowledgeReadService.DefaultSearchLimit,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await knowledge.SearchKnowledgeAsync(
            principal,
            enforceAgentPrivacy: true,
            query,
            scope,
            courseId,
            limit,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_note", ReadOnly = false, Destructive = false)]
    [Description("Create a new Markdown note (general, in a folder, linked to a university course or lecture/activity item, linked to a calendar event, or daily). Requires notes:write scope.")]
    public async Task<CallToolResult> CreateNoteAsync(
        [Description("Note title.")] string title,
        [Description("Markdown content (supports headings, GFM tables, callouts, code blocks, LaTeX math, and embedded images).")] string content,
        [Description("Optional folder GUID.")] Guid? folderId = null,
        [Description("Optional university course GUID.")] Guid? universityCourseId = null,
        [Description("Optional university lecture/activity item GUID (supports multiple notes per lecture).")] Guid? universityActivityItemId = null,
        [Description("Optional calendar event GUID.")] Guid? calendarEventId = null,
        [Description("Optional ISO-8601 occurrence start timestamp for recurring calendar events.")] string? occurrenceStartAt = null,
        [Description("Optional daily date in yyyy-MM-dd format.")] string? dailyDate = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        if (!TryParseOptionalDateTimeOffset(occurrenceStartAt, out var parsedOcc))
        {
            return ErrorResult("Invalid 'occurrenceStartAt' ISO-8601 timestamp.");
        }

        var result = await writeService.CreateNoteAsync(
            principal,
            enforceAgentRules: true,
            title,
            content,
            folderId,
            universityCourseId,
            universityActivityItemId,
            calendarEventId,
            parsedOcc,
            dailyDate,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "update_note", ReadOnly = false, Destructive = false)]
    [Description("Update an existing agent-readable Markdown note's title and/or content. Requires notes:write scope.")]
    public async Task<CallToolResult> UpdateNoteAsync(
        [Description("Note GUID to update.")] Guid noteId,
        [Description("Optional new title.")] string? title = null,
        [Description("Optional new Markdown content.")] string? content = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.UpdateNoteAsync(principal, enforceAgentRules: true, noteId, title, content, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "extract_pdf_images", ReadOnly = false, Destructive = false)]
    [Description("Extract diagrams/figures from specific pages of a PDF artifact (skipping slide backgrounds and rendering vector-diagram slides to PNG), attach them as inline images on a target note, and return Markdown embed snippets. Requires notes:write scope.")]
    public async Task<CallToolResult> ExtractPdfImagesAsync(
        [Description("Source PDF artifact attachment GUID.")] Guid attachmentId,
        [Description("Target note GUID where the extracted images will be attached.")] Guid noteId,
        [Description("Optional list of specific 1-based page/slide numbers to extract or render (e.g. [5, 11, 39]).")] int[]? pages = null,
        [Description("Optional 1-based start page.")] int? startPage = null,
        [Description("Optional 1-based end page.")] int? endPage = null,
        [Description("Maximum images to extract (1-6, default 4).")] int maxImages = 4,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.ExtractPdfImagesAsync(
            principal,
            enforceAgentRules: true,
            attachmentId,
            noteId,
            startPage,
            endPage,
            maxImages,
            ct,
            pages);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_checklist_item", ReadOnly = false, Destructive = false)]
    [Description("Add a daily checklist task for a yyyy-MM-dd date (defaults to today). Requires tasks:write scope.")]
    public async Task<CallToolResult> CreateChecklistItemAsync(
        [Description("Checklist task title.")] string title,
        [Description("Optional yyyy-MM-dd date. Defaults to today UTC.")] string? date = null,
        [Description("Optional 24-hour HH:mm due time.")] string? dueTime = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.CreateChecklistItemAsync(principal, enforceAgentRules: true, date, title, dueTime, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "toggle_checklist_item", ReadOnly = false, Destructive = false)]
    [Description("Mark a daily checklist item as completed or incomplete. Requires tasks:write scope.")]
    public async Task<CallToolResult> ToggleChecklistItemAsync(
        [Description("Checklist item GUID.")] Guid itemId,
        [Description("True to mark completed, false to mark open.")] bool isCompleted,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.ToggleChecklistItemAsync(principal, enforceAgentRules: true, itemId, isCompleted, ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_event", ReadOnly = false, Destructive = false)]
    [Description("Create a new calendar event. Requires calendar:write scope.")]
    public async Task<CallToolResult> CreateEventAsync(
        [Description("Event title.")] string title,
        [Description("ISO-8601 start timestamp.")] string startAt,
        [Description("ISO-8601 end timestamp.")] string endAt,
        [Description("Optional calendar GUID (defaults to user's default calendar).")] Guid? calendarId = null,
        [Description("Whether this is an all-day event.")] bool isAllDay = false,
        [Description("Optional location.")] string? location = null,
        [Description("Optional description.")] string? description = null,
        [Description("Optional RFC 5545 RRULE string.")] string? recurrenceRule = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        if (!TryParseOptionalDateTimeOffset(startAt, out var parsedStart) || !parsedStart.HasValue)
        {
            return ErrorResult("Valid ISO-8601 'startAt' is required.");
        }

        if (!TryParseOptionalDateTimeOffset(endAt, out var parsedEnd) || !parsedEnd.HasValue)
        {
            return ErrorResult("Valid ISO-8601 'endAt' is required.");
        }

        var result = await writeService.CreateEventAsync(
            principal,
            enforceAgentRules: true,
            title,
            parsedStart.Value,
            parsedEnd.Value,
            calendarId,
            isAllDay,
            location,
            description,
            recurrenceRule,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_course", ReadOnly = false, Destructive = false)]
    [Description("Create a new university course. Requires university:write scope.")]
    public async Task<CallToolResult> CreateCourseAsync(
        [Description("Course name.")] string name,
        [Description("Optional course code (e.g. CS410).")] string? code = null,
        [Description("Optional semester (e.g. 2026 Fall).")] string? semester = null,
        [Description("Optional instructor name.")] string? instructor = null,
        [Description("Optional credits.")] decimal? credits = null,
        [Description("Optional 6-digit hex color (e.g. #3b6ea5).")] string? color = null,
        [Description("Optional course description.")] string? description = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.CreateCourseAsync(
            principal,
            enforceAgentRules: true,
            name,
            code,
            semester,
            instructor,
            credits,
            color,
            description,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_activity", ReadOnly = false, Destructive = false)]
    [Description("Add an activity group (lecture, practice, laboratory, homework_assignment, semester_assignment, midterm, exam) to a university course. Requires university:write scope.")]
    public async Task<CallToolResult> CreateActivityAsync(
        [Description("Owning university course GUID.")] Guid courseId,
        [Description("Activity type: lecture, practice, laboratory, homework_assignment, semester_assignment, midterm, or exam.")] string activityType,
        [Description("Optional custom title.")] string? title = null,
        [Description("Optional default room/location.")] string? defaultLocation = null,
        [Description("Optional minimum attendance count.")] int? minAttendanceCount = null,
        [Description("Optional minimum attendance percent (0-100).")] decimal? minAttendancePercent = null,
        [Description("Optional planned total session count.")] int? plannedTotalCount = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.CreateActivityAsync(
            principal,
            enforceAgentRules: true,
            courseId,
            activityType,
            title,
            defaultLocation,
            minAttendanceCount,
            minAttendancePercent,
            plannedTotalCount,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_activity_item", ReadOnly = false, Destructive = false)]
    [Description("Add a lecture, lab, assignment, or exam item to a university course activity (and optionally schedule it on the University calendar). Requires university:write scope.")]
    public async Task<CallToolResult> CreateActivityItemAsync(
        [Description("Owning university course activity GUID.")] Guid activityId,
        [Description("Item title (e.g. Lecture 5).")] string title,
        [Description("Optional topic/theme.")] string? theme = null,
        [Description("Optional short summary notes.")] string? notes = null,
        [Description("Optional sequence number.")] int? sequenceNumber = null,
        [Description("Optional ISO-8601 start timestamp to schedule on the University calendar.")] string? startAt = null,
        [Description("Optional ISO-8601 end timestamp.")] string? endAt = null,
        [Description("Whether the scheduled event is all-day.")] bool isAllDay = false,
        [Description("Optional room/location.")] string? location = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        if (!TryParseOptionalDateTimeOffset(startAt, out var parsedStart))
        {
            return ErrorResult("Invalid 'startAt' ISO-8601 timestamp.");
        }

        if (!TryParseOptionalDateTimeOffset(endAt, out var parsedEnd))
        {
            return ErrorResult("Invalid 'endAt' ISO-8601 timestamp.");
        }

        var result = await writeService.CreateActivityItemAsync(
            principal,
            enforceAgentRules: true,
            activityId,
            title,
            theme,
            notes,
            sequenceNumber,
            parsedStart,
            parsedEnd,
            isAllDay,
            location,
            ct);
        return ToToolResult(result);
    }

    public sealed record McpBatchActivityItemDto(
        string Title,
        string? Theme = null,
        string? Notes = null,
        int? SequenceNumber = null,
        string? StartAt = null,
        string? EndAt = null,
        bool IsAllDay = false,
        string? Location = null);

    [McpServerTool(Name = "create_activity_items", ReadOnly = false, Destructive = false)]
    [Description("Batch-create up to 50 lectures, labs, assignments, or exams for a university course activity in one call (optionally scheduling each on the University calendar). Requires university:write scope.")]
    public async Task<CallToolResult> CreateActivityItemsAsync(
        [Description("Owning university course activity GUID.")] Guid activityId,
        [Description("Array of 1–50 items to create.")] IReadOnlyList<McpBatchActivityItemDto> items,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        if (items is null || items.Count == 0)
        {
            return ErrorResult("At least 1 item is required.");
        }

        var parsedItems = new List<BatchActivityItemInput>(items.Count);
        for (var i = 0; i < items.Count; i++)
        {
            var entry = items[i];
            if (!TryParseOptionalDateTimeOffset(entry.StartAt, out var parsedStart))
            {
                return ErrorResult($"Item #{i + 1}: invalid 'startAt' ISO-8601 timestamp.");
            }

            if (!TryParseOptionalDateTimeOffset(entry.EndAt, out var parsedEnd))
            {
                return ErrorResult($"Item #{i + 1}: invalid 'endAt' ISO-8601 timestamp.");
            }

            parsedItems.Add(new BatchActivityItemInput(
                entry.Title,
                entry.Theme,
                entry.Notes,
                entry.SequenceNumber,
                parsedStart,
                parsedEnd,
                entry.IsAllDay,
                entry.Location));
        }

        var result = await writeService.CreateActivityItemsBatchAsync(
            principal,
            enforceAgentRules: true,
            activityId,
            parsedItems,
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_curriculum", ReadOnly = false, Destructive = false)]
    [Description("Create a new structured learning curriculum with optional nested modules and topics (including tempKey/prerequisiteTempKeys links) in one atomic call. Requires learning:write scope.")]
    public async Task<CallToolResult> CreateCurriculumAsync(
        [Description("Curriculum title.")] string title,
        [Description("Optional curriculum description.")] string? description = null,
        [Description("Optional learning goal.")] string? goal = null,
        [Description("Optional 6-digit hex color (e.g. #2f7d6d).")] string? color = null,
        [Description("Optional status: active, completed, or archived.")] string? status = null,
        [Description("Optional nested modules with topics (supporting tempKey and prerequisiteTempKeys).")] IReadOnlyList<CreateCurriculumModuleInput>? modules = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.CreateCurriculumAsync(
            principal,
            requirePatScope: true,
            new CreateCurriculumRequest(title, description, goal, color, status, modules),
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "update_curriculum_structure", ReadOnly = false, Destructive = false)]
    [Description("Expand or refine an existing structured learning curriculum by adding modules/topics or updating existing topics and prerequisites atomically. Requires learning:write scope.")]
    public async Task<CallToolResult> UpdateCurriculumStructureAsync(
        [Description("The learning curriculum GUID.")] Guid curriculumId,
        [Description("Optional new modules (with optional nested topics) to add.")] IReadOnlyList<CreateCurriculumModuleInput>? addModules = null,
        [Description("Optional new topics to add to existing modules.")] IReadOnlyList<AddCurriculumTopicInput>? addTopics = null,
        [Description("Optional existing topic updates (title, description, prerequisites, status, etc.).")] IReadOnlyList<UpdateCurriculumTopicInput>? updateTopics = null,
        [Description("Optional updated curriculum title.")] string? title = null,
        [Description("Optional updated curriculum description.")] string? description = null,
        [Description("Optional updated curriculum goal.")] string? goal = null,
        [Description("Optional updated 6-digit hex color.")] string? color = null,
        [Description("Optional updated curriculum status.")] string? status = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.UpdateCurriculumStructureAsync(
            principal,
            requirePatScope: true,
            curriculumId,
            new UpdateCurriculumStructureRequest(addModules, addTopics, updateTopics, title, description, goal, color, status),
            ct);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_quiz", ReadOnly = false, Destructive = false)]
    [Description("Create a playable multiple-choice quiz with explanations for a university course/lecture or a structured learning curriculum/topic. Requires university:write (for university) or learning:write (for learning).")]
    public async Task<CallToolResult> CreateQuizAsync(
        [Description("Quiz title.")] string title,
        [Description("Array of 1–50 multiple-choice questions (prompt, 2–6 options, 0-based correctIndex, explanation, optional sourceReference, concepts, targetKind, targetId).")] IReadOnlyList<QuizQuestionDto> questions,
        [Description("Optional university course GUID.")] Guid? courseId = null,
        [Description("Optional university lecture/activity item GUID.")] Guid? universityActivityItemId = null,
        [Description("Optional short description of what the quiz covers.")] string? description = null,
        [Description("Optional structured learning curriculum GUID.")] Guid? learningCurriculumId = null,
        [Description("Optional structured learning topic GUID.")] Guid? learningTopicId = null,
        [Description("Optional quiz purpose: practice (default), diagnostic, or verification.")] string? purpose = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.CreateQuizAsync(
            principal,
            enforceAgentRules: true,
            courseId,
            universityActivityItemId,
            title,
            description,
            questions,
            ct,
            learningCurriculumId,
            learningTopicId,
            purpose: purpose);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "create_flashcards", ReadOnly = false, Destructive = false)]
    [Description("Create a playable flashcard deck of key concepts, glossary terms, definitions, and formulas for a university course/lecture or structured learning curriculum/topic. Requires university:write or learning:write.")]
    public async Task<CallToolResult> CreateFlashcardsAsync(
        [Description("Deck title.")] string title,
        [Description("Array of 1–100 flashcards (front, back, optional hint, optional category such as concept/glossary/formula/theorem/example, optional sourceReference).")] IReadOnlyList<FlashcardItemDto> cards,
        [Description("Optional university course GUID.")] Guid? courseId = null,
        [Description("Optional university lecture/activity item GUID.")] Guid? universityActivityItemId = null,
        [Description("Optional short description of what the deck covers.")] string? description = null,
        [Description("Optional structured learning curriculum GUID.")] Guid? learningCurriculumId = null,
        [Description("Optional structured learning topic GUID.")] Guid? learningTopicId = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (principal is null) return ErrorResult("Unauthorized.");

        var result = await writeService.CreateFlashcardDeckAsync(
            principal,
            enforceAgentRules: true,
            courseId,
            universityActivityItemId,
            title,
            description,
            cards,
            ct,
            learningCurriculumId,
            learningTopicId);
        return ToToolResult(result);
    }

    [McpServerTool(Name = "list_ingredients", ReadOnly = true, Idempotent = true)]
    [Description("List or search the household's shared canonical ingredient declarations (e.g. 'tomato', 'tomato paste', 'kidney beans'). Call this before create_recipe/update_recipe to reuse existing canonical ingredient names. Requires notes:read scope.")]
    public async Task<CallToolResult> ListIngredientsAsync(
        [Description("Optional search query to filter ingredient names.")] string? query = null,
        [Description("Optional category filter (e.g. 'Produce', 'Pantry', 'Dairy').")] string? category = null,
        [Description("Maximum number of ingredients to return (1–500, default 100).")] int limit = 100,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (!TryAuthorizeRecipeScope(principal, "notes:read", out _, out var error)) return ErrorResult(error!);

        var items = await recipeService.ListIngredientsAsync(query, category, limit, ct);
        return JsonResult(items);
    }

    [McpServerTool(Name = "list_recipes", ReadOnly = true, Idempotent = true)]
    [Description("List the user's recipes and shared household recipes (with ingredient counts and metadata). Requires notes:read scope.")]
    public async Task<CallToolResult> ListRecipesAsync(
        [Description("Optional search query matching title, tags, or ingredient names.")] string? query = null,
        [Description("Optional ingredient GUID filter to find recipes containing a specific ingredient.")] Guid? ingredientId = null,
        [Description("If true, only return recipes shared across the household.")] bool? sharedOnly = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (!TryAuthorizeRecipeScope(principal, "notes:read", out var userId, out var error)) return ErrorResult(error!);

        var items = await recipeService.ListRecipesAsync(userId, enforceAgentPrivacy: true, query, ingredientId, sharedOnly, ct);
        return JsonResult(items);
    }

    [McpServerTool(Name = "get_recipe", ReadOnly = true, Idempotent = true)]
    [Description("Get a full recipe including its structured ingredients list, metadata, and synced Markdown note. Pass either recipeId or noteId. Requires notes:read scope.")]
    public async Task<CallToolResult> GetRecipeAsync(
        [Description("The recipe GUID.")] Guid? recipeId = null,
        [Description("Optional note GUID if looking up a recipe by its linked note.")] Guid? noteId = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (!TryAuthorizeRecipeScope(principal, "notes:read", out var userId, out var error)) return ErrorResult(error!);

        RecipeDetailDto? detail = null;
        if (recipeId.HasValue)
        {
            detail = await recipeService.GetRecipeByIdAsync(userId, recipeId.Value, enforceAgentPrivacy: true, ct);
        }
        else if (noteId.HasValue)
        {
            detail = await recipeService.GetRecipeByNoteIdAsync(userId, noteId.Value, enforceAgentPrivacy: true, ct);
        }
        else
        {
            return ErrorResult("Provide either recipeId or noteId.");
        }

        return detail is null ? ErrorResult("Recipe not found.") : JsonResult(detail);
    }

    [McpServerTool(Name = "create_recipe", ReadOnly = false, Destructive = false)]
    [Description("Create a new recipe note with structured tracked ingredients stored in the database and automatically synced into the Markdown note. Existing canonical ingredient declarations are reused by name (case-insensitive) or created automatically. Requires notes:write scope.")]
    public async Task<CallToolResult> CreateRecipeAsync(
        [Description("Recipe title.")] string title,
        [Description("Markdown instructions/body for the recipe (the '## Ingredients' block is generated and synced automatically from the ingredients array).")] string? content = null,
        [Description("Structured list of ingredients with canonical name (or ingredientId), optional quantity, unit, preparation, and groupName.")] IReadOnlyList<RecipeIngredientInput>? ingredients = null,
        [Description("Whether to share this recipe (read-only) with other household members. Defaults to false.")] bool isShared = false,
        [Description("Optional number of servings.")] int? servings = null,
        [Description("Optional prep time in minutes.")] int? prepMinutes = null,
        [Description("Optional cook time in minutes.")] int? cookMinutes = null,
        [Description("Optional source URL.")] string? sourceUrl = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (!TryAuthorizeRecipeScope(principal, "notes:write", out var userId, out var error)) return ErrorResult(error!);

        var result = await recipeService.CreateRecipeAsync(
            userId,
            new CreateRecipeRequest(
                Title: title,
                Content: content,
                IsShared: isShared,
                AllowAgentRead: true,
                Servings: servings,
                PrepMinutes: prepMinutes,
                CookMinutes: cookMinutes,
                SourceUrl: sourceUrl,
                Ingredients: ingredients),
            ct);
        return result.IsSuccess ? JsonResult(result.Value) : ErrorResult(result.Error ?? "Failed to create recipe.");
    }

    [McpServerTool(Name = "update_recipe", ReadOnly = false, Destructive = false)]
    [Description("Update an owned recipe's title, instructions Markdown, metadata, sharing flag, and/or structured ingredients list (which automatically re-syncs the Markdown ingredients section). Requires notes:write scope.")]
    public async Task<CallToolResult> UpdateRecipeAsync(
        [Description("The recipe GUID.")] Guid recipeId,
        [Description("Optional new recipe title.")] string? title = null,
        [Description("Optional updated Markdown content (the synced ingredients block is preserved/updated from the DB).")] string? content = null,
        [Description("Optional full replacement list of structured ingredients.")] IReadOnlyList<RecipeIngredientInput>? ingredients = null,
        [Description("Optional household sharing flag.")] bool? isShared = null,
        [Description("Optional servings count.")] int? servings = null,
        [Description("Optional prep time in minutes.")] int? prepMinutes = null,
        [Description("Optional cook time in minutes.")] int? cookMinutes = null,
        [Description("Optional source URL.")] string? sourceUrl = null,
        CancellationToken ct = default)
    {
        var principal = GetPrincipal();
        if (!TryAuthorizeRecipeScope(principal, "notes:write", out var userId, out var error)) return ErrorResult(error!);

        var result = await recipeService.UpdateRecipeAsync(
            userId,
            recipeId,
            new UpdateRecipeRequest(
                Title: title,
                Content: content,
                IsShared: isShared,
                Servings: servings,
                PrepMinutes: prepMinutes,
                CookMinutes: cookMinutes,
                SourceUrl: sourceUrl,
                Ingredients: ingredients),
            enforceAgentPrivacy: true,
            ct);
        return result.IsSuccess ? JsonResult(result.Value) : ErrorResult(result.Error ?? "Failed to update recipe.");
    }

    private ClaimsPrincipal? GetPrincipal() => httpContextAccessor.HttpContext?.User;

    private static bool TryAuthorizeRecipeScope(
        ClaimsPrincipal? principal,
        string requiredScope,
        out Guid userId,
        out string? error)
    {
        userId = Guid.Empty;
        error = null;
        if (principal is null)
        {
            error = "Unauthorized.";
            return false;
        }

        var resolved = principal.GetUserId();
        if (resolved is null)
        {
            error = "Unauthorized.";
            return false;
        }

        var authType = principal.FindFirstValue(AuthConstants.AuthTypeClaim);
        if (string.Equals(authType, AuthConstants.PatAuthType, StringComparison.Ordinal))
        {
            var hasScope = principal.FindAll(AuthConstants.ScopeClaim)
                .Any(c => string.Equals(c.Value, requiredScope, StringComparison.Ordinal));
            if (!hasScope)
            {
                error = $"Missing required scope: {requiredScope}";
                return false;
            }
        }

        userId = resolved.Value;
        return true;
    }

    private static CallToolResult JsonResult<T>(T value) => new()
    {
        IsError = false,
        Content =
        [
            new TextContentBlock
            {
                Text = JsonSerializer.Serialize(value, JsonOptions),
            },
        ],
    };

    private static CallToolResult ToToolResult<T>(KnowledgeResult<T> result)
    {
        if (!result.IsSuccess)
        {
            return ErrorResult(result.Error ?? "Request failed.");
        }

        return new CallToolResult
        {
            IsError = false,
            Content =
            [
                new TextContentBlock
                {
                    Text = JsonSerializer.Serialize(result.Value, JsonOptions),
                },
            ],
        };
    }

    private static CallToolResult ErrorResult(string message) => new()
    {
        IsError = true,
        Content =
        [
            new TextContentBlock
            {
                Text = message,
            },
        ],
    };

    private static bool TryParseOptionalDateTimeOffset(string? raw, out DateTimeOffset? parsed)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            parsed = null;
            return true;
        }

        if (DateTimeOffset.TryParse(
            raw.Trim(),
            CultureInfo.InvariantCulture,
            DateTimeStyles.RoundtripKind | DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
            out var value))
        {
            parsed = value;
            return true;
        }

        parsed = null;
        return false;
    }
}

