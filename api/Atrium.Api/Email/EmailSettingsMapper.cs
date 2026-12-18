using System.Globalization;
using System.Text.Json;
using Atrium.Api.Data.Entities;

namespace Atrium.Api.Email;

public static class EmailSettingsMapper
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static string FormatTime(TimeOnly time) =>
        time.ToString("HH:mm", CultureInfo.InvariantCulture);

    public static IReadOnlyList<string> ParseExcludedCategories(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return EmailConstants.DefaultExcludedCategories.ToList();
        }

        try
        {
            var parsed = JsonSerializer.Deserialize<List<string>>(json, JsonOptions);
            if (parsed is null)
            {
                return EmailConstants.DefaultExcludedCategories.ToList();
            }

            return parsed
                .Where(c => !string.IsNullOrWhiteSpace(c)
                    && EmailConstants.Categories.Contains(c, StringComparer.Ordinal))
                .Distinct(StringComparer.Ordinal)
                .ToList();
        }
        catch (JsonException)
        {
            return EmailConstants.DefaultExcludedCategories.ToList();
        }
    }

    public static string SerializeExcludedCategories(IEnumerable<string> categories) =>
        JsonSerializer.Serialize(
            categories
                .Where(c => !string.IsNullOrWhiteSpace(c))
                .Distinct(StringComparer.Ordinal)
                .ToList(),
            JsonOptions);

    public static EmailSettingsDto ToDto(EmailSettings settings) =>
        new(
            new EmailScheduleDto(
                settings.DigestEnabled,
                settings.DigestFrequency,
                settings.DigestIntervalHours,
                FormatTime(settings.DigestTime)),
            new EmailScheduleDto(
                settings.ExtractionEnabled,
                settings.ExtractionFrequency,
                settings.ExtractionIntervalHours,
                FormatTime(settings.ExtractionTime)),
            new EmailImportanceDto(
                settings.ImportanceWindowDays,
                ParseExcludedCategories(settings.ExcludedCategoriesJson)));
}
