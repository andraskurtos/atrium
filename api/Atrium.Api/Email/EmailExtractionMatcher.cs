using System.Globalization;

namespace Atrium.Api.Email;

/// <summary>
/// Pure, deterministic matching helpers used to resolve LLM hints against the
/// user's calendar/university catalog. The model never supplies ids; scoring
/// here decides whether an update match is confident and unique or whether a
/// create proposal should be emitted instead.
/// </summary>
public static class EmailExtractionMatcher
{
    private static readonly char[] Separators = [' ', '\t', '\r', '\n'];

    public static IReadOnlyList<string> Tokenize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return [];
        }

        var builder = new System.Text.StringBuilder(value.Length);
        foreach (var ch in value)
        {
            if (char.IsLetterOrDigit(ch))
            {
                builder.Append(char.ToLowerInvariant(ch));
            }
            else
            {
                builder.Append(' ');
            }
        }

        var tokens = builder.ToString().Split(Separators, StringSplitOptions.RemoveEmptyEntries);
        return tokens.Distinct(StringComparer.Ordinal).ToList();
    }

    public static string NormalizeText(string? value) =>
        string.Join(' ', Tokenize(value));

    public static double TitleSimilarity(string? left, string? right)
    {
        var leftTokens = Tokenize(left);
        var rightTokens = Tokenize(right);
        if (leftTokens.Count == 0 || rightTokens.Count == 0)
        {
            return 0;
        }

        if (string.Equals(NormalizeText(left), NormalizeText(right), StringComparison.Ordinal))
        {
            return 1;
        }

        var leftSet = leftTokens.ToHashSet(StringComparer.Ordinal);
        var rightSet = rightTokens.ToHashSet(StringComparer.Ordinal);
        var intersection = leftSet.Count(rightSet.Contains);
        if (intersection == 0)
        {
            return 0;
        }

        var union = leftSet.Count + rightSet.Count - intersection;
        var jaccard = (double)intersection / union;

        var smaller = leftSet.Count <= rightSet.Count ? leftSet : rightSet;
        var larger = leftSet.Count <= rightSet.Count ? rightSet : leftSet;
        if (smaller.All(larger.Contains))
        {
            var containment = 0.7 + 0.3 * ((double)smaller.Count / larger.Count);
            return Math.Max(jaccard, containment);
        }

        return jaccard;
    }

    public static DateTimeOffset? ParseDateHint(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        return DateTimeOffset.TryParse(
            raw.Trim(),
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AllowWhiteSpaces,
            out var parsed)
            ? parsed
            : null;
    }

    public static double DateNearness(
        DateTimeOffset? candidate,
        DateTimeOffset? hint,
        TimeZoneInfo timeZone)
    {
        if (candidate is null || hint is null)
        {
            return 0;
        }

        var candidateDate = EmailScheduleCalculator.ResolveLocalDate(candidate.Value, timeZone);
        var hintDate = EmailScheduleCalculator.ResolveLocalDate(hint.Value, timeZone);
        var diffDays = Math.Abs(candidateDate.DayNumber - hintDate.DayNumber);
        if (diffDays >= 4)
        {
            return 0;
        }

        return 1.0 - diffDays / 4.0;
    }

    public static double ScoreCandidate(
        string? candidateTitle,
        DateTimeOffset? candidateDate,
        string? hintTitle,
        DateTimeOffset? hintDate,
        TimeZoneInfo timeZone)
    {
        var titleScore = TitleSimilarity(candidateTitle, hintTitle);
        if (hintDate is null || candidateDate is null)
        {
            return titleScore;
        }

        var dateScore = DateNearness(candidateDate, hintDate, timeZone);
        return (EmailExtractionConstants.TitleWeight * titleScore)
            + (EmailExtractionConstants.DateWeight * dateScore);
    }

    public static T? SelectUniqueMatch<T>(
        IReadOnlyList<T> candidates,
        Func<T, string?> titleSelector,
        Func<T, DateTimeOffset?> dateSelector,
        string? hintTitle,
        DateTimeOffset? hintDate,
        TimeZoneInfo timeZone)
        where T : class
    {
        if (candidates.Count == 0)
        {
            return null;
        }

        var scored = candidates
            .Select(c => new
            {
                Candidate = c,
                Score = ScoreCandidate(titleSelector(c), dateSelector(c), hintTitle, hintDate, timeZone),
            })
            .OrderByDescending(s => s.Score)
            .ToList();

        var best = scored[0];
        if (best.Score < EmailExtractionConstants.MatchThreshold)
        {
            return null;
        }

        if (scored.Count > 1
            && best.Score - scored[1].Score < EmailExtractionConstants.AmbiguityMargin)
        {
            return null;
        }

        return best.Candidate;
    }

    public static T? SelectUniqueCourse<T>(
        IReadOnlyList<T> courses,
        Func<T, string?> nameSelector,
        Func<T, string?> codeSelector,
        string? hint)
        where T : class
    {
        if (courses.Count == 0 || string.IsNullOrWhiteSpace(hint))
        {
            return null;
        }

        var normalizedHint = NormalizeText(hint);
        if (normalizedHint.Length == 0)
        {
            return null;
        }

        var hintTokens = Tokenize(hint).ToHashSet(StringComparer.Ordinal);
        var scored = courses
            .Select(c => new
            {
                Course = c,
                Score = ScoreCourse(nameSelector(c), codeSelector(c), normalizedHint, hintTokens),
            })
            .OrderByDescending(s => s.Score)
            .ToList();

        var best = scored[0];
        if (best.Score < EmailExtractionConstants.CourseMatchThreshold)
        {
            return null;
        }

        if (scored.Count > 1
            && best.Score - scored[1].Score < EmailExtractionConstants.AmbiguityMargin)
        {
            return null;
        }

        return best.Course;
    }

    private static double ScoreCourse(
        string? name,
        string? code,
        string normalizedHint,
        HashSet<string> hintTokens)
    {
        if (string.IsNullOrWhiteSpace(code) && string.IsNullOrWhiteSpace(name))
        {
            return 0;
        }

        var normalizedCode = NormalizeText(code);
        if (normalizedCode.Length > 0 && string.Equals(normalizedCode, normalizedHint, StringComparison.Ordinal))
        {
            return 1;
        }

        var score = Math.Max(TitleSimilarity(name, normalizedHint), TitleSimilarity(code, normalizedHint));
        if (normalizedCode.Length > 0)
        {
            var codeTokens = Tokenize(code);
            if (codeTokens.Count > 0 && codeTokens.All(hintTokens.Contains))
            {
                score = Math.Max(score, 0.9);
            }
        }

        return score;
    }
}
