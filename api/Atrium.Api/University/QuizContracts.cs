namespace Atrium.Api.University;

public sealed record QuizQuestionDto(
    string Prompt,
    IReadOnlyList<string> Options,
    int CorrectIndex,
    string Explanation,
    string? SourceReference = null,
    IReadOnlyList<string>? Concepts = null,
    string? TargetKind = null,
    Guid? TargetId = null);

public sealed record UniversityQuizSummaryDto(
    Guid Id,
    Guid? CourseId,
    Guid? UniversityActivityItemId,
    string Title,
    string? Description,
    int QuestionCount,
    int AttemptCount,
    int? LastScore,
    int? BestScore,
    DateTimeOffset? LastPlayedAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    Guid? LearningCurriculumId = null,
    Guid? LearningTopicId = null,
    Guid? LearnSessionId = null,
    string Purpose = "practice");

public sealed record UniversityQuizDetailDto(
    Guid Id,
    Guid? CourseId,
    Guid? UniversityActivityItemId,
    string Title,
    string? Description,
    int QuestionCount,
    int AttemptCount,
    int? LastScore,
    int? BestScore,
    DateTimeOffset? LastPlayedAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<QuizQuestionDto> Questions,
    Guid? LearningCurriculumId = null,
    Guid? LearningTopicId = null,
    Guid? LearnSessionId = null,
    string Purpose = "practice");

public sealed record QuizQuestionAnswerInput(
    int QuestionIndex,
    int SelectedOptionIndex);

public sealed record RecordQuizAttemptRequest(
    int Score,
    string? Mode = null,
    int? DurationSeconds = null,
    IReadOnlyList<QuizQuestionAnswerInput>? Answers = null,
    Guid? LearnSessionId = null);

public sealed record QuizQuestionAttemptResultDto(
    int QuestionIndex,
    int SelectedOptionIndex,
    int CorrectOptionIndex,
    bool IsCorrect,
    IReadOnlyList<string> Concepts,
    string? TargetKind,
    Guid? TargetId);

public sealed record QuizAttemptDetailDto(
    Guid Id,
    Guid QuizId,
    string Mode,
    int Score,
    int TotalQuestions,
    decimal Percent,
    DateTimeOffset CompletedAt,
    IReadOnlyList<QuizQuestionAttemptResultDto> Questions,
    int? DurationSeconds = null,
    Guid? LearnSessionId = null);
