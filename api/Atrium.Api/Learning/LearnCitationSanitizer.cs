using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Atrium.Api.Chat;

namespace Atrium.Api.Learning;

/// <summary>
/// Pure Markdown link normalization, citation validation, and web-citation extraction
/// helpers shared across Learn textbook publishing, Reference Note saving, and web tool calls.
/// </summary>
public static partial class LearnCitationSanitizer
{
    private const int MaxCitationTitleLength = 180;

    [GeneratedRegex(@"^(`{3,}|~{3,})", RegexOptions.CultureInvariant)]
    private static partial Regex FenceStartRegex();

    [GeneratedRegex(@"^(?:atrium://|https?://|mailto:|www\.)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex LinkProtocolRegex();

    [GeneratedRegex(@"^(\S+)\s+(?:""[^""]*""|'[^']*')$", RegexOptions.CultureInvariant)]
    private static partial Regex QuotedTitleRegex();

    [GeneratedRegex(@"\[([^\]]+)\]\((atrium://[^)\s]+|https?://[^)\s]+)\)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NormalizedMarkdownLinkRegex();

    public static Guid DeterministicWebId(string canonicalUrl)
    {
        ArgumentNullException.ThrowIfNull(canonicalUrl);
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes("atrium:web:" + canonicalUrl.Trim().ToLowerInvariant()));
        var guidBytes = new byte[16];
        Array.Copy(bytes, guidBytes, 16);
        return new Guid(guidBytes);
    }

    public static bool TryCreateWebCitation(string? rawUrl, string? title, out ChatCitationDto citation)
    {
        citation = default!;
        if (string.IsNullOrWhiteSpace(rawUrl)) return false;

        var trimmed = rawUrl.Trim();
        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            || string.IsNullOrWhiteSpace(uri.Host))
        {
            return false;
        }

        var canonicalUrl = uri.AbsoluteUri;
        var host = uri.Host.StartsWith("www.", StringComparison.OrdinalIgnoreCase)
            ? uri.Host[4..]
            : uri.Host;
        var resolvedTitle = string.IsNullOrWhiteSpace(title) ? host : title.Trim();
        if (resolvedTitle.Length > MaxCitationTitleLength)
        {
            resolvedTitle = resolvedTitle[..MaxCitationTitleLength].TrimEnd();
        }

        citation = new ChatCitationDto(
            "web",
            DeterministicWebId(canonicalUrl),
            resolvedTitle,
            host,
            null,
            canonicalUrl);
        return true;
    }

    /// <summary>
    /// Repairs common LLM-generated Markdown link syntax defects outside fenced and inline code:
    /// escaped brackets (\[label\](url)), stray spaces ([label] (url)), and unencoded spaces
    /// or inner parentheses in atrium:// and http(s):// destinations.
    /// </summary>
    public static string NormalizeMarkdownLinks(string markdown)
    {
        if (string.IsNullOrEmpty(markdown) || (!markdown.Contains('[', StringComparison.Ordinal) && !markdown.Contains('(', StringComparison.Ordinal)))
        {
            return markdown;
        }

        var lines = markdown.Split('\n');
        var inCodeFence = false;
        var fenceChar = '\0';
        var fenceLen = 0;

        for (var idx = 0; idx < lines.Length; idx++)
        {
            var line = lines[idx];
            var trimmed = line.Trim();
            var fenceMatch = FenceStartRegex().Match(trimmed);
            if (fenceMatch.Success)
            {
                var ch = fenceMatch.Groups[1].Value[0];
                var len = fenceMatch.Groups[1].Value.Length;
                if (!inCodeFence)
                {
                    inCodeFence = true;
                    fenceChar = ch;
                    fenceLen = len;
                }
                else if (ch == fenceChar && len >= fenceLen)
                {
                    inCodeFence = false;
                }

                continue;
            }

            if (!inCodeFence)
            {
                lines[idx] = NormalizeMarkdownLinksLine(line);
            }
        }

        return string.Join('\n', lines);
    }

    public static (HashSet<Guid> NoteIds, HashSet<Guid> ArtifactIds) ExtractReferencedAtriumIds(string markdown)
    {
        var noteIds = new HashSet<Guid>();
        var artifactIds = new HashSet<Guid>();
        if (string.IsNullOrWhiteSpace(markdown))
        {
            return (noteIds, artifactIds);
        }

        var normalized = NormalizeMarkdownLinks(markdown);
        ForEachNonCodeLine(normalized, line =>
        {
            var codeSpans = FindInlineCodeSpans(line);
            foreach (Match m in NormalizedMarkdownLinkRegex().Matches(line))
            {
                if (IsInsideSpan(m.Index, codeSpans)) continue;
                var url = m.Groups[2].Value;
                if (TryParseAtriumEntityRef(url, out var kind, out var id))
                {
                    if (kind == "note") noteIds.Add(id);
                    else if (kind == "pdf") artifactIds.Add(id);
                }
            }
        });

        return (noteIds, artifactIds);
    }

    /// <summary>
    /// Removes inline atrium://note/&lt;id&gt; and atrium://pdf/&lt;id&gt; citation links whose IDs
    /// are not present in the verified, non-empty, in-scope ID sets.
    /// </summary>
    public static string StripInvalidAtriumCitations(
        string markdown,
        IReadOnlySet<Guid> validNoteIds,
        IReadOnlySet<Guid> validArtifactIds)
    {
        ArgumentNullException.ThrowIfNull(validNoteIds);
        ArgumentNullException.ThrowIfNull(validArtifactIds);

        if (string.IsNullOrWhiteSpace(markdown) || !markdown.Contains("atrium://", StringComparison.OrdinalIgnoreCase))
        {
            return markdown;
        }

        var lines = markdown.Split('\n');
        var inCodeFence = false;
        var fenceChar = '\0';
        var fenceLen = 0;

        for (var idx = 0; idx < lines.Length; idx++)
        {
            var line = lines[idx];
            var trimmed = line.Trim();
            var fenceMatch = FenceStartRegex().Match(trimmed);
            if (fenceMatch.Success)
            {
                var ch = fenceMatch.Groups[1].Value[0];
                var len = fenceMatch.Groups[1].Value.Length;
                if (!inCodeFence)
                {
                    inCodeFence = true;
                    fenceChar = ch;
                    fenceLen = len;
                }
                else if (ch == fenceChar && len >= fenceLen)
                {
                    inCodeFence = false;
                }

                continue;
            }

            if (inCodeFence || !line.Contains("atrium://", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var codeSpans = FindInlineCodeSpans(line);
            var replaced = NormalizedMarkdownLinkRegex().Replace(line, m =>
            {
                if (IsInsideSpan(m.Index, codeSpans)) return m.Value;
                var url = m.Groups[2].Value;
                if (!url.StartsWith("atrium://", StringComparison.OrdinalIgnoreCase))
                {
                    return m.Value;
                }

                if (url.StartsWith("atrium://web", StringComparison.OrdinalIgnoreCase))
                {
                    return m.Value;
                }

                if (TryParseAtriumEntityRef(url, out var kind, out var id))
                {
                    var isValid = kind == "note"
                        ? validNoteIds.Contains(id)
                        : kind == "pdf" && validArtifactIds.Contains(id);
                    return isValid ? m.Value : string.Empty;
                }

                // Malformed atrium:// note/pdf citation (e.g. non-GUID hallucinated ID)
                return string.Empty;
            });

            if (!string.Equals(replaced, line, StringComparison.Ordinal))
            {
                // Clean up awkward spacing left after removing an inline citation token
                replaced = Regex.Replace(replaced, @"[ \t]{2,}", " ");
                replaced = Regex.Replace(replaced, @"[ \t]+([.,;:!?])", "$1");
                lines[idx] = replaced.TrimEnd();
            }
        }

        return string.Join('\n', lines);
    }

    /// <summary>
    /// Extracts verified http(s) web citations from atrium://web links and standard Markdown
    /// external links outside fenced and inline code blocks.
    /// </summary>
    public static List<ChatCitationDto> ExtractWebCitations(string markdown)
    {
        var results = new List<ChatCitationDto>();
        if (string.IsNullOrWhiteSpace(markdown))
        {
            return results;
        }

        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var normalized = NormalizeMarkdownLinks(markdown);

        ForEachNonCodeLine(normalized, line =>
        {
            var codeSpans = FindInlineCodeSpans(line);
            foreach (Match m in NormalizedMarkdownLinkRegex().Matches(line))
            {
                if (IsInsideSpan(m.Index, codeSpans)) continue;
                // Skip image syntax ![alt](url)
                if (m.Index > 0 && line[m.Index - 1] == '!') continue;

                var label = m.Groups[1].Value.Trim();
                var dest = m.Groups[2].Value.Trim();

                if (dest.StartsWith("atrium://web", StringComparison.OrdinalIgnoreCase))
                {
                    if (TryParseAtriumWebLink(dest, label, out var webCit)
                        && !string.IsNullOrWhiteSpace(webCit.Url)
                        && seen.Add(webCit.Url))
                    {
                        results.Add(webCit);
                    }
                }
                else if (dest.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                    || dest.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                {
                    if (TryCreateWebCitation(dest, label, out var webCit)
                        && !string.IsNullOrWhiteSpace(webCit.Url)
                        && seen.Add(webCit.Url))
                    {
                        results.Add(webCit);
                    }
                }
            }
        });

        return results;
    }

    private static bool TryParseAtriumEntityRef(string rawUrl, out string kind, out Guid id)
    {
        kind = string.Empty;
        id = Guid.Empty;
        if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri)
            || !string.Equals(uri.Scheme, "atrium", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var host = uri.Host.ToLowerInvariant();
        if (host is not ("note" or "pdf" or "artifact"))
        {
            return false;
        }

        var path = uri.AbsolutePath.Trim('/');
        if (!Guid.TryParse(path, out id))
        {
            return false;
        }

        kind = host == "note" ? "note" : "pdf";
        return true;
    }

    private static bool TryParseAtriumWebLink(string rawUrl, string fallbackLabel, out ChatCitationDto citation)
    {
        citation = default!;
        if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri)
            || !string.Equals(uri.Scheme, "atrium", StringComparison.OrdinalIgnoreCase)
            || !string.Equals(uri.Host, "web", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var query = uri.Query.TrimStart('?');
        string? targetUrl = null;
        string? title = null;
        foreach (var pair in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var eq = pair.IndexOf('=', StringComparison.Ordinal);
            if (eq <= 0) continue;
            var key = Uri.UnescapeDataString(pair[..eq]).Trim();
            var value = Uri.UnescapeDataString(pair[(eq + 1)..].Replace('+', ' ')).Trim();
            if (string.Equals(key, "url", StringComparison.OrdinalIgnoreCase))
            {
                targetUrl = value;
            }
            else if (string.Equals(key, "title", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(value))
            {
                title = value;
            }
        }

        return TryCreateWebCitation(targetUrl, title ?? fallbackLabel, out citation);
    }

    private static string NormalizeMarkdownLinksLine(string line)
    {
        if (!line.Contains('[', StringComparison.Ordinal) || !line.Contains('(', StringComparison.Ordinal))
        {
            return line;
        }

        var codeSpans = FindInlineCodeSpans(line);
        var sb = new StringBuilder(line.Length);
        var cursor = 0;

        for (var i = 0; i < line.Length;)
        {
            if (IsInsideSpan(i, codeSpans) || line[i] != '[')
            {
                i++;
                continue;
            }

            var escapedOpen = HasOddLeadingBackslashes(line, i);
            var openTokenStart = escapedOpen ? i - 1 : i;
            if (openTokenStart > 0 && line[openTokenStart - 1] == '!' && !HasOddLeadingBackslashes(line, openTokenStart - 1))
            {
                i++;
                continue;
            }

            var closing = FindMatchingClosingBracket(line, i, codeSpans);
            if (closing is null)
            {
                i++;
                continue;
            }

            var p = closing.Value.CloseEnd;
            var sawSpaceBeforeParen = false;
            while (p < line.Length && (line[p] == ' ' || line[p] == '\t'))
            {
                sawSpaceBeforeParen = true;
                p++;
            }

            if (p >= line.Length || line[p] != '(' || IsInsideSpan(p, codeSpans))
            {
                i++;
                continue;
            }

            var closeParenIdx = FindBalancedClosingParen(line, p, codeSpans);
            if (closeParenIdx == -1)
            {
                i++;
                continue;
            }

            var rawLabel = line[(i + 1)..closing.Value.CloseStart];
            var rawDest = line[(p + 1)..closeParenIdx];
            var trimmedDest = rawDest.Trim();
            var destCheck = trimmedDest.StartsWith('<') && trimmedDest.EndsWith('>') && trimmedDest.Length >= 2
                ? trimmedDest[1..^1].Trim()
                : trimmedDest;

            if (string.IsNullOrWhiteSpace(rawLabel) || !LinkProtocolRegex().IsMatch(destCheck))
            {
                i++;
                continue;
            }

            var isAtrium = destCheck.StartsWith("atrium://", StringComparison.OrdinalIgnoreCase);
            var normalizedDest = EncodeLinkDestination(rawDest);
            var hasEscapedClose = closing.Value.CloseEnd - closing.Value.CloseStart == 2;
            var needsRepair =
                escapedOpen
                || hasEscapedClose
                || sawSpaceBeforeParen
                || (isAtrium && !string.Equals(normalizedDest, rawDest, StringComparison.Ordinal))
                || (!isAtrium && !string.Equals(normalizedDest, rawDest, StringComparison.Ordinal)
                    && !QuotedTitleRegex().IsMatch(trimmedDest)
                    && trimmedDest.Any(char.IsWhiteSpace));

            if (!needsRepair)
            {
                i = closeParenIdx + 1;
                continue;
            }

            sb.Append(line, cursor, openTokenStart - cursor);
            sb.Append('[').Append(rawLabel).Append("](").Append(normalizedDest).Append(')');
            cursor = closeParenIdx + 1;
            i = closeParenIdx + 1;
        }

        if (cursor == 0)
        {
            return line;
        }

        sb.Append(line, cursor, line.Length - cursor);
        return sb.ToString();
    }

    private static string EncodeLinkDestination(string rawDest)
    {
        var trimmed = rawDest.Trim();
        if (trimmed.Length == 0) return trimmed;

        if (trimmed.StartsWith('<') && trimmed.EndsWith('>') && trimmed.Length >= 2)
        {
            var inner = trimmed[1..^1].Trim();
            if (!LinkProtocolRegex().IsMatch(inner)) return trimmed;
            return inner
                .Replace(" ", "%20", StringComparison.Ordinal)
                .Replace("(", "%28", StringComparison.Ordinal)
                .Replace(")", "%29", StringComparison.Ordinal);
        }

        if (!trimmed.StartsWith("atrium://", StringComparison.OrdinalIgnoreCase) && QuotedTitleRegex().IsMatch(trimmed))
        {
            return trimmed;
        }

        var encoded = trimmed
            .Replace(" ", "%20", StringComparison.Ordinal)
            .Replace("(", "%28", StringComparison.Ordinal)
            .Replace(")", "%29", StringComparison.Ordinal);

        if (encoded.StartsWith("www.", StringComparison.OrdinalIgnoreCase))
        {
            encoded = "https://" + encoded;
        }

        return encoded;
    }

    private static void ForEachNonCodeLine(string markdown, Action<string> visitor)
    {
        var lines = markdown.Split('\n');
        var inCodeFence = false;
        var fenceChar = '\0';
        var fenceLen = 0;

        foreach (var line in lines)
        {
            var trimmed = line.Trim();
            var fenceMatch = FenceStartRegex().Match(trimmed);
            if (fenceMatch.Success)
            {
                var ch = fenceMatch.Groups[1].Value[0];
                var len = fenceMatch.Groups[1].Value.Length;
                if (!inCodeFence)
                {
                    inCodeFence = true;
                    fenceChar = ch;
                    fenceLen = len;
                }
                else if (ch == fenceChar && len >= fenceLen)
                {
                    inCodeFence = false;
                }

                continue;
            }

            if (!inCodeFence)
            {
                visitor(line);
            }
        }
    }

    private static bool HasOddLeadingBackslashes(string text, int index)
    {
        var count = 0;
        for (var i = index - 1; i >= 0 && text[i] == '\\'; i--)
        {
            count++;
        }

        return (count % 2) == 1;
    }

    private static List<(int From, int To)> FindInlineCodeSpans(string line)
    {
        var spans = new List<(int From, int To)>();
        for (var i = 0; i < line.Length;)
        {
            if (line[i] == '`' && !HasOddLeadingBackslashes(line, i))
            {
                var tickLen = 1;
                while (i + tickLen < line.Length && line[i + tickLen] == '`')
                {
                    tickLen++;
                }

                var ticks = new string('`', tickLen);
                var searchPos = i + tickLen;
                var closeIdx = -1;
                while (searchPos < line.Length)
                {
                    var idx = line.IndexOf(ticks, searchPos, StringComparison.Ordinal);
                    if (idx == -1) break;
                    var prevIsTick = idx > i + tickLen && line[idx - 1] == '`';
                    var nextIsTick = idx + tickLen < line.Length && line[idx + tickLen] == '`';
                    if (!prevIsTick && !nextIsTick)
                    {
                        closeIdx = idx;
                        break;
                    }

                    searchPos = idx;
                    while (searchPos < line.Length && line[searchPos] == '`')
                    {
                        searchPos++;
                    }
                }

                if (closeIdx != -1)
                {
                    spans.Add((i, closeIdx + tickLen));
                    i = closeIdx + tickLen;
                    continue;
                }

                i += tickLen;
                continue;
            }

            i++;
        }

        return spans;
    }

    private static bool IsInsideSpan(int pos, List<(int From, int To)> spans)
    {
        foreach (var (from, to) in spans)
        {
            if (pos >= from && pos < to) return true;
        }

        return false;
    }

    private static (int CloseStart, int CloseEnd)? FindMatchingClosingBracket(
        string line,
        int openIdx,
        List<(int From, int To)> codeSpans)
    {
        var depth = 1;
        for (var i = openIdx + 1; i < line.Length; i++)
        {
            if (IsInsideSpan(i, codeSpans)) continue;
            if (line[i] == '[' && !HasOddLeadingBackslashes(line, i))
            {
                depth++;
                continue;
            }

            if (line[i] == ']')
            {
                var escaped = HasOddLeadingBackslashes(line, i);
                depth--;
                if (depth == 0)
                {
                    return (escaped ? i - 1 : i, i + 1);
                }
            }
        }

        return null;
    }

    private static int FindBalancedClosingParen(
        string line,
        int openParenIdx,
        List<(int From, int To)> codeSpans)
    {
        var depth = 1;
        for (var i = openParenIdx + 1; i < line.Length; i++)
        {
            if (IsInsideSpan(i, codeSpans)) continue;
            var ch = line[i];
            if (ch == '\\' && i + 1 < line.Length)
            {
                i++;
                continue;
            }

            if (ch == '(')
            {
                depth++;
            }
            else if (ch == ')')
            {
                depth--;
                if (depth == 0) return i;
            }
        }

        return -1;
    }
}
