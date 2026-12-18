namespace Atrium.Api.Data.Entities;

/// <summary>
/// One shared per-user email workflow settings row. Holds the digest schedule,
/// the extraction schedule (used by the change-extraction workflow), and the
/// importance configuration for digest ranking.
/// </summary>
public sealed class EmailSettings
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }

    public bool DigestEnabled { get; set; }
    public string DigestFrequency { get; set; } = "daily";
    public int DigestIntervalHours { get; set; } = 6;
    public TimeOnly DigestTime { get; set; } = new(7, 0);
    public DateTimeOffset? DigestLastRunAt { get; set; }

    public bool ExtractionEnabled { get; set; }
    public string ExtractionFrequency { get; set; } = "daily";
    public int ExtractionIntervalHours { get; set; } = 6;
    public TimeOnly ExtractionTime { get; set; } = new(7, 0);
    public DateTimeOffset? ExtractionLastRunAt { get; set; }

    public int ImportanceWindowDays { get; set; } = 1;
    public string ExcludedCategoriesJson { get; set; } = "[\"newsletter\",\"social\",\"ad\",\"security\",\"notification\"]";

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;

    public static EmailSettings CreateDefault(Guid userId, DateTimeOffset now) => new()
    {
        Id = Guid.NewGuid(),
        UserId = userId,
        DigestEnabled = false,
        DigestFrequency = "daily",
        DigestIntervalHours = 6,
        DigestTime = new TimeOnly(7, 0),
        ExtractionEnabled = false,
        ExtractionFrequency = "daily",
        ExtractionIntervalHours = 6,
        ExtractionTime = new TimeOnly(7, 0),
        ImportanceWindowDays = 1,
        ExcludedCategoriesJson = "[\"newsletter\",\"social\",\"ad\",\"security\",\"notification\"]",
        CreatedAt = now,
        UpdatedAt = now,
    };
}
