namespace Atrium.Api.Learning;

public static class KnowledgeGraphConstants
{
    public const string RelationPrerequisite = "prerequisite";
    public const string RelationBuildsOn = "builds_on";
    public const string RelationContrastsWith = "contrasts_with";
    public const string RelationAnalogyTo = "analogy_to";
    public const string RelationPartOf = "part_of";
    public const string RelationRelated = "related";

    public const string SourceLearnSession = "learn_session";
    public const string SourceNote = "note";
    public const string SourceUniCourse = "uni_course";
    public const string SourceUniItem = "uni_item";
    public const string SourceLearningCurriculum = "learning_curriculum";
    public const string SourceLearningTopic = "learning_topic";
    public const string SourceQuiz = "quiz";

    public const string ExtractionSourceLearnSession = "learn_session";
    public const string ExtractionSourceNote = "note";
    public const string ExtractionSourceQuizAttempt = "quiz_attempt";

    public const string JobStatusPending = "pending";
    public const string JobStatusRunning = "running";
    public const string JobStatusDone = "done";
    public const string JobStatusFailed = "failed";

    public const decimal AnalogyMinMastery = 70m;

    public static readonly IReadOnlySet<string> RelationTypes = new HashSet<string>(StringComparer.Ordinal)
    {
        RelationPrerequisite,
        RelationBuildsOn,
        RelationContrastsWith,
        RelationAnalogyTo,
        RelationPartOf,
        RelationRelated,
    };
}

public sealed record KnowledgeConceptSummaryDto(
    Guid Id,
    string CanonicalName,
    string Slug,
    IReadOnlyList<string> Aliases,
    string Domain,
    string Summary,
    decimal MasteryScore,
    decimal? MasteryOverride,
    decimal EffectiveMastery,
    decimal Confidence,
    int ExposureCount,
    bool IsManuallyEdited,
    bool IsManual,
    bool IsDueForReview,
    DateTimeOffset? LastReviewedAt,
    DateTimeOffset? NextReviewAt,
    int Degree,
    DateTimeOffset UpdatedAt);

public sealed record KnowledgeEdgeDto(
    Guid Id,
    Guid SourceConceptId,
    string SourceName,
    Guid TargetConceptId,
    string TargetName,
    string RelationType,
    string? Rationale,
    decimal Weight,
    bool IsManual,
    DateTimeOffset CreatedAt);

public sealed record KnowledgeSourceLinkDto(
    Guid Id,
    string SourceKind,
    Guid SourceId,
    string SourceLabel,
    DateTimeOffset CreatedAt);

public sealed record KnowledgeConceptDetailDto(
    KnowledgeConceptSummaryDto Concept,
    IReadOnlyList<KnowledgeEdgeDto> IncomingEdges,
    IReadOnlyList<KnowledgeEdgeDto> OutgoingEdges,
    IReadOnlyList<KnowledgeSourceLinkDto> SourceLinks);

public sealed record KnowledgeConceptTombstoneDto(
    Guid Id,
    string Slug,
    string CanonicalName,
    DateTimeOffset DeletedAt);

public sealed record KnowledgeGraphSettingsDto(
    bool AutoExtractNotesToGraph,
    int PendingJobsCount,
    int FailedJobsCount,
    int TombstoneCount);

public sealed record KnowledgeGraphSnapshotDto(
    IReadOnlyList<KnowledgeConceptSummaryDto> Nodes,
    IReadOnlyList<KnowledgeEdgeDto> Edges,
    IReadOnlyList<string> Domains,
    KnowledgeGraphSettingsDto Settings);

public sealed record KnowledgeGraphQueryResultDto(
    string Mode,
    string Topic,
    string? CurrentDomain,
    IReadOnlyList<KnowledgeGraphQueryHitDto> Hits);

public sealed record KnowledgeGraphQueryHitDto(
    Guid ConceptId,
    string CanonicalName,
    string Domain,
    string Summary,
    decimal EffectiveMastery,
    bool IsDueForReview,
    string? MatchReason,
    IReadOnlyList<string> ConnectedVia);

public sealed record CreateKnowledgeConceptRequest(
    string CanonicalName,
    string? Domain = null,
    string? Summary = null);

public sealed record UpdateKnowledgeConceptRequest(
    string? CanonicalName = null,
    string? Domain = null,
    string? Summary = null,
    decimal? MasteryOverride = null,
    bool ClearMasteryOverride = false);

public sealed record CreateKnowledgeEdgeRequest(
    Guid SourceConceptId,
    Guid TargetConceptId,
    string RelationType,
    string? Rationale = null,
    decimal Weight = 1.00m);

public sealed record UpdateKnowledgeGraphSettingsRequest(
    bool? AutoExtractNotesToGraph = null);

public sealed record SyncNotesToGraphRequest(
    IReadOnlyList<Guid>? NoteIds = null,
    IReadOnlyList<Guid>? FolderIds = null,
    bool AllOptedIn = false);
