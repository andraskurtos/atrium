using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Atrium.Api.Attachments;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed record LearnToolExecutionResult(
    string OutputJson,
    bool PauseAfterTurn = false,
    bool RefreshPromptAndTools = false);

public sealed class LearnHarnessService(
    AppDbContext db,
    LearnSessionService sessionService,
    KnowledgeWriteService writeService,
    MasteryService masteryService,
    KnowledgeGraphService graphService,
    TimeProvider? timeProvider = null)
{
    private const int MaxPlanPages = 12;
    private const int MaxPageMarkdownChars = 120_000;
    private const int MaxDiagnosticSummaryChars = 4_000;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private static readonly HashSet<string> LearnToolNames = new(StringComparer.Ordinal)
    {
        "set_learn_profile",
        "create_learn_quiz",
        "record_diagnostic_summary",
        "save_study_plan",
        "update_study_plan",
        "publish_textbook_page",
        "complete_teaching_phase",
        "save_reference_note",
        "complete_learn_session",
    };

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    public static bool IsLearnTool(string toolName) => LearnToolNames.Contains(toolName);

    public static string DescribeLearnToolStatus(string toolName) => toolName switch
    {
        "set_learn_profile" => "Configuring learning goals…",
        "create_learn_quiz" => "Preparing interactive quiz…",
        "record_diagnostic_summary" => "Recording baseline assessment…",
        "save_study_plan" => "Building structured study plan…",
        "update_study_plan" => "Adapting study plan…",
        "publish_textbook_page" => "Publishing textbook page…",
        "complete_teaching_phase" => "Wrapping up teaching phase…",
        "save_reference_note" => "Saving reference note…",
        "complete_learn_session" => "Completing learning session…",
        _ => "Updating learning session…",
    };

    public Task<LearnScopeFilter> BuildScopeFilterAsync(
        Guid userId,
        LearnSession session,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(session);
        var scope = LearnSessionService.DeserializeScope(session.ScopeJson);
        return LearnScopeFilter.BuildAsync(db, userId, scope, ct);
    }

    public async Task<string> BuildSourceManifestAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(scope);

        var sb = new StringBuilder();
        var rawScope = LearnSessionService.DeserializeScope(session.ScopeJson);
        if (!string.IsNullOrWhiteSpace(rawScope.FreeformTopic))
        {
            sb.AppendLine(CultureInfo.InvariantCulture, $"Freeform topic: {rawScope.FreeformTopic}");
        }

        if (!scope.HasExplicitSources)
        {
            return sb.Length == 0 ? "Freeform learning session (no explicit courses or topics selected)." : sb.ToString().TrimEnd();
        }

        var folders = await db.NoteFolders
            .AsNoTracking()
            .Where(f => f.UserId == userId && f.DeletedAt == null)
            .ToListAsync(ct);
        var effectiveFolderAccess = ComputeEffectiveFolderAccess(folders.ToDictionary(f => f.Id));

        if (scope.AllowedCourseIds.Count > 0 || scope.AllowedActivityItemIds.Count > 0)
        {
            var courseIds = scope.CourseIdsContainingAllowedItems.ToList();
            var courses = await db.UniversityCourses
                .AsNoTracking()
                .Where(c => c.UserId == userId && courseIds.Contains(c.Id))
                .ToListAsync(ct);
            var itemIds = scope.AllowedActivityItemIds.ToList();
            var items = itemIds.Count > 0
                ? await db.UniversityActivityItems
                    .AsNoTracking()
                    .Where(i => i.UserId == userId && itemIds.Contains(i.Id))
                    .OrderBy(i => i.SequenceNumber ?? int.MaxValue)
                    .ToListAsync(ct)
                : [];

            sb.AppendLine("Selected University Sources:");
            foreach (var c in courses)
            {
                var label = string.IsNullOrWhiteSpace(c.Code) ? c.Name : $"{c.Code} · {c.Name}";
                var wholeNote = scope.IsCourseAllowed(c.Id) ? "whole course" : "selected items only";
                sb.AppendLine(CultureInfo.InvariantCulture, $"- Course `{c.Id}` ({label}, {wholeNote})");
                foreach (var item in items.Where(i => i.CourseId == c.Id))
                {
                    var themePart = string.IsNullOrWhiteSpace(item.Theme) ? string.Empty : $" — {item.Theme}";
                    sb.AppendLine(CultureInfo.InvariantCulture, $"  - Lecture/Item `uni_item:{item.Id}`: {item.Title}{themePart}");
                }
            }
        }

        if (scope.AllowedCurriculumIds.Count > 0 || scope.AllowedTopicIds.Count > 0)
        {
            var currIds = scope.CurriculumIdsContainingAllowedTopics.ToList();
            var curriculums = await db.LearningCurriculums
                .AsNoTracking()
                .Where(c => c.UserId == userId && currIds.Contains(c.Id))
                .ToListAsync(ct);
            var topicIds = scope.AllowedTopicIds.ToList();
            var topics = topicIds.Count > 0
                ? await db.LearningTopics
                    .AsNoTracking()
                    .Where(t => t.UserId == userId && topicIds.Contains(t.Id))
                    .OrderBy(t => t.SortOrder)
                    .ToListAsync(ct)
                : [];

            sb.AppendLine("Selected Structured Learning Sources:");
            foreach (var cur in curriculums)
            {
                var wholeNote = scope.IsCurriculumAllowed(cur.Id) ? "whole curriculum" : "selected topics only";
                sb.AppendLine(CultureInfo.InvariantCulture, $"- Curriculum `{cur.Id}` ({cur.Title}, {wholeNote})");
                foreach (var t in topics.Where(t => t.CurriculumId == cur.Id))
                {
                    sb.AppendLine(CultureInfo.InvariantCulture, $"  - Topic `learning_topic:{t.Id}`: {t.Title}");
                }
            }
        }

        var cIds = scope.AllowedCourseIds.ToList();
        var iIds = scope.AllowedActivityItemIds.ToList();
        var curIdsList = scope.AllowedCurriculumIds.ToList();
        var tIds = scope.AllowedTopicIds.ToList();

        var candidateNotes = (await db.Notes
            .AsNoTracking()
            .Where(n => n.UserId == userId && n.DeletedAt == null && n.AllowAgentRead
                && ((n.UniversityActivityItemId != null && iIds.Contains(n.UniversityActivityItemId.Value))
                    || (n.UniversityActivityItemId == null && n.UniversityCourseId != null && cIds.Contains(n.UniversityCourseId.Value))
                    || (n.LearningTopicId != null && tIds.Contains(n.LearningTopicId.Value))
                    || (n.LearningTopicId == null && n.LearningCurriculumId != null && curIdsList.Contains(n.LearningCurriculumId.Value))))
            .ToListAsync(ct))
            .OrderByDescending(n => n.UpdatedAt)
            .ToList();

        var allowedNotes = candidateNotes
            .Where(n => !string.IsNullOrWhiteSpace(n.Content) && scope.IsNoteAllowed(n, effectiveFolderAccess))
            .Take(25)
            .ToList();

        if (allowedNotes.Count > 0)
        {
            sb.AppendLine("In-Scope Notes (use `read_note`):");
            foreach (var n in allowedNotes)
            {
                sb.AppendLine(CultureInfo.InvariantCulture, $"- Note `{n.Id}`: {n.Title}");
            }
        }

        var allowedNoteIds = allowedNotes.Select(n => n.Id).ToHashSet();
        var candidateArtifacts = (await db.Attachments
            .AsNoTracking()
            .Where(a => a.UserId == userId && a.DeletedAt == null && a.Kind == AttachmentKinds.Artifact && a.AllowAgentRead
                && ((a.NoteId != null && allowedNoteIds.Contains(a.NoteId.Value))
                    || (a.NoteId == null && a.UniversityActivityItemId != null && iIds.Contains(a.UniversityActivityItemId.Value))
                    || (a.NoteId == null && a.UniversityActivityItemId == null && a.UniversityCourseId != null && cIds.Contains(a.UniversityCourseId.Value))
                    || (a.NoteId == null && a.LearningTopicId != null && tIds.Contains(a.LearningTopicId.Value))
                    || (a.NoteId == null && a.LearningTopicId == null && a.LearningCurriculumId != null && curIdsList.Contains(a.LearningCurriculumId.Value))))
            .ToListAsync(ct))
            .OrderBy(a => a.CreatedAt)
            .Take(25)
            .ToList();

        if (candidateArtifacts.Count > 0)
        {
            sb.AppendLine("In-Scope Artifacts / Slides / PDFs (use `read_artifact_text`):");
            foreach (var a in candidateArtifacts)
            {
                sb.AppendLine(CultureInfo.InvariantCulture, $"- Artifact `{a.Id}`: {a.FileName}");
            }
        }

        return sb.ToString().TrimEnd();
    }

    public string BuildSystemPrompt(
        LearnSession session,
        LearnScopeFilter scope,
        string? sourceManifest,
        string? pageQaSummary,
        bool enableWebSearch,
        bool enablePlotRunner)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(scope);

        var todayUtc = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var effectiveWebSearch = enableWebSearch && scope.AllowWebSearch;

        var profileLines = new StringBuilder();
        profileLines.AppendLine(CultureInfo.InvariantCulture, $"Session Title: {session.Title}");
        profileLines.AppendLine(CultureInfo.InvariantCulture, $"Current Stage: {session.Stage}");
        if (!string.IsNullOrWhiteSpace(session.GoalKind))
        {
            profileLines.AppendLine(CultureInfo.InvariantCulture, $"Goal Kind: {session.GoalKind}");
        }

        if (!string.IsNullOrWhiteSpace(session.GoalDescription))
        {
            profileLines.AppendLine(CultureInfo.InvariantCulture, $"Goal Description: {session.GoalDescription}");
        }

        if (!string.IsNullOrWhiteSpace(session.ExamFormat))
        {
            profileLines.AppendLine(CultureInfo.InvariantCulture, $"Exam Format: {session.ExamFormat}");
        }

        if (session.TargetMasteryPercent.HasValue)
        {
            profileLines.AppendLine(CultureInfo.InvariantCulture, $"Target Mastery: {session.TargetMasteryPercent.Value}%");
        }

        if (!string.IsNullOrWhiteSpace(session.DiagnosticSummary))
        {
            profileLines.AppendLine(CultureInfo.InvariantCulture, $"Diagnostic Summary: {session.DiagnosticSummary}");
        }

        var planSummary = new StringBuilder();
        if (session.Pages.Count > 0)
        {
            planSummary.AppendLine("Current Study Plan Pages:");
            foreach (var p in session.Pages.OrderBy(x => x.PageIndex))
            {
                var published = string.IsNullOrWhiteSpace(p.MarkdownContent) ? "unpublished" : "published";
                planSummary.AppendLine(CultureInfo.InvariantCulture,
                    $"- Page {p.PageIndex} ({p.Status}, {published}): {p.Title} — {p.Objective}");
            }
        }

        var stageDirectives = session.Stage switch
        {
            LearnConstants.StageIntake => """
                STAGE: intake
                - Greet the learner concisely and ask 2–3 crisp intake questions:
                  1) What is their goal? (`recall` for exam recall, `deepen` for deep conceptual understanding, or `custom`).
                  2) If `recall`: ask preferred exam format (`mcq` vs `detailed_answer`) and target mastery % (default 80%).
                  3) Do NOT force recall diagnostics or memorization targets on `deepen` sessions!
                - Once the learner states their goal (even in the first message), immediately call `set_learn_profile`.
                - If `goalKind = "deepen"`, the system advances straight to `planning` and you can inspect sources or outline a study plan right away.
                """,
            LearnConstants.StageDiagnostic => string.Equals(session.ExamFormat, LearnConstants.ExamFormatMcq, StringComparison.Ordinal)
                ? """
                STAGE: diagnostic (recall + mcq)
                - Read the scoped notes/PDFs (or search web if enabled) so questions are grounded in the learner's real materials.
                - Call `create_learn_quiz` with 5–8 targeted MCQ questions (including `concepts`, `targetKind`, and `targetId` from the source manifest when applicable), then stop and let the learner play the quiz in the UI.
                - Once quiz results are posted back to you, call `record_diagnostic_summary` to record baseline strengths/gaps and advance to `planning`.
                """
                : """
                STAGE: diagnostic (recall + detailed_answer)
                - Ask 2–4 concise open-ended baseline questions directly in chat (grounded in scoped materials), evaluate the learner's responses, and then call `record_diagnostic_summary` to advance to `planning`.
                """,
            LearnConstants.StagePlanning => """
                STAGE: planning
                - Inspect the scoped notes, PDF chunks, and/or web search results (if enabled) plus any diagnostic summary.
                - Call `query_knowledge_graph(mode="mastery" or "prerequisites", topic=...)` to surface what the learner already knows and any missing foundations.
                - Call `save_study_plan` with 3–8 dependency-ordered pages (`title`, `objective`, acyclic `prerequisitePageIndices`, and optional `targetSourceRefs`).
                - After saving the plan, concisely present the outline for confirmation (or immediately publish Page 0 with `publish_textbook_page` if the learner asked to start right away).
                """,
            LearnConstants.StageTeaching => $"""
                STAGE: teaching (Active Page Index: {session.CurrentPageIndex})
                - Teach page by page in the Split-View Textbook!
                - Before explaining a tough or abstract concept, call `query_knowledge_graph(mode="analogies", topic="<concept>", currentDomain="<this lesson's domain>")` to find high-mastery concepts from OTHER domains, then pass their `conceptId`s to `publish_textbook_page(..., analogyConceptIds: [...])` so the learner sees "Connects to what you know" pills.
                - To render or update a textbook page, ALWAYS call `publish_textbook_page(pageIndex, markdownContent, readAloudScript?, checkInPrompt?, analogyConceptIds?)` — put the rich lesson content inside `markdownContent`, provide a natural spoken `readAloudScript` (plain conversational narration that reads all LaTeX formulas in spoken English, verbally describes any images/plots/diagrams/tables, and contains zero Markdown syntax like `#`, `*`, backticks, or raw URLs), and keep your right-pane chat reply concise (1–3 sentences guiding the learner or answering their side question).
                - Do NOT overwrite an already-published textbook page unless the learner asks to revise it; answer side Q&A directly in the right chat pane.
                - If a surprise knowledge gap appears, call `update_study_plan` to append remedial pages without wiping published pages.
                - When writing `markdownContent`, use crisp structure, LaTeX (`$...$` / `$$...$$`), GFM tables, `atrium://` citations, static ```svg diagrams, inline ```explainer simulations when genuinely clarifying interactive dynamics{(enablePlotRunner ? ", and `render_plot` for quantitative Matplotlib figures" : string.Empty)}.
                - Once the planned pages are covered and the learner is ready to wrap up, call `complete_teaching_phase`.
                """,
            LearnConstants.StageVerifying => string.Equals(session.GoalKind, LearnConstants.GoalRecall, StringComparison.Ordinal)
                ? """
                STAGE: verifying (recall)
                - For `mcq`: generate a verification quiz via `create_learn_quiz` targeting the study plan and earlier diagnostic weak spots, then pause for the learner to take it.
                - For `detailed_answer`: ask 2–4 verification prompts in chat and grade against the target mastery.
                - After grading (or if the learner skips quiz verification), give concise weak-spot feedback, offer to save a structured **Reference Note** via `save_reference_note` (including a clean spoken `readAloudScript`), and call `complete_learn_session`.
                """
                : """
                STAGE: verifying (deepen / custom)
                - Summarize key insights synthesized during the session without forcing a recall exam unless requested.
                - Offer to save a structured **Reference Note** (`save_reference_note`, including citations, plots, and a clean spoken `readAloudScript`) linked to the chosen lecture, topic, or folder, then call `complete_learn_session`.
                """,
            LearnConstants.StageCompleted => """
                STAGE: completed
                - This learning session is complete and serves as a permanent interactive textbook & Q&A archive.
                - Answer follow-up questions concisely, or call `save_reference_note` / `create_learn_quiz` if the learner requests an exported note or extra practice quiz.
                """,
            _ => "Guide the learner step by step.",
        };

        var hasInScopeNotesOrArtifacts = !string.IsNullOrWhiteSpace(sourceManifest)
            && (sourceManifest.Contains("In-Scope Notes", StringComparison.Ordinal)
                || sourceManifest.Contains("In-Scope Artifacts", StringComparison.Ordinal));

        var citationGuidance = hasInScopeNotesOrArtifacts
            ? """
            CITATIONS inside textbook pages (`publish_textbook_page`) and Reference Notes (`save_reference_note`):
            - PDF/slide: `[Short Label](atrium://pdf/<attachmentId>?page=<1-based-page>&quote=<url-encoded-excerpt>)` — ONLY for artifacts you actually read via `read_artifact_text`.
            - Note: `[Note Title](atrium://note/<noteId>?section=<url-encoded-heading>&quote=<url-encoded-excerpt>)` — ONLY for non-empty notes you actually read via `read_note`. NEVER cite empty notes or invent note IDs.
            - Website: `[Site Title](atrium://web?url=<url-encoded-https-url>&title=<url-encoded-title>&quote=<optional-url-encoded-excerpt>)` — ALWAYS cite web pages you used from `web_search` or `fetch_url`.
            Always use exact IDs/URLs from tool outputs and URL-encode spaces/parentheses (`%20`, `%28`, `%29`).
            """
            : """
            CITATIONS inside textbook pages (`publish_textbook_page`) and Reference Notes (`save_reference_note`):
            - Website: `[Site Title](atrium://web?url=<url-encoded-https-url>&title=<url-encoded-title>&quote=<optional-url-encoded-excerpt>)` — ALWAYS cite the real web pages you read via `web_search` or `fetch_url`.
            - Do NOT invent `atrium://note/...` or `atrium://pdf/...` citations and NEVER cite empty notes when writing from the internet.
            Always use exact URLs from tool outputs and URL-encode spaces/parentheses (`%20`, `%28`, `%29`).
            """;

        var webDirective = effectiveWebSearch
            ? "Web tools (`web_search`, `fetch_url`) are enabled."
            : "Web search is DISABLED for this session. Rely strictly on the scoped Atrium sources and attached chat files.";

        var plotDirective = enablePlotRunner && session.Stage == LearnConstants.StageTeaching
            ? "You have `render_plot` for Matplotlib SVG/PNG figures — embed its returned `![title](/api/attachments/<id>)` directly inside `publish_textbook_page` or `save_reference_note`."
            : string.Empty;

        var qaContextBlock = string.IsNullOrWhiteSpace(pageQaSummary)
            ? string.Empty
            : $"\nPREVIOUS PAGE Q&A / CONFUSIONS TO ADDRESS IN THE NEXT PAGE:\n{pageQaSummary}\n";

        return $"""
            You are Atrium's structured Learn Mode tutor. Today's UTC date is {todayUtc}.
            {profileLines.ToString().TrimEnd()}
            {webDirective}
            {plotDirective}

            {sourceManifest}

            {(planSummary.Length > 0 ? planSummary.ToString().TrimEnd() : string.Empty)}
            {qaContextBlock}
            {stageDirectives}

            {citationGuidance}
            Strictly respect the selected scope — never access or fabricate materials outside the selected courses, lectures, curriculums, or topics.
            """;
    }

    public JsonArray BuildToolsForStage(
        LearnSession session,
        LearnScopeFilter scope,
        bool enableWebSearch,
        bool enablePlotRunner)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(scope);

        var arr = new JsonArray();

        // Scoped read & inspection tools
        if (scope.AllowedCourseIds.Count > 0 || scope.CourseIdsContainingAllowedItems.Count > 0)
        {
            arr.Add(BuildTool("get_course", "Get details, lectures, notes, and artifacts for an in-scope university course.", new JsonObject
            {
                ["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "In-scope university course GUID." },
            }, ["courseId"]));
        }

        if (scope.AllowedCurriculumIds.Count > 0 || scope.CurriculumIdsContainingAllowedTopics.Count > 0)
        {
            arr.Add(BuildTool("get_curriculum", "Get details, modules, topics, and mastery stats for an in-scope structured learning curriculum.", new JsonObject
            {
                ["curriculumId"] = new JsonObject { ["type"] = "string", ["description"] = "In-scope learning curriculum GUID." },
            }, ["curriculumId"]));
        }

        arr.Add(BuildTool("search_knowledge", "Search across notes and extracted artifact text strictly within this Learn session's selected scope.", new JsonObject
        {
            ["query"] = new JsonObject { ["type"] = "string" },
            ["scope"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("all", "notes", "artifacts") },
            ["courseId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional in-scope course GUID filter." },
            ["limit"] = new JsonObject { ["type"] = "integer" },
        }, ["query"]));

        arr.Add(BuildTool("read_note", "Read an in-scope Markdown note by its GUID.", new JsonObject
        {
            ["noteId"] = new JsonObject { ["type"] = "string" },
        }, ["noteId"]));

        arr.Add(BuildTool("list_artifacts", "List uploaded PDFs/slides/documents strictly within this Learn session's scope.", new JsonObject
        {
            ["noteId"] = new JsonObject { ["type"] = "string" },
            ["universityCourseId"] = new JsonObject { ["type"] = "string" },
            ["universityActivityItemId"] = new JsonObject { ["type"] = "string" },
            ["learningCurriculumId"] = new JsonObject { ["type"] = "string" },
            ["learningTopicId"] = new JsonObject { ["type"] = "string" },
        }));

        arr.Add(BuildTool("read_artifact_text", "Read paginated extracted text chunks from an in-scope PDF/slide/document.", new JsonObject
        {
            ["attachmentId"] = new JsonObject { ["type"] = "string" },
            ["startChunk"] = new JsonObject { ["type"] = "integer" },
            ["maxChunks"] = new JsonObject { ["type"] = "integer" },
        }, ["attachmentId"]));

        arr.Add(BuildTool("query_chat_ics", "Query events from an .ics file attached to this session thread.", new JsonObject
        {
            ["attachmentId"] = new JsonObject { ["type"] = "string" },
            ["query"] = new JsonObject { ["type"] = "string" },
            ["startDate"] = new JsonObject { ["type"] = "string" },
            ["endDate"] = new JsonObject { ["type"] = "string" },
            ["limit"] = new JsonObject { ["type"] = "integer" },
        }, ["attachmentId"]));

        arr.Add(BuildTool("read_chat_attachment", "Read text from a document attached directly to this session thread.", new JsonObject
        {
            ["attachmentId"] = new JsonObject { ["type"] = "string" },
            ["query"] = new JsonObject { ["type"] = "string" },
            ["offset"] = new JsonObject { ["type"] = "integer" },
            ["maxChars"] = new JsonObject { ["type"] = "integer" },
        }, ["attachmentId"]));

        if (enableWebSearch && scope.AllowWebSearch)
        {
            arr.Add(BuildTool("web_search", "Search the web for references or explanations.", new JsonObject
            {
                ["query"] = new JsonObject { ["type"] = "string" },
                ["maxResults"] = new JsonObject { ["type"] = "integer" },
            }, ["query"]));

            arr.Add(BuildTool("fetch_url", "Fetch and read a public http(s) web page or document URL.", new JsonObject
            {
                ["url"] = new JsonObject { ["type"] = "string" },
                ["maxChars"] = new JsonObject { ["type"] = "integer" },
            }, ["url"]));
        }

        if (session.Stage is LearnConstants.StageDiagnostic or LearnConstants.StagePlanning or LearnConstants.StageTeaching)
        {
            arr.Add(BuildTool(
                "query_knowledge_graph",
                "Query the learner's personal knowledge graph: mastery of known concepts, missing prerequisites, or high-mastery cross-domain analogies (use mode='analogies' before explaining a tough concept).",
                new JsonObject
                {
                    ["topic"] = new JsonObject { ["type"] = "string" },
                    ["mode"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("analogies", "prerequisites", "mastery") },
                    ["currentDomain"] = new JsonObject { ["type"] = "string" },
                    ["maxResults"] = new JsonObject { ["type"] = "integer" },
                },
                ["topic"]));
        }

        // Stage-filtered Learn tools
        switch (session.Stage)
        {
            case LearnConstants.StageIntake:
                arr.Add(BuildTool(
                    "set_learn_profile",
                    "Set the learner's goal profile and advance from intake to diagnostic (for recall) or planning (for deepen/non-recall).",
                    new JsonObject
                    {
                        ["goalKind"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("recall", "deepen", "custom") },
                        ["goalDescription"] = new JsonObject { ["type"] = "string" },
                        ["examFormat"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("mcq", "detailed_answer"), ["description"] = "Required for recall; ignored for deepen." },
                        ["targetMasteryPercent"] = new JsonObject { ["type"] = "integer", ["description"] = "Target mastery % (1-100) for recall goals; ignored for deepen." },
                    },
                    ["goalKind"]));
                break;

            case LearnConstants.StageDiagnostic:
                if (string.Equals(session.ExamFormat, LearnConstants.ExamFormatMcq, StringComparison.Ordinal))
                {
                    arr.Add(BuildCreateLearnQuizTool("diagnostic"));
                }

                arr.Add(BuildTool(
                    "record_diagnostic_summary",
                    "Record baseline knowledge & gaps from the diagnostic and advance to the planning stage.",
                    new JsonObject
                    {
                        ["summary"] = new JsonObject { ["type"] = "string" },
                    },
                    ["summary"]));
                break;

            case LearnConstants.StagePlanning:
                arr.Add(BuildSaveStudyPlanTool());
                break;

            case LearnConstants.StageTeaching:
                if (!session.Pages.Any(p => !string.IsNullOrWhiteSpace(p.MarkdownContent)))
                {
                    arr.Add(BuildSaveStudyPlanTool());
                }

                arr.Add(BuildTool(
                    "publish_textbook_page",
                    "Publish or update the Markdown textbook content for a study plan page (renders in the left Split-View pane).",
                    new JsonObject
                    {
                        ["pageIndex"] = new JsonObject { ["type"] = "integer" },
                        ["markdownContent"] = new JsonObject { ["type"] = "string" },
                        ["readAloudScript"] = new JsonObject { ["type"] = "string", ["description"] = "Natural spoken narration script for Read Aloud (plain English math, verbal descriptions of images/plots/diagrams, zero Markdown syntax)." },
                        ["checkInPrompt"] = new JsonObject { ["type"] = "string" },
                        ["analogyConceptIds"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                    },
                    ["pageIndex", "markdownContent"]));

                arr.Add(BuildUpdateStudyPlanTool());

                arr.Add(BuildTool(
                    "complete_teaching_phase",
                    "Complete the teaching phase once pages are covered and transition to verifying (or completed if skipping verification on non-recall sessions).",
                    new JsonObject
                    {
                        ["skipVerification"] = new JsonObject { ["type"] = "boolean" },
                    }));

                if (enablePlotRunner)
                {
                    arr.Add(BuildTool(
                        "render_plot",
                        "Execute a sandboxed Matplotlib Python script to render a quantitative SVG or PNG plot for a textbook page.",
                        new JsonObject
                        {
                            ["code"] = new JsonObject { ["type"] = "string" },
                            ["title"] = new JsonObject { ["type"] = "string" },
                            ["format"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("svg", "png") },
                            ["widthInches"] = new JsonObject { ["type"] = "number" },
                            ["heightInches"] = new JsonObject { ["type"] = "number" },
                        },
                        ["code"]));
                }

                arr.Add(BuildTool(
                    "create_explainer",
                    "Save a standalone interactive HTML explainer linked to this Learn session or an in-scope lecture/topic.",
                    new JsonObject
                    {
                        ["title"] = new JsonObject { ["type"] = "string" },
                        ["description"] = new JsonObject { ["type"] = "string" },
                        ["courseId"] = new JsonObject { ["type"] = "string" },
                        ["universityActivityItemId"] = new JsonObject { ["type"] = "string" },
                        ["learningCurriculumId"] = new JsonObject { ["type"] = "string" },
                        ["learningTopicId"] = new JsonObject { ["type"] = "string" },
                        ["html"] = new JsonObject { ["type"] = "string" },
                    },
                    ["title", "html"]));
                break;

            case LearnConstants.StageVerifying:
                arr.Add(BuildCreateLearnQuizTool("verification"));
                arr.Add(BuildSaveReferenceNoteTool());
                arr.Add(BuildTool(
                    "complete_learn_session",
                    "Finalize the Learn session, update mastery & spaced review, and mark stage as completed.",
                    new JsonObject
                    {
                        ["summary"] = new JsonObject { ["type"] = "string" },
                        ["masteredTargetRefs"] = BuildTargetSourceRefsArraySchema(),
                    }));
                break;

            case LearnConstants.StageCompleted:
                arr.Add(BuildSaveReferenceNoteTool());
                arr.Add(BuildCreateLearnQuizTool("practice"));
                break;
        }

        return arr;
    }

    public async Task<LearnToolExecutionResult> ExecuteLearnToolAsync(
        ClaimsPrincipal principal,
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        string toolName,
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(scope);
        ArgumentNullException.ThrowIfNull(citations);
        ArgumentNullException.ThrowIfNull(writeEventAsync);

        return toolName switch
        {
            "set_learn_profile" => await ExecuteSetLearnProfileAsync(userId, session, root, writeEventAsync, ct),
            "create_learn_quiz" => await ExecuteCreateLearnQuizAsync(principal, userId, session, scope, root, writeEventAsync, ct),
            "record_diagnostic_summary" => await ExecuteRecordDiagnosticSummaryAsync(userId, session, root, writeEventAsync, ct),
            "save_study_plan" => await ExecuteSaveStudyPlanAsync(userId, session, scope, root, writeEventAsync, ct),
            "update_study_plan" => await ExecuteUpdateStudyPlanAsync(userId, session, scope, root, writeEventAsync, ct),
            "publish_textbook_page" => await ExecutePublishTextbookPageAsync(userId, session, scope, root, citations, writeEventAsync, ct),
            "complete_teaching_phase" => await ExecuteCompleteTeachingPhaseAsync(userId, session, scope, root, writeEventAsync, ct),
            "save_reference_note" => await ExecuteSaveReferenceNoteAsync(principal, userId, session, scope, root, citations, writeEventAsync, ct),
            "complete_learn_session" => await ExecuteCompleteLearnSessionAsync(userId, session, scope, root, writeEventAsync, ct),
            "query_knowledge_graph" => await ExecuteQueryKnowledgeGraphAsync(principal, userId, root, ct),
            _ => new LearnToolExecutionResult(ErrorJson($"Unknown Learn tool: {toolName}")),
        };
    }

    private async Task<LearnToolExecutionResult> ExecuteQueryKnowledgeGraphAsync(
        ClaimsPrincipal principal,
        Guid userId,
        JsonElement root,
        CancellationToken ct)
    {
        var topic = GetOptionalString(root, "topic")?.Trim() ?? string.Empty;
        if (topic.Length == 0)
        {
            return new LearnToolExecutionResult(ErrorJson("topic is required."));
        }

        var mode = GetOptionalString(root, "mode")?.Trim().ToLowerInvariant() ?? "mastery";
        var currentDomain = GetOptionalString(root, "currentDomain")?.Trim();
        var maxResults = GetNullableInt(root, "maxResults") ?? 8;

        var result = await graphService.QueryGraphAsync(
            principal,
            enforceAgentPrivacy: false,
            topic,
            mode,
            currentDomain,
            maxResults,
            ct);

        return result.IsSuccess
            ? new LearnToolExecutionResult(JsonSerializer.Serialize(result.Value, JsonOptions))
            : new LearnToolExecutionResult(ErrorJson(result.Error ?? "Knowledge graph query failed."));
    }

    private async Task<LearnToolExecutionResult> ExecuteSetLearnProfileAsync(
        Guid userId,
        LearnSession session,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!string.Equals(session.Stage, LearnConstants.StageIntake, StringComparison.Ordinal))
        {
            return new LearnToolExecutionResult(ErrorJson($"set_learn_profile is only allowed in the 'intake' stage (current stage: '{session.Stage}')."));
        }

        var rawGoal = GetOptionalString(root, "goalKind")?.Trim().ToLowerInvariant() ?? string.Empty;
        if (!LearnConstants.ValidGoalKinds.Contains(rawGoal))
        {
            return new LearnToolExecutionResult(ErrorJson("goalKind must be 'recall', 'deepen', or 'custom'."));
        }

        var goalDescription = TrimOrNull(GetOptionalString(root, "goalDescription"), 1000);
        var rawExamFormat = GetOptionalString(root, "examFormat")?.Trim().ToLowerInvariant();
        var rawTarget = GetNullableInt(root, "targetMasteryPercent");

        if (rawGoal == LearnConstants.GoalRecall)
        {
            var examFormat = string.IsNullOrWhiteSpace(rawExamFormat)
                ? LearnConstants.ExamFormatMcq
                : rawExamFormat;
            if (!LearnConstants.ValidExamFormats.Contains(examFormat))
            {
                return new LearnToolExecutionResult(ErrorJson("examFormat must be 'mcq' or 'detailed_answer' for recall sessions."));
            }

            var targetPercent = Math.Clamp(rawTarget ?? LearningConstants.DefaultTargetMasteryPercent, 1, 100);
            session.GoalKind = LearnConstants.GoalRecall;
            session.GoalDescription = goalDescription;
            session.ExamFormat = examFormat;
            session.TargetMasteryPercent = targetPercent;
            session.Stage = LearnConstants.StageDiagnostic;
        }
        else if (rawGoal == LearnConstants.GoalDeepen)
        {
            // Never force recall diagnostics or memorization targets on deepen sessions
            session.GoalKind = LearnConstants.GoalDeepen;
            session.GoalDescription = goalDescription;
            session.ExamFormat = null;
            session.TargetMasteryPercent = null;
            session.Stage = LearnConstants.StagePlanning;
        }
        else
        {
            // Custom goal: enter diagnostic only if user explicitly requested an examFormat
            string? examFormat = null;
            if (!string.IsNullOrWhiteSpace(rawExamFormat))
            {
                if (!LearnConstants.ValidExamFormats.Contains(rawExamFormat))
                {
                    return new LearnToolExecutionResult(ErrorJson("examFormat must be 'mcq' or 'detailed_answer'."));
                }

                examFormat = rawExamFormat;
            }

            session.GoalKind = LearnConstants.GoalCustom;
            session.GoalDescription = goalDescription;
            session.ExamFormat = examFormat;
            session.TargetMasteryPercent = examFormat is not null && rawTarget.HasValue
                ? Math.Clamp(rawTarget.Value, 1, 100)
                : null;
            session.Stage = examFormat is not null ? LearnConstants.StageDiagnostic : LearnConstants.StagePlanning;
        }

        session.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new
            {
                ok = true,
                stage = session.Stage,
                goalKind = session.GoalKind,
                examFormat = session.ExamFormat,
                targetMasteryPercent = session.TargetMasteryPercent,
            }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task<LearnToolExecutionResult> ExecuteCreateLearnQuizAsync(
        ClaimsPrincipal principal,
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (session.Stage is not (LearnConstants.StageDiagnostic or LearnConstants.StageVerifying or LearnConstants.StageCompleted))
        {
            return new LearnToolExecutionResult(
                ErrorJson($"create_learn_quiz is not allowed during the '{session.Stage}' stage. It can only be called in diagnostic, verifying, or completed stages."));
        }

        if (session.Stage == LearnConstants.StageDiagnostic)
        {
            if (string.Equals(session.GoalKind, LearnConstants.GoalDeepen, StringComparison.Ordinal)
                || !string.Equals(session.ExamFormat, LearnConstants.ExamFormatMcq, StringComparison.Ordinal))
            {
                return new LearnToolExecutionResult(
                    ErrorJson("Diagnostic MCQ quizzes are only allowed for recall/custom sessions configured with examFormat='mcq'."));
            }
        }

        if (!root.TryGetProperty("questions", out var questionsEl) || questionsEl.ValueKind != JsonValueKind.Array)
        {
            return new LearnToolExecutionResult(ErrorJson("questions array is required."));
        }

        var questions = new List<QuizQuestionDto>();
        var qIndex = 0;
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
                        var val = c.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(val)) concepts.Add(val);
                    }
                }
            }

            var targetKind = GetOptionalString(qEl, "targetKind");
            var targetId = GetOptionalGuid(qEl, "targetId");
            if (!string.IsNullOrWhiteSpace(targetKind) && targetId.HasValue)
            {
                if (!scope.IsTargetRefAllowed(targetKind, targetId.Value))
                {
                    return new LearnToolExecutionResult(
                        ErrorJson($"Access denied: Question #{qIndex} target ({targetKind}:{targetId}) is outside this Learn session's scope."));
                }
            }

            questions.Add(new QuizQuestionDto(
                GetOptionalString(qEl, "prompt") ?? string.Empty,
                opts,
                GetOptionalInt(qEl, "correctIndex", -1),
                GetOptionalString(qEl, "explanation") ?? string.Empty,
                GetOptionalString(qEl, "sourceReference"),
                concepts,
                targetKind,
                targetId));
        }

        var purpose = session.Stage switch
        {
            LearnConstants.StageDiagnostic => "diagnostic",
            LearnConstants.StageVerifying => "verification",
            _ => "practice",
        };

        var (singleCourseId, singleItemId, singleCurrId, singleTopicId) = ResolveSingleQuizParentFromScope(session);

        var createResult = await writeService.CreateQuizAsync(
            principal,
            enforceAgentRules: false,
            courseId: singleCourseId,
            universityActivityItemId: singleItemId,
            title: GetOptionalString(root, "title"),
            description: GetOptionalString(root, "description"),
            questions: questions,
            ct: ct,
            learningCurriculumId: singleCurrId,
            learningTopicId: singleTopicId,
            learnSessionId: session.Id,
            purpose: purpose);

        if (!createResult.IsSuccess || createResult.Value is null)
        {
            return new LearnToolExecutionResult(ErrorJson(createResult.Error ?? "Failed to create Learn quiz."));
        }

        var quiz = createResult.Value;
        var now = _timeProvider.GetUtcNow();
        if (purpose == "diagnostic")
        {
            session.DiagnosticQuizId = quiz.Id;
        }
        else if (purpose == "verification")
        {
            session.VerificationQuizId = quiz.Id;
        }

        session.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await writeEventAsync(new
        {
            type = "learn_quiz_ready",
            quizId = quiz.Id,
            purpose,
            title = quiz.Title,
        });
        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);

        var pauseAfterTurn = session.Stage is LearnConstants.StageDiagnostic or LearnConstants.StageVerifying;
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new
            {
                ok = true,
                quizId = quiz.Id,
                purpose,
                title = quiz.Title,
                questionCount = quiz.QuestionCount,
            }, JsonOptions),
            PauseAfterTurn: pauseAfterTurn,
            RefreshPromptAndTools: false);
    }

    private async Task<LearnToolExecutionResult> ExecuteRecordDiagnosticSummaryAsync(
        Guid userId,
        LearnSession session,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!string.Equals(session.Stage, LearnConstants.StageDiagnostic, StringComparison.Ordinal))
        {
            return new LearnToolExecutionResult(ErrorJson($"record_diagnostic_summary is only allowed in the 'diagnostic' stage (current stage: '{session.Stage}')."));
        }

        var summary = TrimOrNull(GetOptionalString(root, "summary"), MaxDiagnosticSummaryChars);
        if (string.IsNullOrWhiteSpace(summary))
        {
            return new LearnToolExecutionResult(ErrorJson("Diagnostic summary is required."));
        }

        if (string.Equals(session.ExamFormat, LearnConstants.ExamFormatMcq, StringComparison.Ordinal)
            && session.DiagnosticQuizId.HasValue)
        {
            var hasAttempt = await db.QuizAttempts
                .AsNoTracking()
                .AnyAsync(a => a.UserId == userId && a.QuizId == session.DiagnosticQuizId.Value, ct);
            if (!hasAttempt)
            {
                return new LearnToolExecutionResult(ErrorJson("Wait for the learner to submit the diagnostic quiz before recording the diagnostic summary."));
            }
        }

        session.DiagnosticSummary = summary;
        session.Stage = LearnConstants.StagePlanning;
        session.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new { ok = true, stage = session.Stage, diagnosticSummary = session.DiagnosticSummary }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task<LearnToolExecutionResult> ExecuteSaveStudyPlanAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var hasPublishedPages = session.Pages.Any(p => !string.IsNullOrWhiteSpace(p.MarkdownContent));
        var canSavePlan = string.Equals(session.Stage, LearnConstants.StagePlanning, StringComparison.Ordinal)
            || (string.Equals(session.Stage, LearnConstants.StageTeaching, StringComparison.Ordinal) && !hasPublishedPages);

        if (!canSavePlan)
        {
            return new LearnToolExecutionResult(ErrorJson($"save_study_plan is only allowed in 'planning' (or before any page is published). Current stage: '{session.Stage}'."));
        }

        if (!root.TryGetProperty("pages", out var pagesEl) || pagesEl.ValueKind != JsonValueKind.Array)
        {
            return new LearnToolExecutionResult(ErrorJson("pages array is required."));
        }

        var parsedPages = new List<ParsedPlanPage>();
        foreach (var pEl in pagesEl.EnumerateArray())
        {
            if (pEl.ValueKind != JsonValueKind.Object)
            {
                return new LearnToolExecutionResult(ErrorJson("Each study plan page must be an object."));
            }

            if (!TryParsePlanPage(pEl, scope, out var parsed, out var parseErr))
            {
                return new LearnToolExecutionResult(ErrorJson(parseErr!));
            }

            parsedPages.Add(parsed!);
        }

        if (parsedPages.Count == 0 || parsedPages.Count > MaxPlanPages)
        {
            return new LearnToolExecutionResult(ErrorJson($"Study plan must contain between 1 and {MaxPlanPages} pages."));
        }

        var prereqGraph = parsedPages
            .Select((p, idx) => (Index: idx, Prereqs: p.PrerequisitePageIndices))
            .ToList();
        var graphError = ValidatePrerequisiteGraph(prereqGraph);
        if (graphError is not null)
        {
            return new LearnToolExecutionResult(ErrorJson(graphError));
        }

        var now = _timeProvider.GetUtcNow();
        if (session.Pages.Count > 0)
        {
            db.LearnPages.RemoveRange(session.Pages);
            session.Pages.Clear();
            await db.SaveChangesAsync(ct);
        }

        for (var i = 0; i < parsedPages.Count; i++)
        {
            var p = parsedPages[i];
            var entity = new LearnPage
            {
                Id = Guid.NewGuid(),
                LearnSessionId = session.Id,
                PageIndex = i,
                Title = p.Title,
                Objective = p.Objective,
                PrerequisitePageIndicesJson = JsonSerializer.Serialize(p.PrerequisitePageIndices, JsonOptions),
                TargetSourceRefsJson = JsonSerializer.Serialize(p.TargetSourceRefs, JsonOptions),
                Status = i == 0 ? LearnConstants.PageStatusActive : LearnConstants.PageStatusPending,
                UpdatedAt = now,
            };
            session.Pages.Add(entity);
            db.LearnPages.Add(entity);
        }

        var optionalTitle = TrimOrNull(GetOptionalString(root, "title"), 200);
        if (!string.IsNullOrWhiteSpace(optionalTitle))
        {
            session.Title = optionalTitle;
            var thread = await db.ChatThreads.FirstOrDefaultAsync(t => t.Id == session.ChatThreadId && t.UserId == userId, ct);
            if (thread is not null)
            {
                thread.Title = optionalTitle.Length <= 160 ? optionalTitle : optionalTitle[..159].TrimEnd() + "…";
            }
        }

        session.CurrentPageIndex = 0;
        session.Stage = LearnConstants.StageTeaching;
        session.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new
            {
                ok = true,
                stage = session.Stage,
                pageCount = session.Pages.Count,
                currentPageIndex = session.CurrentPageIndex,
            }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task<LearnToolExecutionResult> ExecuteUpdateStudyPlanAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (session.Stage is not (LearnConstants.StagePlanning or LearnConstants.StageTeaching))
        {
            return new LearnToolExecutionResult(ErrorJson($"update_study_plan is only allowed in 'planning' or 'teaching' stages (current stage: '{session.Stage}')."));
        }

        var existingOrdered = session.Pages.OrderBy(p => p.PageIndex).ToList();
        var working = existingOrdered.Select(p => new
        {
            Entity = p,
            Title = p.Title,
            Objective = p.Objective,
            Prereqs = DeserializeList<int>(p.PrerequisitePageIndicesJson),
            Refs = DeserializeList<LearnTargetRefDto>(p.TargetSourceRefsJson),
            IsNew = false,
        }).ToList();

        if (root.TryGetProperty("updatePages", out var updEl) && updEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in updEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object) continue;
                var idx = GetNullableInt(item, "pageIndex");
                if (!idx.HasValue || idx.Value < 0 || idx.Value >= existingOrdered.Count)
                {
                    return new LearnToolExecutionResult(ErrorJson($"updatePages pageIndex {idx} is out of range."));
                }

                var cur = working[idx.Value];
                var nextTitle = TrimOrNull(GetOptionalString(item, "title"), 200) ?? cur.Title;
                var nextObj = TrimOrNull(GetOptionalString(item, "objective"), 2000) ?? cur.Objective;

                var nextPrereqs = cur.Prereqs;
                if (item.TryGetProperty("prerequisitePageIndices", out _))
                {
                    if (!TryParseIntArray(item, "prerequisitePageIndices", out var parsedPrereqs, out var err))
                    {
                        return new LearnToolExecutionResult(ErrorJson(err!));
                    }

                    nextPrereqs = parsedPrereqs;
                }

                var nextRefs = cur.Refs;
                if (item.TryGetProperty("targetSourceRefs", out _))
                {
                    if (!TryParseTargetRefs(item, scope, out var parsedRefs, out var err))
                    {
                        return new LearnToolExecutionResult(ErrorJson(err!));
                    }

                    nextRefs = parsedRefs;
                }

                working[idx.Value] = cur with
                {
                    Title = nextTitle,
                    Objective = nextObj,
                    Prereqs = nextPrereqs,
                    Refs = nextRefs,
                };
            }
        }

        if (root.TryGetProperty("addPages", out var addEl) && addEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in addEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object)
                {
                    return new LearnToolExecutionResult(ErrorJson("Each addPages entry must be an object."));
                }

                if (!TryParsePlanPage(item, scope, out var parsed, out var err))
                {
                    return new LearnToolExecutionResult(ErrorJson(err!));
                }

                var newEntity = new LearnPage
                {
                    Id = Guid.NewGuid(),
                    LearnSessionId = session.Id,
                    PageIndex = working.Count,
                    Title = parsed!.Title,
                    Objective = parsed.Objective,
                    PrerequisitePageIndicesJson = JsonSerializer.Serialize(parsed.PrerequisitePageIndices, JsonOptions),
                    TargetSourceRefsJson = JsonSerializer.Serialize(parsed.TargetSourceRefs, JsonOptions),
                    Status = LearnConstants.PageStatusPending,
                    UpdatedAt = _timeProvider.GetUtcNow(),
                };

                working.Add(new
                {
                    Entity = newEntity,
                    parsed.Title,
                    parsed.Objective,
                    Prereqs = parsed.PrerequisitePageIndices,
                    Refs = parsed.TargetSourceRefs,
                    IsNew = true,
                });
            }
        }

        if (working.Count > MaxPlanPages)
        {
            return new LearnToolExecutionResult(ErrorJson($"Study plan cannot exceed {MaxPlanPages} pages."));
        }

        var graphError = ValidatePrerequisiteGraph(working.Select((w, i) => (i, w.Prereqs)).ToList());
        if (graphError is not null)
        {
            return new LearnToolExecutionResult(ErrorJson(graphError));
        }

        var now = _timeProvider.GetUtcNow();
        foreach (var item in working)
        {
            item.Entity.Title = item.Title;
            item.Entity.Objective = item.Objective;
            item.Entity.PrerequisitePageIndicesJson = JsonSerializer.Serialize(item.Prereqs, JsonOptions);
            item.Entity.TargetSourceRefsJson = JsonSerializer.Serialize(item.Refs, JsonOptions);
            item.Entity.UpdatedAt = now;
            if (item.IsNew)
            {
                session.Pages.Add(item.Entity);
                db.LearnPages.Add(item.Entity);
            }
        }

        session.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new { ok = true, pageCount = session.Pages.Count }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task<LearnToolExecutionResult> ExecutePublishTextbookPageAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!string.Equals(session.Stage, LearnConstants.StageTeaching, StringComparison.Ordinal))
        {
            return new LearnToolExecutionResult(ErrorJson($"publish_textbook_page is only allowed in the 'teaching' stage (current stage: '{session.Stage}')."));
        }

        var pageIndex = GetNullableInt(root, "pageIndex");
        if (!pageIndex.HasValue)
        {
            return new LearnToolExecutionResult(ErrorJson("pageIndex is required."));
        }

        var targetPage = session.Pages.FirstOrDefault(p => p.PageIndex == pageIndex.Value);
        if (targetPage is null)
        {
            return new LearnToolExecutionResult(ErrorJson($"Study plan pageIndex {pageIndex.Value} does not exist."));
        }

        var rawMarkdown = GetOptionalString(root, "markdownContent")?.Trim() ?? string.Empty;
        if (rawMarkdown.Length == 0 || rawMarkdown.Length > MaxPageMarkdownChars)
        {
            return new LearnToolExecutionResult(ErrorJson($"markdownContent must be 1–{MaxPageMarkdownChars} characters."));
        }

        var markdown = await SanitizeMarkdownAndCitationsAsync(userId, scope, rawMarkdown, citations, ct);
        var readAloudScript = TrimOrNull(GetOptionalString(root, "readAloudScript"), MaxPageMarkdownChars);
        var checkIn = TrimOrNull(GetOptionalString(root, "checkInPrompt"), 1000);
        var analogyIds = new List<Guid>();
        if (root.TryGetProperty("analogyConceptIds", out var analogyEl) && analogyEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in analogyEl.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String && Guid.TryParse(item.GetString(), out var g))
                {
                    analogyIds.Add(g);
                }
            }
        }

        if (analogyIds.Count > 0)
        {
            var ownedIds = await db.KnowledgeConcepts
                .AsNoTracking()
                .Where(c => c.UserId == userId && analogyIds.Contains(c.Id))
                .Select(c => c.Id)
                .ToListAsync(ct);
            analogyIds = analogyIds.Where(ownedIds.Contains).ToList();
        }

        var now = _timeProvider.GetUtcNow();
        foreach (var p in session.Pages)
        {
            if (p.PageIndex != targetPage.PageIndex
                && p.Status == LearnConstants.PageStatusActive
                && !string.IsNullOrWhiteSpace(p.MarkdownContent))
            {
                p.Status = LearnConstants.PageStatusCompleted;
                p.UpdatedAt = now;
            }
        }

        targetPage.MarkdownContent = markdown;
        targetPage.ReadAloudScript = readAloudScript;
        targetPage.CheckInPrompt = checkIn;
        targetPage.AnalogyConceptIdsJson = JsonSerializer.Serialize(analogyIds.Distinct().ToList(), JsonOptions);
        targetPage.CitationsJson = JsonSerializer.Serialize(citations.Values.ToList(), JsonOptions);
        targetPage.Status = LearnConstants.PageStatusActive;
        targetPage.UpdatedAt = now;

        session.CurrentPageIndex = targetPage.PageIndex;
        session.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await EnqueueSessionExtractionAsync(userId, session, ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new
            {
                ok = true,
                pageIndex = targetPage.PageIndex,
                title = targetPage.Title,
                markdownLength = markdown.Length,
            }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task<string> SanitizeMarkdownAndCitationsAsync(
        Guid userId,
        LearnScopeFilter scope,
        string rawMarkdown,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        CancellationToken ct)
    {
        var normalized = LearnCitationSanitizer.NormalizeMarkdownLinks(rawMarkdown);
        var (referencedNoteIds, referencedArtifactIds) = LearnCitationSanitizer.ExtractReferencedAtriumIds(normalized);

        // Also validate any note citations already in the turn citation map so empty notes never leak through
        var allNoteIdsToCheck = new HashSet<Guid>(referencedNoteIds);
        foreach (var key in citations.Keys)
        {
            if (string.Equals(key.SourceType, "note", StringComparison.OrdinalIgnoreCase))
            {
                allNoteIdsToCheck.Add(key.Id);
            }
        }

        var validNoteIds = new HashSet<Guid>();
        Dictionary<Guid, bool>? effectiveFolderAccess = null;
        if (allNoteIdsToCheck.Count > 0 || referencedArtifactIds.Count > 0)
        {
            var folders = await db.NoteFolders
                .AsNoTracking()
                .Where(f => f.UserId == userId && f.DeletedAt == null)
                .ToListAsync(ct);
            effectiveFolderAccess = ComputeEffectiveFolderAccess(folders.ToDictionary(f => f.Id));
        }

        if (allNoteIdsToCheck.Count > 0)
        {
            var notes = await db.Notes
                .AsNoTracking()
                .Where(n => n.UserId == userId && n.DeletedAt == null && allNoteIdsToCheck.Contains(n.Id))
                .ToListAsync(ct);
            foreach (var n in notes)
            {
                if (!string.IsNullOrWhiteSpace(n.Content) && scope.IsNoteAllowed(n, effectiveFolderAccess))
                {
                    validNoteIds.Add(n.Id);
                }
            }

            // Prune any empty or invalid note citations from the turn citation map
            var staleNoteKeys = citations.Keys
                .Where(k => string.Equals(k.SourceType, "note", StringComparison.OrdinalIgnoreCase) && !validNoteIds.Contains(k.Id))
                .ToList();
            foreach (var key in staleNoteKeys)
            {
                citations.Remove(key);
            }
        }

        var validArtifactIds = new HashSet<Guid>();
        if (referencedArtifactIds.Count > 0)
        {
            var attachments = await db.Attachments
                .AsNoTracking()
                .Where(a => a.UserId == userId && a.DeletedAt == null && a.Kind == AttachmentKinds.Artifact && referencedArtifactIds.Contains(a.Id))
                .ToListAsync(ct);
            var linkedNoteIds = attachments
                .Where(a => a.NoteId.HasValue)
                .Select(a => a.NoteId!.Value)
                .Distinct()
                .ToList();
            var linkedNotes = linkedNoteIds.Count > 0
                ? await db.Notes
                    .AsNoTracking()
                    .Where(n => n.UserId == userId && linkedNoteIds.Contains(n.Id))
                    .ToDictionaryAsync(n => n.Id, ct)
                : new Dictionary<Guid, Note>();

            foreach (var a in attachments)
            {
                Note? linkedNote = a.NoteId.HasValue && linkedNotes.TryGetValue(a.NoteId.Value, out var ln) ? ln : null;
                if (scope.IsAttachmentAllowed(a, linkedNote, effectiveFolderAccess))
                {
                    validArtifactIds.Add(a.Id);
                }
            }
        }

        var sanitized = LearnCitationSanitizer.StripInvalidAtriumCitations(normalized, validNoteIds, validArtifactIds);

        // Record every verified web link / atrium://web citation used in the page
        foreach (var webCit in LearnCitationSanitizer.ExtractWebCitations(sanitized))
        {
            citations.TryAdd(("web", webCit.Id), webCit);
        }

        return sanitized;
    }

    private async Task<LearnToolExecutionResult> ExecuteCompleteTeachingPhaseAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (!string.Equals(session.Stage, LearnConstants.StageTeaching, StringComparison.Ordinal))
        {
            return new LearnToolExecutionResult(ErrorJson($"complete_teaching_phase is only allowed in the 'teaching' stage (current stage: '{session.Stage}')."));
        }

        var now = _timeProvider.GetUtcNow();
        foreach (var p in session.Pages)
        {
            if (!string.IsNullOrWhiteSpace(p.MarkdownContent))
            {
                p.Status = LearnConstants.PageStatusCompleted;
                p.UpdatedAt = now;
            }
        }

        var skipVerification = GetOptionalBool(root, "skipVerification", false);
        if (skipVerification && !string.Equals(session.GoalKind, LearnConstants.GoalRecall, StringComparison.Ordinal))
        {
            await ApplyPassiveMasteryForSessionAsync(userId, session, scope, [], ct);
            session.Stage = LearnConstants.StageCompleted;
        }
        else
        {
            session.Stage = LearnConstants.StageVerifying;
        }

        session.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new { ok = true, stage = session.Stage }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task<LearnToolExecutionResult> ExecuteSaveReferenceNoteAsync(
        ClaimsPrincipal principal,
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Dictionary<(string SourceType, Guid Id), ChatCitationDto> citations,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (session.Stage is not (LearnConstants.StageVerifying or LearnConstants.StageCompleted))
        {
            return new LearnToolExecutionResult(ErrorJson($"save_reference_note is only allowed in 'verifying' or 'completed' stages (current stage: '{session.Stage}')."));
        }

        var title = GetOptionalString(root, "title");
        var rawContent = GetOptionalString(root, "content");
        var readAloudScript = TrimOrNull(GetOptionalString(root, "readAloudScript"), MaxPageMarkdownChars);
        var folderId = GetOptionalGuid(root, "folderId");
        var courseId = GetOptionalGuid(root, "universityCourseId");
        var itemId = GetOptionalGuid(root, "universityActivityItemId");
        var curriculumId = GetOptionalGuid(root, "learningCurriculumId");
        var topicId = GetOptionalGuid(root, "learningTopicId");

        // Enforce selected Learn scope if explicit sources exist
        if (scope.HasExplicitSources)
        {
            if (itemId.HasValue && !scope.IsActivityItemAllowed(itemId.Value))
            {
                return new LearnToolExecutionResult(ErrorJson("Access denied: universityActivityItemId is outside this Learn session's scope."));
            }

            if (courseId.HasValue && !scope.IsCourseAllowed(courseId.Value) && !itemId.HasValue)
            {
                return new LearnToolExecutionResult(ErrorJson("Access denied: universityCourseId is outside this Learn session's scope."));
            }

            if (topicId.HasValue && !scope.IsTopicAllowed(topicId.Value))
            {
                return new LearnToolExecutionResult(ErrorJson("Access denied: learningTopicId is outside this Learn session's scope."));
            }

            if (curriculumId.HasValue && !scope.IsCurriculumAllowed(curriculumId.Value) && !topicId.HasValue)
            {
                return new LearnToolExecutionResult(ErrorJson("Access denied: learningCurriculumId is outside this Learn session's scope."));
            }
        }

        // Auto-attach to unambiguous single target from scope when caller omitted parent IDs
        if (!folderId.HasValue && !courseId.HasValue && !itemId.HasValue && !curriculumId.HasValue && !topicId.HasValue)
        {
            var rawScope = LearnSessionService.DeserializeScope(session.ScopeJson);
            var totalExplicit = rawScope.CourseIds.Count + rawScope.ActivityItemIds.Count + rawScope.CurriculumIds.Count + rawScope.TopicIds.Count;
            if (totalExplicit == 1)
            {
                if (rawScope.ActivityItemIds.Count == 1) itemId = rawScope.ActivityItemIds[0];
                else if (rawScope.TopicIds.Count == 1) topicId = rawScope.TopicIds[0];
                else if (rawScope.CourseIds.Count == 1) courseId = rawScope.CourseIds[0];
                else if (rawScope.CurriculumIds.Count == 1) curriculumId = rawScope.CurriculumIds[0];
            }
        }

        var content = rawContent is not null
            ? await SanitizeMarkdownAndCitationsAsync(userId, scope, rawContent, citations, ct)
            : null;

        var noteResult = await writeService.CreateNoteAsync(
            principal,
            enforceAgentRules: false,
            title: title,
            content: content,
            folderId: folderId,
            universityCourseId: courseId,
            universityActivityItemId: itemId,
            calendarEventId: null,
            occurrenceStartAt: null,
            dailyDate: null,
            ct: ct,
            learningCurriculumId: curriculumId,
            learningTopicId: topicId,
            readAloudScript: readAloudScript);

        if (!noteResult.IsSuccess || noteResult.Value is null)
        {
            return new LearnToolExecutionResult(ErrorJson(noteResult.Error ?? "Failed to save reference note."));
        }

        var saved = noteResult.Value;
        session.SavedReferenceNoteId = saved.Id;
        session.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        citations[("note", saved.Id)] = new ChatCitationDto("note", saved.Id, saved.Title, saved.LinkLabel, null);
        await writeEventAsync(new { type = "mutation", domain = "notes", id = saved.Id, title = saved.Title });
        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);

        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new
            {
                ok = true,
                noteId = saved.Id,
                title = saved.Title,
                linkLabel = saved.LinkLabel,
            }, JsonOptions));
    }

    private async Task<LearnToolExecutionResult> ExecuteCompleteLearnSessionAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        JsonElement root,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        if (session.Stage is not (LearnConstants.StageVerifying or LearnConstants.StageCompleted))
        {
            return new LearnToolExecutionResult(ErrorJson($"complete_learn_session is only allowed in the 'verifying' stage (current stage: '{session.Stage}')."));
        }

        var extraRefs = new List<LearnTargetRefDto>();
        if (root.TryGetProperty("masteredTargetRefs", out _))
        {
            if (!TryParseTargetRefs(root, scope, out extraRefs, out var err))
            {
                return new LearnToolExecutionResult(ErrorJson(err!));
            }
        }

        var now = _timeProvider.GetUtcNow();
        foreach (var p in session.Pages)
        {
            if (!string.IsNullOrWhiteSpace(p.MarkdownContent))
            {
                p.Status = LearnConstants.PageStatusCompleted;
                p.UpdatedAt = now;
            }
        }

        var hasVerificationAttempt = session.VerificationQuizId.HasValue
            && await db.QuizAttempts.AsNoTracking().AnyAsync(
                a => a.UserId == userId && a.QuizId == session.VerificationQuizId.Value,
                ct);

        if (!hasVerificationAttempt)
        {
            await ApplyPassiveMasteryForSessionAsync(userId, session, scope, extraRefs, ct);
        }

        session.Stage = LearnConstants.StageCompleted;
        session.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await EnqueueSessionExtractionAsync(userId, session, ct);

        await EmitLearnStateAsync(userId, session, writeEventAsync, ct);
        return new LearnToolExecutionResult(
            JsonSerializer.Serialize(new { ok = true, stage = session.Stage }, JsonOptions),
            PauseAfterTurn: false,
            RefreshPromptAndTools: true);
    }

    private async Task EnqueueSessionExtractionAsync(Guid userId, LearnSession session, CancellationToken ct)
    {
        var hash = ComputePagesHash(session);
        await graphService.EnqueueExtractionJobAsync(
            userId,
            KnowledgeGraphConstants.ExtractionSourceLearnSession,
            session.Id,
            hash,
            ct);
    }

    private static string ComputePagesHash(LearnSession session)
    {
        var sb = new StringBuilder();
        foreach (var page in session.Pages.OrderBy(p => p.PageIndex))
        {
            sb.Append(page.PageIndex).Append(':').Append(page.Title).Append(':').Append(page.MarkdownContent ?? string.Empty).Append('\n');
        }

        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(sb.ToString())));
    }

    private async Task ApplyPassiveMasteryForSessionAsync(
        Guid userId,
        LearnSession session,
        LearnScopeFilter scope,
        List<LearnTargetRefDto> extraRefs,
        CancellationToken ct)
    {
        var rawScope = LearnSessionService.DeserializeScope(session.ScopeJson);
        var targets = new List<(string TargetKind, Guid TargetId)>();

        foreach (var itemId in rawScope.ActivityItemIds)
        {
            targets.Add((LearningConstants.MasteryTargetUniItem, itemId));
        }

        foreach (var topicId in rawScope.TopicIds)
        {
            targets.Add((LearningConstants.MasteryTargetLearningTopic, topicId));
        }

        foreach (var page in session.Pages)
        {
            foreach (var r in DeserializeList<LearnTargetRefDto>(page.TargetSourceRefsJson))
            {
                if (scope.IsTargetRefAllowed(r.Kind, r.Id))
                {
                    targets.Add((r.Kind, r.Id));
                }
            }
        }

        foreach (var r in extraRefs)
        {
            if (scope.IsTargetRefAllowed(r.Kind, r.Id))
            {
                targets.Add((r.Kind, r.Id));
            }
        }

        await masteryService.RecordPassiveLearnCompletionAsync(userId, targets, ct);
    }

    private async Task EmitLearnStateAsync(
        Guid userId,
        LearnSession session,
        Func<object, Task> writeEventAsync,
        CancellationToken ct)
    {
        var detail = await sessionService.BuildDetailDtoAsync(userId, session, ct);
        await writeEventAsync(new { type = "learn_state", session = detail });
    }

    private static (Guid? CourseId, Guid? ActivityItemId, Guid? CurriculumId, Guid? TopicId) ResolveSingleQuizParentFromScope(LearnSession session)
    {
        var rawScope = LearnSessionService.DeserializeScope(session.ScopeJson);
        var total = rawScope.CourseIds.Count + rawScope.ActivityItemIds.Count + rawScope.CurriculumIds.Count + rawScope.TopicIds.Count;
        if (total != 1) return (null, null, null, null);

        if (rawScope.ActivityItemIds.Count == 1) return (null, rawScope.ActivityItemIds[0], null, null);
        if (rawScope.CourseIds.Count == 1) return (rawScope.CourseIds[0], null, null, null);
        if (rawScope.TopicIds.Count == 1) return (null, null, null, rawScope.TopicIds[0]);
        if (rawScope.CurriculumIds.Count == 1) return (null, null, rawScope.CurriculumIds[0], null);
        return (null, null, null, null);
    }

    private sealed record ParsedPlanPage(
        string Title,
        string Objective,
        List<int> PrerequisitePageIndices,
        List<LearnTargetRefDto> TargetSourceRefs);

    private static bool TryParsePlanPage(
        JsonElement el,
        LearnScopeFilter scope,
        out ParsedPlanPage? page,
        out string? error)
    {
        page = null;
        error = null;

        var title = TrimOrNull(GetOptionalString(el, "title"), 200);
        if (string.IsNullOrWhiteSpace(title))
        {
            error = "Each study plan page must have a non-empty title.";
            return false;
        }

        var objective = TrimOrNull(GetOptionalString(el, "objective"), 2000) ?? string.Empty;

        if (!TryParseIntArray(el, "prerequisitePageIndices", out var prereqs, out error)
            || !TryParseTargetRefs(el, scope, out var targetRefs, out error))
        {
            return false;
        }

        page = new ParsedPlanPage(title, objective, prereqs, targetRefs);
        return true;
    }

    private static bool TryParseIntArray(JsonElement root, string name, out List<int> values, out string? error)
    {
        values = [];
        error = null;
        if (!root.TryGetProperty(name, out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (el.ValueKind != JsonValueKind.Array)
        {
            error = $"'{name}' must be an array of integers.";
            return false;
        }

        foreach (var item in el.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Number || !item.TryGetInt32(out var num))
            {
                error = $"'{name}' must contain only integer page indices.";
                return false;
            }

            if (!values.Contains(num))
            {
                values.Add(num);
            }
        }

        return true;
    }

    private static bool TryParseTargetRefs(
        JsonElement root,
        LearnScopeFilter scope,
        out List<LearnTargetRefDto> refs,
        out string? error)
    {
        refs = [];
        error = null;
        if (!root.TryGetProperty("targetSourceRefs", out var el) || el.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (el.ValueKind != JsonValueKind.Array)
        {
            error = "'targetSourceRefs' must be an array.";
            return false;
        }

        foreach (var item in el.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                error = "Each targetSourceRefs entry must be an object.";
                return false;
            }

            var kind = GetOptionalString(item, "kind")?.Trim().ToLowerInvariant();
            var id = GetOptionalGuid(item, "id");
            if (kind is not (LearningConstants.MasteryTargetUniItem or LearningConstants.MasteryTargetLearningTopic) || !id.HasValue)
            {
                error = "Each targetSourceRefs entry requires kind ('uni_item' or 'learning_topic') and a valid GUID id.";
                return false;
            }

            if (!scope.IsTargetRefAllowed(kind, id.Value))
            {
                error = $"Access denied: targetSourceRef ({kind}:{id.Value}) is outside this Learn session's scope.";
                return false;
            }

            refs.Add(new LearnTargetRefDto(kind, id.Value));
        }

        return true;
    }

    private static string? ValidatePrerequisiteGraph(List<(int Index, List<int> Prereqs)> pages)
    {
        var count = pages.Count;
        foreach (var (idx, prereqs) in pages)
        {
            foreach (var p in prereqs)
            {
                if (p < 0 || p >= count)
                {
                    return $"Page {idx} references out-of-range prerequisitePageIndex {p} (valid: 0..{count - 1}).";
                }

                if (p == idx)
                {
                    return $"Study plan contains cyclic prerequisitePageIndices: page {idx} cannot depend on itself.";
                }
            }
        }

        // 0 = unvisited, 1 = visiting, 2 = visited
        var state = new int[count];
        for (var i = 0; i < count; i++)
        {
            if (state[i] == 0 && HasCycle(i, pages, state))
            {
                return "Study plan contains cyclic prerequisitePageIndices. Prerequisites must form an acyclic DAG.";
            }
        }

        return null;
    }

    private static bool HasCycle(int node, List<(int Index, List<int> Prereqs)> pages, int[] state)
    {
        state[node] = 1;
        foreach (var dep in pages[node].Prereqs)
        {
            if (state[dep] == 1) return true;
            if (state[dep] == 0 && HasCycle(dep, pages, state)) return true;
        }

        state[node] = 2;
        return false;
    }

    private static JsonObject BuildCreateLearnQuizTool(string purposeHint)
    {
        return BuildTool(
            "create_learn_quiz",
            $"Create an interactive MCQ {purposeHint} quiz for this Learn session (opens directly in the QuizPlayerModal).",
            new JsonObject
            {
                ["title"] = new JsonObject { ["type"] = "string" },
                ["description"] = new JsonObject { ["type"] = "string" },
                ["questions"] = new JsonObject
                {
                    ["type"] = "array",
                    ["items"] = new JsonObject
                    {
                        ["type"] = "object",
                        ["properties"] = new JsonObject
                        {
                            ["prompt"] = new JsonObject { ["type"] = "string" },
                            ["options"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                            ["correctIndex"] = new JsonObject { ["type"] = "integer" },
                            ["explanation"] = new JsonObject { ["type"] = "string" },
                            ["sourceReference"] = new JsonObject { ["type"] = "string" },
                            ["concepts"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "string" } },
                            ["targetKind"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("uni_item", "learning_topic") },
                            ["targetId"] = new JsonObject { ["type"] = "string" },
                        },
                        ["required"] = new JsonArray("prompt", "options", "correctIndex", "explanation"),
                    },
                },
            },
            ["title", "questions"]);
    }

    private static JsonObject BuildSaveStudyPlanTool() => BuildTool(
        "save_study_plan",
        "Save an ordered study plan of pages (with acyclic prerequisitePageIndices) and transition to the teaching stage.",
        new JsonObject
        {
            ["title"] = new JsonObject { ["type"] = "string", ["description"] = "Optional refined session title." },
            ["pages"] = new JsonObject
            {
                ["type"] = "array",
                ["items"] = new JsonObject
                {
                    ["type"] = "object",
                    ["properties"] = new JsonObject
                    {
                        ["title"] = new JsonObject { ["type"] = "string" },
                        ["objective"] = new JsonObject { ["type"] = "string" },
                        ["prerequisitePageIndices"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "integer" } },
                        ["targetSourceRefs"] = BuildTargetSourceRefsArraySchema(),
                    },
                    ["required"] = new JsonArray("title", "objective"),
                },
            },
        },
        ["pages"]);

    private static JsonObject BuildUpdateStudyPlanTool() => BuildTool(
        "update_study_plan",
        "Adapt the study plan mid-session by appending remedial pages or updating unpublished pages without wiping published textbook content.",
        new JsonObject
        {
            ["addPages"] = new JsonObject
            {
                ["type"] = "array",
                ["items"] = new JsonObject
                {
                    ["type"] = "object",
                    ["properties"] = new JsonObject
                    {
                        ["title"] = new JsonObject { ["type"] = "string" },
                        ["objective"] = new JsonObject { ["type"] = "string" },
                        ["prerequisitePageIndices"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "integer" } },
                        ["targetSourceRefs"] = BuildTargetSourceRefsArraySchema(),
                    },
                    ["required"] = new JsonArray("title", "objective"),
                },
            },
            ["updatePages"] = new JsonObject
            {
                ["type"] = "array",
                ["items"] = new JsonObject
                {
                    ["type"] = "object",
                    ["properties"] = new JsonObject
                    {
                        ["pageIndex"] = new JsonObject { ["type"] = "integer" },
                        ["title"] = new JsonObject { ["type"] = "string" },
                        ["objective"] = new JsonObject { ["type"] = "string" },
                        ["prerequisitePageIndices"] = new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["type"] = "integer" } },
                        ["targetSourceRefs"] = BuildTargetSourceRefsArraySchema(),
                    },
                    ["required"] = new JsonArray("pageIndex"),
                },
            },
        });

    private static JsonObject BuildSaveReferenceNoteTool() => BuildTool(
        "save_reference_note",
        "Export a polished Markdown Reference Note linked to the in-scope lecture/course, learning topic/curriculum, or a folder.",
        new JsonObject
        {
            ["title"] = new JsonObject { ["type"] = "string" },
            ["content"] = new JsonObject { ["type"] = "string" },
            ["readAloudScript"] = new JsonObject { ["type"] = "string", ["description"] = "Natural spoken narration script for Read Aloud (plain English math, verbal descriptions of images/plots/diagrams, zero Markdown syntax)." },
            ["universityCourseId"] = new JsonObject { ["type"] = "string" },
            ["universityActivityItemId"] = new JsonObject { ["type"] = "string" },
            ["learningCurriculumId"] = new JsonObject { ["type"] = "string" },
            ["learningTopicId"] = new JsonObject { ["type"] = "string" },
            ["folderId"] = new JsonObject { ["type"] = "string" },
        },
        ["title", "content"]);

    private static JsonObject BuildTargetSourceRefsArraySchema() => new()
    {
        ["type"] = "array",
        ["items"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["kind"] = new JsonObject { ["type"] = "string", ["enum"] = new JsonArray("uni_item", "learning_topic") },
                ["id"] = new JsonObject { ["type"] = "string" },
            },
            ["required"] = new JsonArray("kind", "id"),
        },
    };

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

    private static Dictionary<Guid, bool> ComputeEffectiveFolderAccess(Dictionary<Guid, NoteFolder> folderMap)
    {
        var result = new Dictionary<Guid, bool>(folderMap.Count);
        foreach (var folder in folderMap.Values)
        {
            var visited = new HashSet<Guid>();
            var readable = true;
            NoteFolder? cur = folder;
            while (cur is not null)
            {
                if (!cur.AllowAgentRead)
                {
                    readable = false;
                    break;
                }

                if (!cur.ParentFolderId.HasValue || !visited.Add(cur.Id)) break;
                folderMap.TryGetValue(cur.ParentFolderId.Value, out cur);
            }

            result[folder.Id] = readable;
        }

        return result;
    }

    private static List<T> DeserializeList<T>(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            return JsonSerializer.Deserialize<List<T>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static string ErrorJson(string message) =>
        JsonSerializer.Serialize(new { error = message }, JsonOptions);

    private static string? TrimOrNull(string? value, int maxLen)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        return trimmed.Length <= maxLen ? trimmed : trimmed[..maxLen];
    }

    private static string? GetOptionalString(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String ? el.GetString() : null;

    private static Guid? GetOptionalGuid(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String && Guid.TryParse(el.GetString(), out var g)
            ? g
            : null;

    private static int GetOptionalInt(JsonElement root, string name, int fallback) =>
        root.TryGetProperty(name, out var el) && el.TryGetInt32(out var v) ? v : fallback;

    private static int? GetNullableInt(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.TryGetInt32(out var v) ? v : null;

    private static bool GetOptionalBool(JsonElement root, string name, bool fallback) =>
        root.TryGetProperty(name, out var el) && (el.ValueKind == JsonValueKind.True || el.ValueKind == JsonValueKind.False)
            ? el.GetBoolean()
            : fallback;
}
