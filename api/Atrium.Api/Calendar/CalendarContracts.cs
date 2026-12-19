namespace Atrium.Api.Calendar;

public sealed record CalendarDto(
    Guid Id,
    string Name,
    string Description,
    string Color,
    string Timezone,
    bool IsDefault,
    bool IsVisible,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    string? Module = null);

public sealed record CreateCalendarRequest(
    string Name,
    string? Description = null,
    string? Color = null,
    string? Timezone = null,
    bool IsDefault = false,
    bool IsVisible = true);

public sealed record UpdateCalendarRequest(
    string Name,
    string? Description = null,
    string? Color = null,
    string? Timezone = null,
    bool? IsDefault = null,
    bool? IsVisible = null);

public sealed record CalendarEventDto(
    Guid Id,
    Guid CalendarId,
    string CalendarName,
    string CalendarColor,
    string Title,
    string? Description,
    string? Location,
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    bool IsAllDay,
    string? Timezone,
    string Status,
    string? ExternalUid,
    string? RecurrenceRule,
    string? Source,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    Guid? SeriesMasterId = null,
    DateTimeOffset? OccurrenceStartAt = null,
    bool IsRecurring = false,
    bool IsRecurrenceException = false,
    Guid? UniversityActivityItemId = null,
    bool HasNote = false,
    int ArtifactCount = 0,
    bool Alert = false,
    int AlertLeadTime = 30,
    int Version = 1);

public sealed record CalendarEventConflictResponse(
    string Error,
    CalendarEventDto CurrentEvent);

public sealed record CreateEventRequest(
    Guid? CalendarId,
    string Title,
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    bool IsAllDay = false,
    string? Location = null,
    string? Description = null,
    string? Timezone = null,
    string? Status = null,
    string? RecurrenceRule = null,
    string? Source = null,
    bool Alert = false,
    int AlertLeadTime = 30,
    Guid? Id = null);

public sealed record UpdateEventRequest(
    Guid CalendarId,
    string Title,
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    bool IsAllDay = false,
    string? Location = null,
    string? Description = null,
    string? Timezone = null,
    string? Status = null,
    string? RecurrenceRule = null,
    string? Scope = null,
    DateTimeOffset? OccurrenceStartAt = null,
    bool Alert = false,
    int AlertLeadTime = 30,
    int? ExpectedVersion = null);

public sealed record IcsImportResponse(
    CalendarDto Calendar,
    int ImportedCount,
    int UpdatedCount,
    int SkippedCount,
    IReadOnlyList<string> Warnings,
    IReadOnlyList<CalendarEventDto> Events);

public sealed record ParsedIcsEvent(
    string? Uid,
    string Title,
    string? Description,
    string? Location,
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    bool IsAllDay,
    string? Timezone,
    string Status,
    string? RecurrenceRule,
    DateTimeOffset? RecurrenceId = null,
    IReadOnlyList<DateTimeOffset>? ExceptionDates = null);

public sealed record ParsedIcsCalendar(
    string? CalendarName,
    string? CalendarDescription,
    string? Timezone,
    IReadOnlyList<ParsedIcsEvent> Events,
    IReadOnlyList<string> Warnings);
