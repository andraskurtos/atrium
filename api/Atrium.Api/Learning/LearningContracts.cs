namespace Atrium.Api.Learning;

public static class LearningConstants
{
    public const string DefaultColor = "#2f7d6d";
    public const int DefaultTargetMasteryPercent = 80;
    public const string MasteryTargetUniItem = "uni_item";
    public const string MasteryTargetLearningTopic = "learning_topic";

    public static readonly IReadOnlySet<string> ValidCurriculumStatuses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "active",
        "completed",
        "archived",
    };

    public static readonly IReadOnlySet<string> ValidTopicStatuses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "not_started",
        "learning",
        "mastered",
    };

    public static readonly IReadOnlySet<string> ValidQuizAttemptModes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "study",
        "exam",
    };

    public static readonly IReadOnlySet<string> ValidQuizPurposes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "practice",
        "diagnostic",
        "verification",
    };
}

public sealed record TopicExternalLinkDto(
    string Title,
    string Url);

public sealed record LearningTopicDto(
    Guid Id,
    Guid CurriculumId,
    Guid ModuleId,
    string Title,
    string? Description,
    int SortOrder,
    string Status,
    IReadOnlyList<Guid> PrerequisiteTopicIds,
    IReadOnlyList<TopicExternalLinkDto> ExternalLinks,
    int TargetMasteryPercent,
    decimal? MasteryPercent,
    decimal? EffectiveMasteryPercent,
    int AttemptCount,
    DateTimeOffset? LastAssessedAt,
    DateTimeOffset? NextReviewAt,
    IReadOnlyList<string> WeakConcepts,
    int NoteCount,
    int ArtifactCount,
    int QuizCount,
    int FlashcardCount,
    int ExplainerCount,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record LearningModuleDto(
    Guid Id,
    Guid CurriculumId,
    string Title,
    string? Description,
    int SortOrder,
    IReadOnlyList<LearningTopicDto> Topics,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record LearningCurriculumSummaryDto(
    Guid Id,
    string Title,
    string? Description,
    string? Goal,
    string Color,
    string Status,
    int ModuleCount,
    int TopicCount,
    int MasteredTopicCount,
    decimal? MasteryPercent,
    int NoteCount,
    int ArtifactCount,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record LearningCurriculumDetailDto(
    Guid Id,
    string Title,
    string? Description,
    string? Goal,
    string Color,
    string Status,
    int ModuleCount,
    int TopicCount,
    int MasteredTopicCount,
    decimal? MasteryPercent,
    int NoteCount,
    int ArtifactCount,
    IReadOnlyList<LearningModuleDto> Modules,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record CreateCurriculumTopicInput(
    string Title,
    string? Description = null,
    int? SortOrder = null,
    string? Status = null,
    IReadOnlyList<Guid>? PrerequisiteTopicIds = null,
    IReadOnlyList<TopicExternalLinkDto>? ExternalLinks = null,
    int? TargetMasteryPercent = null,
    string? TempKey = null,
    IReadOnlyList<string>? PrerequisiteTempKeys = null);

public sealed record CreateCurriculumModuleInput(
    string Title,
    string? Description = null,
    int? SortOrder = null,
    IReadOnlyList<CreateCurriculumTopicInput>? Topics = null);

public sealed record CreateCurriculumRequest(
    string Title,
    string? Description = null,
    string? Goal = null,
    string? Color = null,
    string? Status = null,
    IReadOnlyList<CreateCurriculumModuleInput>? Modules = null);

public sealed record UpdateCurriculumRequest(
    string? Title = null,
    string? Description = null,
    string? Goal = null,
    string? Color = null,
    string? Status = null);

public sealed record AddCurriculumTopicInput(
    Guid ModuleId,
    string Title,
    string? Description = null,
    int? SortOrder = null,
    string? Status = null,
    IReadOnlyList<Guid>? PrerequisiteTopicIds = null,
    IReadOnlyList<TopicExternalLinkDto>? ExternalLinks = null,
    int? TargetMasteryPercent = null,
    string? TempKey = null,
    IReadOnlyList<string>? PrerequisiteTempKeys = null);

public sealed record UpdateCurriculumTopicInput(
    Guid TopicId,
    string? Title = null,
    string? Description = null,
    int? SortOrder = null,
    string? Status = null,
    IReadOnlyList<Guid>? PrerequisiteTopicIds = null,
    IReadOnlyList<TopicExternalLinkDto>? ExternalLinks = null,
    int? TargetMasteryPercent = null,
    Guid? ModuleId = null,
    IReadOnlyList<string>? PrerequisiteTempKeys = null);

public sealed record UpdateCurriculumStructureRequest(
    IReadOnlyList<CreateCurriculumModuleInput>? AddModules = null,
    IReadOnlyList<AddCurriculumTopicInput>? AddTopics = null,
    IReadOnlyList<UpdateCurriculumTopicInput>? UpdateTopics = null,
    string? Title = null,
    string? Description = null,
    string? Goal = null,
    string? Color = null,
    string? Status = null);

public sealed record CreateLearningModuleRequest(
    string Title,
    string? Description = null,
    int? SortOrder = null);

public sealed record UpdateLearningModuleRequest(
    string? Title = null,
    string? Description = null,
    int? SortOrder = null);

public sealed record CreateLearningTopicRequest(
    string Title,
    string? Description = null,
    int? SortOrder = null,
    string? Status = null,
    IReadOnlyList<Guid>? PrerequisiteTopicIds = null,
    IReadOnlyList<TopicExternalLinkDto>? ExternalLinks = null,
    int? TargetMasteryPercent = null);

public sealed record UpdateLearningTopicRequest(
    string? Title = null,
    string? Description = null,
    int? SortOrder = null,
    string? Status = null,
    IReadOnlyList<Guid>? PrerequisiteTopicIds = null,
    IReadOnlyList<TopicExternalLinkDto>? ExternalLinks = null,
    int? TargetMasteryPercent = null,
    Guid? ModuleId = null);

public sealed record ReviewRecommendationDto(
    string TargetKind,
    Guid TargetId,
    string Title,
    string? ParentTitle,
    Guid? CourseId,
    Guid? CurriculumId,
    decimal MasteryPercent,
    decimal EffectiveMasteryPercent,
    int TargetMasteryPercent,
    int AttemptCount,
    DateTimeOffset? LastAssessedAt,
    DateTimeOffset? NextReviewAt,
    double DaysOverdue,
    bool IsDue,
    bool HasUpcomingExam,
    int? UpcomingExamDaysRemaining,
    string? UpcomingExamTitle,
    Guid? QuizId,
    IReadOnlyList<string> WeakConcepts,
    decimal PriorityScore,
    bool IsNew = false,
    decimal? ProjectedMasteryPercent = null,
    int? UpcomingExamTargetMasteryPercent = null,
    Guid? UpcomingExamItemId = null,
    DateTimeOffset? UpcomingExamAt = null,
    bool IsExamPullForward = false,
    bool IsWholeExamPractice = false,
    string? Reason = null,
    Guid? FlashcardDeckId = null,
    bool HasStudyMaterials = false,
    bool HasPriorLearnSession = false);

public sealed record UpcomingExamDto(
    Guid ExamItemId,
    Guid CourseId,
    string CourseName,
    string? CourseCode,
    string? CourseColor,
    string Title,
    string ActivityType,
    DateTimeOffset ExamAt,
    int DaysRemaining,
    int TargetMasteryPercent,
    decimal CurrentAverageMasteryPercent,
    decimal ProjectedAverageMasteryPercent,
    int CoveredItemCount,
    int BelowTargetCount,
    int UnassessedCount);

public sealed record StudyNextResponseDto(
    IReadOnlyList<UpcomingExamDto> UpcomingExams,
    IReadOnlyList<Atrium.Api.University.UpcomingDeadlineDto> UpcomingDeadlines,
    IReadOnlyList<ReviewRecommendationDto> Recommendations);

public sealed record ExamReadinessItemDto(
    Guid ItemId,
    Guid ActivityId,
    string ActivityType,
    string Title,
    string? Theme,
    DateTimeOffset? StartAt,
    decimal? MasteryPercent,
    decimal? EffectiveMasteryPercent,
    bool IsAssessed,
    bool IsBelowTarget,
    decimal ProjectedMasteryPercent = 0m);

public sealed record CourseExamReadinessDto(
    Guid CourseId,
    string CourseName,
    int TargetMasteryPercent,
    bool HasUpcomingExam,
    Guid? NextExamItemId,
    string? NextExamTitle,
    string? NextExamActivityType,
    DateTimeOffset? NextExamAt,
    int? DaysUntilExam,
    int TotalWindowItemCount,
    int BelowTargetCount,
    int UnassessedCount,
    IReadOnlyList<ExamReadinessItemDto> WeakItems,
    decimal? CurrentAverageMasteryPercent = null,
    decimal? ProjectedAverageMasteryPercent = null,
    bool HasCustomExamScope = false,
    int? ExamTargetMasteryOverride = null,
    IReadOnlyList<ExamReadinessItemDto>? CoveredItems = null);

public sealed record ExamScopeCandidateItemDto(
    Guid ItemId,
    Guid ActivityId,
    string ActivityType,
    string Title,
    string? Theme,
    DateTimeOffset? StartAt,
    bool IsInDefaultScope,
    bool IsInResolvedScope);

public sealed record ExamScopeConfigDto(
    Guid ExamItemId,
    Guid CourseId,
    string ExamTitle,
    string ExamActivityType,
    DateTimeOffset? ExamAt,
    bool IsPast,
    bool HasCustomScope,
    IReadOnlyList<Guid>? CustomScopeItemIds,
    IReadOnlyList<Guid> ResolvedScopeItemIds,
    int? ExamTargetMasteryPercent,
    int CourseTargetMasteryPercent,
    int EffectiveTargetMasteryPercent,
    decimal? CurrentAverageMasteryPercent,
    decimal? ProjectedAverageMasteryPercent,
    int CoveredItemCount,
    int BelowTargetCount,
    int UnassessedCount,
    IReadOnlyList<ExamScopeCandidateItemDto> AvailableItems,
    IReadOnlyList<ExamReadinessItemDto> CoveredItems);

public sealed record UpdateExamScopeRequest(
    IReadOnlyList<Guid>? ScopeItemIds = null,
    bool ResetScopeToDefault = false,
    int? TargetMasteryPercent = null,
    bool ClearTargetMasteryPercent = false);
