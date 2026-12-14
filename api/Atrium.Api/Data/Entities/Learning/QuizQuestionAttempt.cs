namespace Atrium.Api.Data.Entities;

public sealed class QuizQuestionAttempt
{
    public Guid Id { get; set; }
    public Guid QuizAttemptId { get; set; }
    public int QuestionIndex { get; set; }
    public int SelectedOptionIndex { get; set; }
    public int CorrectOptionIndex { get; set; }
    public bool IsCorrect { get; set; }
    public string ConceptLabelsJson { get; set; } = "[]";
    public string? TargetKind { get; set; }
    public Guid? TargetId { get; set; }

    public QuizAttempt QuizAttempt { get; set; } = null!;
}
