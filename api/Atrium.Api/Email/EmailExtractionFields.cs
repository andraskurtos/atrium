namespace Atrium.Api.Email;

/// <summary>
/// Maps loose model field names onto the canonical field names accepted by
/// <see cref="Atrium.Api.Proposals.ProposalService"/> per target type.
/// </summary>
public static class EmailExtractionFields
{
    public static string NormalizeKey(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        var builder = new System.Text.StringBuilder(raw.Length);
        foreach (var ch in raw)
        {
            if (char.IsLetterOrDigit(ch))
            {
                builder.Append(char.ToLowerInvariant(ch));
            }
        }

        return builder.ToString();
    }

    public static string? CanonicalEventField(string? raw) => NormalizeKey(raw) switch
    {
        "title" or "name" => "Title",
        "description" or "desc" or "details" or "notes" or "note" => "Description",
        "location" or "room" or "place" or "defaultlocation" => "Location",
        "date" or "start" or "startat" or "startdate" or "datetime" or "time" or "deadline" or "duedate" or "due" => "StartAt",
        "end" or "endat" or "enddate" => "EndAt",
        "isallday" or "allday" => "IsAllDay",
        "timezone" or "tz" => "Timezone",
        _ => null,
    };

    public static string? CanonicalCourseField(string? raw) => NormalizeKey(raw) switch
    {
        "name" or "title" => "Name",
        "code" => "Code",
        "semester" => "Semester",
        "description" or "desc" or "details" or "notes" or "note" => "Description",
        "instructor" or "teacher" or "professor" => "Instructor",
        "credits" or "credit" => "Credits",
        _ => null,
    };

    public static string? CanonicalActivityField(string? raw) => NormalizeKey(raw) switch
    {
        "title" or "name" => "Title",
        "notes" or "note" or "description" or "desc" or "details" => "Notes",
        "location" or "room" or "place" or "defaultlocation" => "Location",
        "date" or "start" or "startat" or "startdate" or "datetime" or "time" or "deadline" or "duedate" or "due" => "StartAt",
        "end" or "endat" or "enddate" => "EndAt",
        "isallday" or "allday" => "IsAllDay",
        "timezone" or "tz" => "Timezone",
        _ => null,
    };

    public static bool IsDateField(string field) =>
        field is "StartAt" or "EndAt";

    public static bool IsBoolField(string field) =>
        field is "IsAllDay";

    public static bool IsNumericField(string field) =>
        field is "Credits";
}
