using Atrium.Api.Calendar;

namespace Atrium.Api.University;

public static class UniversityConstants
{
    public const string CalendarModuleKey = "university";
    public const string DefaultCalendarName = "University";
    public const string DefaultCalendarDescription = "University lectures, practices, labs, assignments, and exams";
    public const string DefaultCalendarColor = "#3b6ea5";
    public const string CalendarEventSource = "University";

    public static readonly IReadOnlyList<string> AllActivityTypes =
    [
        "lecture",
        "practice",
        "laboratory",
        "homework_assignment",
        "semester_assignment",
        "midterm",
        "exam",
    ];

    public static readonly IReadOnlySet<string> AttendanceCapableActivityTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "lecture",
        "practice",
        "laboratory",
        "homework_assignment",
    };

    public static readonly IReadOnlySet<string> DeadlineActivityTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "homework_assignment",
        "semester_assignment",
    };

    public static readonly IReadOnlySet<string> ValidActivityTypes = new HashSet<string>(AllActivityTypes, StringComparer.OrdinalIgnoreCase);

    public static readonly IReadOnlySet<string> ValidCourseStatuses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "active",
        "completed",
        "archived",
    };

    public static readonly IReadOnlySet<string> ValidAttendanceStatuses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "pending",
        "attended",
        "missed",
        "excused",
    };

    public static string GetDefaultActivityLabel(string activityType) => activityType switch
    {
        "lecture" => "Lecture",
        "practice" => "Practice",
        "laboratory" => "Laboratory",
        "homework_assignment" => "Homework Assignment",
        "semester_assignment" => "Semester Assignment",
        "midterm" => "Midterm",
        "exam" => "Exam",
        _ => activityType,
    };

    public const decimal DefaultPassingGradePercent = 40m;

    public static bool SupportsAttendance(string activityType) =>
        AttendanceCapableActivityTypes.Contains(activityType);

    public static bool IsDeadlineActivityType(string activityType) =>
        DeadlineActivityTypes.Contains(activityType);

    public static bool DefaultRequiredForSignature(string activityType) =>
        !string.Equals(activityType, "exam", StringComparison.OrdinalIgnoreCase);
}

public sealed record GradeScaleBandDto(
    string Label,
    decimal MinPercent,
    bool IsPassing = true);

public sealed record SignatureCheckItemDto(
    string Kind,
    string Label,
    Guid ActivityId,
    Guid? ItemId,
    string Status,
    string Detail);

public sealed record SignatureSummaryDto(
    string Status,
    int PassedCount,
    int FailedCount,
    int PendingCount,
    int TotalCount,
    IReadOnlyList<SignatureCheckItemDto> Checks);

public sealed record CourseGradeSummaryDto(
    bool HasEquation,
    string? Equation,
    string? EquationError,
    IReadOnlyList<GradeScaleBandDto> GradeScale,
    decimal? CurrentPercent,
    decimal? ProjectedPercent,
    decimal? MaxPossiblePercent,
    GradeScaleBandDto? CurrentGrade,
    GradeScaleBandDto? ProjectedGrade,
    GradeScaleBandDto? MaxPossibleGrade,
    int GradedItemCount,
    int TotalTrackedItemCount,
    string? TargetGradeLabel,
    decimal? TargetMinPercent,
    string TargetStatus,
    decimal? MinimumRequiredAveragePercent,
    IReadOnlyList<string> RemainingUngradedLabels,
    SignatureSummaryDto Signature);

public sealed record AttendanceSummaryDto(
    bool SupportsAttendance,
    bool HasRequirement,
    int AttendedCount,
    int MissedCount,
    int ExcusedCount,
    int PendingCount,
    int TotalItemsCount,
    int EffectiveTotalCount,
    int? MinAttendanceCount,
    decimal? MinAttendancePercent,
    int? PlannedTotalCount,
    int? RequiredCount,
    int? RemainingRequired,
    int? RemainingOpportunities,
    int? MaxAllowedMissesLeft,
    decimal? CurrentRatePercent,
    decimal? RecordedRatePercent,
    string Status);

public sealed record UniversityActivityItemDto(
    Guid Id,
    Guid ActivityId,
    Guid CourseId,
    Guid? CalendarEventId,
    string Title,
    string? Theme,
    string? Notes,
    int? SequenceNumber,
    string AttendanceStatus,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool IsAllDay,
    string? Location,
    string? MetadataJson,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    Guid? LinkedNoteId = null,
    int ArtifactCount = 0,
    decimal? GradePercent = null,
    decimal? GradeScore = null,
    decimal? GradeMaxScore = null,
    decimal? EffectiveGradePercent = null,
    decimal? PassingGradePercent = null,
    decimal EffectivePassingGradePercent = UniversityConstants.DefaultPassingGradePercent,
    bool? GradePassed = null,
    bool? RequiredForSignature = null,
    bool EffectiveRequiredForSignature = true,
    bool IsCompleted = false,
    bool EffectiveIsCompleted = false);

public sealed record UniversityCourseActivityDto(
    Guid Id,
    Guid CourseId,
    string ActivityType,
    string? Title,
    string? Description,
    string? DefaultLocation,
    int? MinAttendanceCount,
    decimal? MinAttendancePercent,
    int? PlannedTotalCount,
    int SortOrder,
    string? MetadataJson,
    AttendanceSummaryDto Attendance,
    IReadOnlyList<UniversityActivityItemDto> Items,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    bool RequiredForSignature = true,
    decimal? DefaultPassingGradePercent = null);

public sealed record UniversityCourseDto(
    Guid Id,
    string Name,
    string? Code,
    string? Semester,
    string? Description,
    string? Instructor,
    decimal? Credits,
    string Color,
    string Status,
    string? MetadataJson,
    IReadOnlyList<UniversityCourseActivityDto> Activities,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    int NoteCount = 0,
    int ArtifactCount = 0,
    string? FinalGradeEquation = null,
    IReadOnlyList<GradeScaleBandDto>? GradeScale = null,
    string? TargetGradeLabel = null,
    CourseGradeSummaryDto? GradeSummary = null,
    int? TargetMasteryPercent = null);

public sealed record UniversityWorkspaceResponse(
    CalendarDto Calendar,
    IReadOnlyList<string> Semesters,
    IReadOnlyList<UniversityCourseDto> Courses);

public sealed record CreateCourseRequest(
    string Name,
    string? Code = null,
    string? Semester = null,
    string? Description = null,
    string? Instructor = null,
    decimal? Credits = null,
    string? Color = null,
    string? Status = null,
    string? MetadataJson = null,
    IReadOnlyList<CreateActivityRequest>? Activities = null,
    string? FinalGradeEquation = null,
    IReadOnlyList<GradeScaleBandDto>? GradeScale = null,
    string? TargetGradeLabel = null,
    int? TargetMasteryPercent = null);

public sealed record UpdateCourseRequest(
    string Name,
    string? Code = null,
    string? Semester = null,
    string? Description = null,
    string? Instructor = null,
    decimal? Credits = null,
    string? Color = null,
    string? Status = null,
    string? MetadataJson = null,
    string? FinalGradeEquation = null,
    IReadOnlyList<GradeScaleBandDto>? GradeScale = null,
    string? TargetGradeLabel = null,
    int? TargetMasteryPercent = null,
    bool ClearTargetMasteryPercent = false);

public sealed record UpdateCourseGradingRequest(
    string? FinalGradeEquation = null,
    IReadOnlyList<GradeScaleBandDto>? GradeScale = null,
    string? TargetGradeLabel = null,
    bool ClearEquation = false,
    bool ClearTargetGrade = false,
    bool ResetGradeScale = false);

public sealed record CreateActivityRequest(
    string ActivityType,
    string? Title = null,
    string? Description = null,
    string? DefaultLocation = null,
    int? MinAttendanceCount = null,
    decimal? MinAttendancePercent = null,
    int? PlannedTotalCount = null,
    int? SortOrder = null,
    string? MetadataJson = null,
    bool? RequiredForSignature = null,
    decimal? DefaultPassingGradePercent = null);

public sealed record UpdateActivityRequest(
    string? Title = null,
    string? Description = null,
    string? DefaultLocation = null,
    int? MinAttendanceCount = null,
    decimal? MinAttendancePercent = null,
    int? PlannedTotalCount = null,
    int? SortOrder = null,
    string? MetadataJson = null,
    bool? RequiredForSignature = null,
    decimal? DefaultPassingGradePercent = null);

public sealed record ActivityItemScheduleInput(
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    bool IsAllDay = false,
    string? Location = null);

public sealed record CreateActivityItemRequest(
    string Title,
    string? Theme = null,
    string? Notes = null,
    int? SequenceNumber = null,
    string? AttendanceStatus = null,
    ActivityItemScheduleInput? Schedule = null,
    string? MetadataJson = null,
    decimal? GradePercent = null,
    decimal? GradeScore = null,
    decimal? GradeMaxScore = null,
    decimal? PassingGradePercent = null,
    bool? RequiredForSignature = null);

public sealed record UpdateActivityItemRequest(
    string Title,
    string? Theme = null,
    string? Notes = null,
    int? SequenceNumber = null,
    string? AttendanceStatus = null,
    ActivityItemScheduleInput? Schedule = null,
    bool RemoveCalendarEvent = false,
    string? MetadataJson = null,
    decimal? GradePercent = null,
    decimal? GradeScore = null,
    decimal? GradeMaxScore = null,
    decimal? PassingGradePercent = null,
    bool? RequiredForSignature = null);

public sealed record UpdateItemGradeRequest(
    decimal? GradePercent = null,
    decimal? GradeScore = null,
    decimal? GradeMaxScore = null,
    decimal? PassingGradePercent = null,
    bool? RequiredForSignature = null,
    bool ClearGrade = false,
    bool ClearPassingGrade = false,
    bool ClearSignatureOverride = false);

public sealed record UpdateItemGradeResponse(
    UniversityActivityItemDto Item,
    CourseGradeSummaryDto GradeSummary);

public sealed record UpdateAttendanceStatusRequest(
    string AttendanceStatus);

public sealed record UpdateItemCompletionRequest(
    bool IsCompleted);

public sealed record UpcomingDeadlineDto(
    Guid ItemId,
    Guid ActivityId,
    Guid CourseId,
    string CourseName,
    string? CourseCode,
    string CourseColor,
    string ActivityType,
    string Title,
    string? Theme,
    DateTimeOffset DueAt,
    bool IsAllDay,
    bool IsCompleted,
    bool EffectiveIsCompleted,
    decimal? EffectiveGradePercent);

public sealed record UpdateAttendanceStatusResponse(
    UniversityActivityItemDto Item,
    AttendanceSummaryDto Attendance,
    CourseGradeSummaryDto? GradeSummary = null);

public sealed record GenerateActivitySeriesRequest(
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    int Count,
    int IntervalWeeks = 1,
    string? TitlePrefix = null,
    int StartNumber = 1,
    bool IsAllDay = false,
    string? Location = null,
    string? DefaultTheme = null);

public sealed record GenerateActivitySeriesResponse(
    IReadOnlyList<UniversityActivityItemDto> CreatedItems,
    AttendanceSummaryDto Attendance);
