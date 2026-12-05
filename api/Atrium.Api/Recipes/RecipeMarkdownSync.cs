using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Atrium.Api.Recipes;

public sealed record RecipeIngredientRenderItem(
    string IngredientName,
    decimal? Quantity,
    string? Unit,
    string? Preparation,
    string? GroupName);

public static partial class RecipeMarkdownSync
{
    public const string StartMarker = "<!-- atrium:ingredients:start -->";
    public const string EndMarker = "<!-- atrium:ingredients:end -->";

    [GeneratedRegex(@"\s+", RegexOptions.CultureInvariant)]
    private static partial Regex WhitespaceRegex();

    public static string NormalizeDisplayName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        return WhitespaceRegex().Replace(raw.Trim(), " ");
    }

    public static string NormalizeIngredientName(string? raw)
    {
        return NormalizeDisplayName(raw).ToLowerInvariant();
    }

    public static string RenderIngredientsBlock(IReadOnlyList<RecipeIngredientRenderItem> items)
    {
        var sb = new StringBuilder();
        sb.AppendLine(StartMarker);
        sb.AppendLine("## Ingredients");

        if (items.Count == 0)
        {
            sb.AppendLine("_No ingredients added yet._");
            sb.Append(EndMarker);
            return sb.ToString();
        }

        var hasGroups = items.Any(i => !string.IsNullOrWhiteSpace(i.GroupName));
        if (!hasGroups)
        {
            foreach (var item in items)
            {
                sb.Append("- ").AppendLine(FormatIngredientLine(item));
            }
        }
        else
        {
            var ungrouped = items.Where(i => string.IsNullOrWhiteSpace(i.GroupName)).ToList();
            foreach (var item in ungrouped)
            {
                sb.Append("- ").AppendLine(FormatIngredientLine(item));
            }

            var groupOrder = new List<string>();
            var grouped = new Dictionary<string, List<RecipeIngredientRenderItem>>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in items)
            {
                if (string.IsNullOrWhiteSpace(item.GroupName)) continue;
                var group = item.GroupName.Trim();
                if (!grouped.TryGetValue(group, out var list))
                {
                    list = [];
                    grouped[group] = list;
                    groupOrder.Add(group);
                }

                list.Add(item);
            }

            for (var g = 0; g < groupOrder.Count; g++)
            {
                if (g > 0 || ungrouped.Count > 0)
                {
                    sb.AppendLine();
                }

                var groupName = groupOrder[g];
                sb.Append("### ").AppendLine(groupName);
                foreach (var item in grouped[groupName])
                {
                    sb.Append("- ").AppendLine(FormatIngredientLine(item));
                }
            }
        }

        sb.Append(EndMarker);
        return sb.ToString();
    }

    public static string SyncIngredientsIntoMarkdown(
        string? rawMarkdown,
        IReadOnlyList<RecipeIngredientRenderItem> items)
    {
        var normalized = (rawMarkdown ?? string.Empty).Replace("\r\n", "\n", StringComparison.Ordinal);
        var renderedBlock = RenderIngredientsBlock(items);

        var startIdx = normalized.IndexOf(StartMarker, StringComparison.Ordinal);
        if (startIdx >= 0)
        {
            var endIdx = normalized.IndexOf(EndMarker, startIdx + StartMarker.Length, StringComparison.Ordinal);
            if (endIdx >= 0)
            {
                var before = normalized[..startIdx];
                var after = normalized[(endIdx + EndMarker.Length)..];
                return before + renderedBlock + after;
            }
        }

        var (frontmatter, body) = SplitFrontmatter(normalized);
        var trimmedBody = body.TrimStart('\n');

        var sb = new StringBuilder();
        if (!string.IsNullOrEmpty(frontmatter))
        {
            sb.Append(frontmatter);
            if (!frontmatter.EndsWith('\n'))
            {
                sb.Append('\n');
            }

            sb.Append('\n');
        }

        sb.Append(renderedBlock);
        if (trimmedBody.Length > 0)
        {
            sb.Append("\n\n");
            sb.Append(trimmedBody);
        }
        else
        {
            sb.Append("\n\n## Instructions\n\n");
        }

        return sb.ToString();
    }

    private static string FormatIngredientLine(RecipeIngredientRenderItem item)
    {
        var parts = new List<string>(4);
        if (item.Quantity.HasValue)
        {
            parts.Add(item.Quantity.Value.ToString("0.###", CultureInfo.InvariantCulture));
        }

        if (!string.IsNullOrWhiteSpace(item.Unit))
        {
            parts.Add(item.Unit.Trim());
        }

        parts.Add(item.IngredientName.Trim());

        var main = string.Join(' ', parts);
        if (!string.IsNullOrWhiteSpace(item.Preparation))
        {
            return $"{main} ({item.Preparation.Trim()})";
        }

        return main;
    }

    private static (string Frontmatter, string Body) SplitFrontmatter(string normalized)
    {
        if (!normalized.StartsWith("---\n", StringComparison.Ordinal))
        {
            return (string.Empty, normalized);
        }

        var lines = normalized.Split('\n');
        for (var i = 1; i < lines.Length; i++)
        {
            var trimmed = lines[i].Trim();
            if (trimmed is "---" or "...")
            {
                var fm = string.Join('\n', lines[..(i + 1)]) + "\n";
                var body = i + 1 < lines.Length ? string.Join('\n', lines[(i + 1)..]) : string.Empty;
                return (fm, body);
            }
        }

        return (string.Empty, normalized);
    }
}
