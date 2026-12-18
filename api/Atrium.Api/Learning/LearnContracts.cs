using Atrium.Api.Chat;
using Atrium.Api.University;

namespace Atrium.Api.Learning;

public static class LearnConstants
{
    public const string StageIntake = "intake";
    public const string StageDiagnostic = "diagnostic";
    public const string StagePlanning = "planning";
    public const string StageTeaching = "teaching";
    public const string StageVerifying = "verifying";
    public const string StageCompleted = "completed";

    public const string GoalRecall = "recall";
    public const string GoalDeepen = "deepen";
    public const string GoalCustom = "custom";

    public const string ExamFormatMcq = "mcq";
    public const string ExamFormatDetailedAnswer = "detailed_answer";

    public const string PageStatusPending = "pending";
    public const string PageStatusActive = "active";
    public const string PageStatusCompleted = "completed";

    public const string EventQuizResult = "quiz_result";
    public const string EventStageTransition = "stage_transition";
    public const string EventSideQuestion = "side_question";
    public const string EventCheckIn = "check_in";
    public const string EventPageGeneration = "page_generation";

    public static readonly IReadOnlyList<string> OrderedStages =
    [
        StageIntake,
        StageDiagnostic,
        StagePlanning,
        StageTeaching,
        StageVerifying,
        StageCompleted,
    ];

    public static readonly IReadOnlySet<string> ValidStages = new HashSet<string>(OrderedStages, StringComparer.OrdinalIgnoreCase);

    public static readonly IReadOnlySet<string> ValidGoalKinds = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        GoalRecall,
        GoalDeepen,
        GoalCustom,
    };

    public static readonly IReadOnlySet<string> ValidExamFormats = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        ExamFormatMcq,
        ExamFormatDetailedAnswer,
    };
}

public sealed record LearnScopeDto(
    IReadOnlyList<Guid> CourseIds,
    IReadOnlyList<Guid> ActivityItemIds,
    IReadOnlyList<Guid> CurriculumIds,
    IReadOnlyList<Guid> TopicIds,
    string? FreeformTopic = null,
    bool AllowWebSearch = true);

public sealed record LearnScopeSourceLabelDto(
    string Kind,
    Guid? Id,
    string Label);

public sealed record LearnTargetRefDto(
    string Kind,
    Guid Id);

public sealed record LearnPageAnalogyDto(
    Guid Id,
    string CanonicalName,
    string Domain,
    decimal EffectiveMastery,
    string Summary);

public sealed record LearnPageDto(
    Guid Id,
    int PageIndex,
    string Title,
    string Objective,
    IReadOnlyList<int> PrerequisitePageIndices,
    IReadOnlyList<LearnTargetRefDto> TargetSourceRefs,
    string Status,
    string? MarkdownContent,
    string? CheckInPrompt,
    IReadOnlyList<Guid> AnalogyConceptIds,
    IReadOnlyList<ChatCitationDto> Citations,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<LearnPageAnalogyDto>? AnalogyConcepts = null,
    string? ReadAloudScript = null);

public sealed record LearnSessionSummaryDto(
    Guid Id,
    Guid ChatThreadId,
    string Title,
    string Stage,
    string? GoalKind,
    string? ExamFormat,
    int? TargetMasteryPercent,
    LearnScopeDto Scope,
    IReadOnlyList<LearnScopeSourceLabelDto> SourceLabels,
    int PageCount,
    int CompletedPageCount,
    int CurrentPageIndex,
    Guid? DiagnosticQuizId,
    Guid? VerificationQuizId,
    Guid? SavedReferenceNoteId,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record LearnSessionDetailDto(
    Guid Id,
    Guid ChatThreadId,
    string Title,
    string Stage,
    string? GoalKind,
    string? GoalDescription,
    string? ExamFormat,
    int? TargetMasteryPercent,
    LearnScopeDto Scope,
    IReadOnlyList<LearnScopeSourceLabelDto> SourceLabels,
    string? DiagnosticSummary,
    Guid? DiagnosticQuizId,
    Guid? VerificationQuizId,
    Guid? SavedReferenceNoteId,
    int CurrentPageIndex,
    IReadOnlyList<LearnPageDto> Pages,
    IReadOnlyList<ChatMessageDto> Messages,
    IReadOnlyList<UniversityQuizSummaryDto> Quizzes,
    IReadOnlyList<UniversityFlashcardDeckSummaryDto> Flashcards,
    Guid? LastModelId,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record CreateLearnSessionRequest(
    LearnScopeDto Scope,
    string? Title = null,
    string? InitialGoalPrompt = null);

public sealed record UpdateLearnActivePageRequest(
    int PageIndex);

public sealed record StreamLearnTurnRequest(
    string Message,
    int? PageIndex = null,
    string? EventKind = null,
    Guid? ModelId = null,
    IReadOnlyList<Guid>? AttachmentIds = null,
    bool EnableWebSearch = true,
    int? AdvanceToPageIndex = null);

public sealed record LearnQuizResultStreamRequest(
    Guid QuizId,
    Guid AttemptId,
    Guid? ModelId = null,
    bool EnableWebSearch = true);
