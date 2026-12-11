namespace Atrium.Api.Data.Entities;

public sealed class QuizAttempt
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid QuizId { get; set; }
    public Guid? LearnSessionId { get; set; }
    public string Mode { get; set; } = "study";
    public int Score { get; set; }
    public int TotalQuestions { get; set; }
    public decimal Percent { get; set; }
    public int? DurationSeconds { get; set; }
    public DateTimeOffset CompletedAt { get; set; }

    public User User { get; set; } = null!;
    public UniversityQuiz Quiz { get; set; } = null!;
    public LearnSession? LearnSession { get; set; }
    public ICollection<QuizQuestionAttempt> QuestionAttempts { get; } = [];
}
