namespace Atrium.Api.Data.Entities;

public sealed class LearnSession
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ChatThreadId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Stage { get; set; } = "intake";
    public string? GoalKind { get; set; }
    public string? GoalDescription { get; set; }
    public string? ExamFormat { get; set; }
    public int? TargetMasteryPercent { get; set; }
    public string ScopeJson { get; set; } = "{}";
    public string? DiagnosticSummary { get; set; }
    public Guid? DiagnosticQuizId { get; set; }
    public Guid? VerificationQuizId { get; set; }
    public Guid? SavedReferenceNoteId { get; set; }
    public int CurrentPageIndex { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public ChatThread ChatThread { get; set; } = null!;
    public UniversityQuiz? DiagnosticQuiz { get; set; }
    public UniversityQuiz? VerificationQuiz { get; set; }
    public Note? SavedReferenceNote { get; set; }
    public NoteSketch? Scratchpad { get; set; }
    public ICollection<LearnPage> Pages { get; } = [];
}
