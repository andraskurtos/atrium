using System.Globalization;
using System.Text;
using System.Text.Json;
using Atrium.Api.Data.Entities;

namespace Atrium.Api.University;

public static class UniversityGradeCalculator
{
    private static readonly JsonSerializerOptions ScaleJsonOptions = new(JsonSerializerDefaults.Web);

    public static readonly IReadOnlyList<GradeScaleBandDto> DefaultHungarianGradeScale =
    [
        new("1", 0m, false),
        new("2", 40m, true),
        new("3", 55m, true),
        new("4", 70m, true),
        new("5", 85m, true),
    ];

    private static readonly Dictionary<string, string> ActivityTypeAliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["lecture"] = "lecture",
        ["lectures"] = "lecture",
        ["practice"] = "practice",
        ["practices"] = "practice",
        ["laboratory"] = "laboratory",
        ["laboratories"] = "laboratory",
        ["lab"] = "laboratory",
        ["labs"] = "laboratory",
        ["homework_assignment"] = "homework_assignment",
        ["homework assignment"] = "homework_assignment",
        ["homework assignments"] = "homework_assignment",
        ["homework"] = "homework_assignment",
        ["homeworks"] = "homework_assignment",
        ["hw"] = "homework_assignment",
        ["hws"] = "homework_assignment",
        ["semester_assignment"] = "semester_assignment",
        ["semester assignment"] = "semester_assignment",
        ["semester assignments"] = "semester_assignment",
        ["semester homework"] = "semester_assignment",
        ["semester hw"] = "semester_assignment",
        ["project"] = "semester_assignment",
        ["projects"] = "semester_assignment",
        ["midterm"] = "midterm",
        ["midterms"] = "midterm",
        ["zh"] = "midterm",
        ["exam"] = "exam",
        ["exams"] = "exam",
        ["final exam"] = "exam",
        ["final_exam"] = "exam",
        ["final"] = "exam",
        ["finals"] = "exam",
    };

    public static decimal? GetEffectiveGradePercent(UniversityActivityItem item)
    {
        ArgumentNullException.ThrowIfNull(item);

        if (item.GradeScore.HasValue && item.GradeMaxScore.HasValue && item.GradeMaxScore.Value > 0m)
        {
            return Math.Round(item.GradeScore.Value / item.GradeMaxScore.Value * 100m, 2, MidpointRounding.AwayFromZero);
        }

        if (item.GradePercent.HasValue)
        {
            return Math.Round(item.GradePercent.Value, 2, MidpointRounding.AwayFromZero);
        }

        return null;
    }

    public static decimal GetEffectivePassingGradePercent(
        UniversityActivityItem item,
        UniversityCourseActivity? activity = null)
    {
        ArgumentNullException.ThrowIfNull(item);

        return item.PassingGradePercent
            ?? activity?.DefaultPassingGradePercent
            ?? item.Activity?.DefaultPassingGradePercent
            ?? UniversityConstants.DefaultPassingGradePercent;
    }

    public static bool? IsGradePassed(
        UniversityActivityItem item,
        UniversityCourseActivity? activity = null)
    {
        var effective = GetEffectiveGradePercent(item);
        if (!effective.HasValue)
        {
            return null;
        }

        var passing = GetEffectivePassingGradePercent(item, activity);
        return effective.Value >= passing;
    }

    public static bool GetEffectiveRequiredForSignature(
        UniversityActivityItem item,
        UniversityCourseActivity? activity = null)
    {
        ArgumentNullException.ThrowIfNull(item);

        if (item.RequiredForSignature.HasValue)
        {
            return item.RequiredForSignature.Value;
        }

        if (activity is not null)
        {
            return activity.RequiredForSignature;
        }

        if (item.Activity is not null)
        {
            return item.Activity.RequiredForSignature;
        }

        return true;
    }

    public static IReadOnlyList<GradeScaleBandDto> ParseGradeScale(string? gradeScaleJson)
    {
        if (string.IsNullOrWhiteSpace(gradeScaleJson))
        {
            return DefaultHungarianGradeScale;
        }

        try
        {
            var parsed = JsonSerializer.Deserialize<List<GradeScaleBandDto>>(gradeScaleJson, ScaleJsonOptions);
            if (parsed is null || parsed.Count == 0)
            {
                return DefaultHungarianGradeScale;
            }

            return parsed
                .Where(b => !string.IsNullOrWhiteSpace(b.Label))
                .Select(b => new GradeScaleBandDto(b.Label.Trim(), Math.Round(b.MinPercent, 2, MidpointRounding.AwayFromZero), b.IsPassing))
                .OrderBy(b => b.MinPercent)
                .ToList();
        }
        catch (JsonException)
        {
            return DefaultHungarianGradeScale;
        }
    }

    public static string? ValidateAndSerializeGradeScale(
        IReadOnlyList<GradeScaleBandDto>? bands,
        out string? serializedJson)
    {
        serializedJson = null;
        if (bands is null)
        {
            return null;
        }

        if (bands.Count == 0 || bands.Count > 20)
        {
            return "Grade scale must have between 1 and 20 grades.";
        }

        var normalized = new List<GradeScaleBandDto>(bands.Count);
        var seenLabels = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var band in bands)
        {
            var label = (band.Label ?? string.Empty).Trim();
            if (string.IsNullOrEmpty(label) || label.Length > 64)
            {
                return "Each grade name must be 1–64 characters.";
            }

            if (!seenLabels.Add(label))
            {
                return $"Duplicate grade name \"{label}\" in grade scale.";
            }

            if (band.MinPercent < 0m || band.MinPercent > 1000m)
            {
                return "Grade minimum percentage must be between 0 and 1000.";
            }

            normalized.Add(new GradeScaleBandDto(
                label,
                Math.Round(band.MinPercent, 2, MidpointRounding.AwayFromZero),
                band.IsPassing));
        }

        var ordered = normalized.OrderBy(b => b.MinPercent).ToList();
        for (var i = 1; i < ordered.Count; i++)
        {
            if (ordered[i].MinPercent == ordered[i - 1].MinPercent)
            {
                return $"Multiple grades share the same minimum percentage ({ordered[i].MinPercent}%).";
            }
        }

        serializedJson = JsonSerializer.Serialize(ordered, ScaleJsonOptions);
        return null;
    }

    public static string? ValidateEquationSyntax(string? equation)
    {
        if (string.IsNullOrWhiteSpace(equation))
        {
            return null;
        }

        var trimmed = equation.Trim();
        if (trimmed.Length > 1000)
        {
            return "Final grade equation must be 1000 characters or fewer.";
        }

        var parseResult = EquationParser.Parse(trimmed);
        return parseResult.Error;
    }

    public static GradeScaleBandDto? ResolveGrade(
        IReadOnlyList<GradeScaleBandDto> scale,
        decimal? percent)
    {
        if (!percent.HasValue || scale.Count == 0)
        {
            return null;
        }

        GradeScaleBandDto? matched = null;
        foreach (var band in scale)
        {
            if (percent.Value >= band.MinPercent)
            {
                matched = band;
            }
            else
            {
                break;
            }
        }

        return matched ?? scale[0];
    }

    public static SignatureSummaryDto CalculateSignature(UniversityCourse course)
    {
        ArgumentNullException.ThrowIfNull(course);

        var checks = new List<SignatureCheckItemDto>();
        var orderedActivities = course.Activities
            .OrderBy(a => a.SortOrder)
            .ThenBy(a => a.CreatedAt)
            .ToList();

        foreach (var activity in orderedActivities)
        {
            var activityLabel = activity.Title ?? UniversityConstants.GetDefaultActivityLabel(activity.ActivityType);

            if (activity.RequiredForSignature)
            {
                var attendance = UniversityAttendanceCalculator.Calculate(activity);
                if (attendance.SupportsAttendance && attendance.HasRequirement)
                {
                    var (attStatus, attDetail) = attendance.Status switch
                    {
                        "met" => ("passed", $"{attendance.AttendedCount}/{attendance.RequiredCount} attended"),
                        "impossible" => ("failed", $"{attendance.AttendedCount}/{attendance.RequiredCount} · cannot reach minimum"),
                        "at_risk" => ("at_risk", $"{attendance.AttendedCount}/{attendance.RequiredCount} · {attendance.RemainingRequired} left"),
                        "no_data" => ("pending", $"Min {attendance.MinAttendancePercent}% · no sessions yet"),
                        _ => ("pending", $"{attendance.AttendedCount}/{attendance.RequiredCount} · {attendance.RemainingRequired} left"),
                    };

                    checks.Add(new SignatureCheckItemDto(
                        Kind: "attendance",
                        Label: $"{activityLabel} attendance",
                        ActivityId: activity.Id,
                        ItemId: null,
                        Status: attStatus,
                        Detail: attDetail));
                }
            }

            var orderedItems = activity.Items
                .OrderBy(i => i.SequenceNumber ?? int.MaxValue)
                .ThenBy(i => i.CreatedAt)
                .ToList();

            var activityHasAnyGraded = orderedItems.Any(i => GetEffectiveGradePercent(i).HasValue);
            var isAssessmentType = activity.ActivityType is "midterm" or "semester_assignment";
            var propagateGradedSiblings = activityHasAnyGraded
                && activity.ActivityType is not ("lecture" or "practice");

            foreach (var item in orderedItems)
            {
                var itemRequired = GetEffectiveRequiredForSignature(item, activity);
                if (!itemRequired)
                {
                    continue;
                }

                var effectiveGrade = GetEffectiveGradePercent(item);
                var explicitlyRequiredOnItem = item.RequiredForSignature == true;
                var shouldTrackItemGrade = effectiveGrade.HasValue
                    || explicitlyRequiredOnItem
                    || propagateGradedSiblings
                    || isAssessmentType;

                if (!shouldTrackItemGrade)
                {
                    continue;
                }

                var passing = GetEffectivePassingGradePercent(item, activity);
                if (effectiveGrade.HasValue)
                {
                    var passed = effectiveGrade.Value >= passing;
                    var scorePart = item.GradeScore.HasValue && item.GradeMaxScore.HasValue
                        ? string.Create(CultureInfo.InvariantCulture, $"{FormatNumber(item.GradeScore.Value)}/{FormatNumber(item.GradeMaxScore.Value)} · ")
                        : string.Empty;
                    var detail = string.Create(
                        CultureInfo.InvariantCulture,
                        $"{scorePart}{FormatNumber(effectiveGrade.Value)}% (min {FormatNumber(passing)}%)");

                    checks.Add(new SignatureCheckItemDto(
                        Kind: "grade",
                        Label: item.Title,
                        ActivityId: activity.Id,
                        ItemId: item.Id,
                        Status: passed ? "passed" : "failed",
                        Detail: detail));
                }
                else
                {
                    var detail = string.Create(
                        CultureInfo.InvariantCulture,
                        $"Not graded · min {FormatNumber(passing)}%");

                    checks.Add(new SignatureCheckItemDto(
                        Kind: "grade",
                        Label: item.Title,
                        ActivityId: activity.Id,
                        ItemId: item.Id,
                        Status: "pending",
                        Detail: detail));
                }
            }
        }

        if (checks.Count == 0)
        {
            return new SignatureSummaryDto("not_configured", 0, 0, 0, 0, checks);
        }

        var passedCount = checks.Count(c => c.Status == "passed");
        var failedCount = checks.Count(c => c.Status == "failed");
        var atRiskCount = checks.Count(c => c.Status == "at_risk");
        var pendingCount = checks.Count(c => c.Status is "pending" or "at_risk");

        string status;
        if (failedCount > 0)
        {
            status = "failed";
        }
        else if (pendingCount == 0)
        {
            status = "earned";
        }
        else if (atRiskCount > 0)
        {
            status = "at_risk";
        }
        else
        {
            status = "in_progress";
        }

        return new SignatureSummaryDto(status, passedCount, failedCount, pendingCount, checks.Count, checks);
    }

    public static CourseGradeSummaryDto CalculateCourseSummary(UniversityCourse course)
    {
        ArgumentNullException.ThrowIfNull(course);

        var scale = ParseGradeScale(course.GradeScaleJson);
        var signature = CalculateSignature(course);

        var allItems = course.Activities.SelectMany(a => a.Items).ToList();
        var allGradedPercents = allItems
            .Select(GetEffectiveGradePercent)
            .Where(p => p.HasValue)
            .Select(p => p!.Value)
            .ToList();

        var targetBand = string.IsNullOrWhiteSpace(course.TargetGradeLabel)
            ? null
            : scale.FirstOrDefault(b => string.Equals(b.Label, course.TargetGradeLabel.Trim(), StringComparison.OrdinalIgnoreCase));

        var equation = string.IsNullOrWhiteSpace(course.FinalGradeEquation)
            ? null
            : course.FinalGradeEquation.Trim();

        if (equation is null)
        {
            decimal? avgPercent = allGradedPercents.Count > 0
                ? Round1(allGradedPercents.Average())
                : null;
            var avgGrade = ResolveGrade(scale, avgPercent);
            var targetStatus = targetBand is null ? "not_set" : "no_equation";

            return new CourseGradeSummaryDto(
                HasEquation: false,
                Equation: null,
                EquationError: null,
                GradeScale: scale,
                CurrentPercent: avgPercent,
                ProjectedPercent: avgPercent,
                MaxPossiblePercent: null,
                CurrentGrade: avgGrade,
                ProjectedGrade: avgGrade,
                MaxPossibleGrade: null,
                GradedItemCount: allGradedPercents.Count,
                TotalTrackedItemCount: allItems.Count,
                TargetGradeLabel: targetBand?.Label,
                TargetMinPercent: targetBand?.MinPercent,
                TargetStatus: targetStatus,
                MinimumRequiredAveragePercent: null,
                RemainingUngradedLabels: [],
                Signature: signature);
        }

        var parsed = EquationParser.Parse(equation);
        if (parsed.Error is not null || parsed.Root is null)
        {
            return new CourseGradeSummaryDto(
                HasEquation: true,
                Equation: equation,
                EquationError: parsed.Error ?? "Invalid equation.",
                GradeScale: scale,
                CurrentPercent: null,
                ProjectedPercent: null,
                MaxPossiblePercent: null,
                CurrentGrade: null,
                ProjectedGrade: null,
                MaxPossibleGrade: null,
                GradedItemCount: allGradedPercents.Count,
                TotalTrackedItemCount: allItems.Count,
                TargetGradeLabel: targetBand?.Label,
                TargetMinPercent: targetBand?.MinPercent,
                TargetStatus: targetBand is null ? "not_set" : "no_equation",
                MinimumRequiredAveragePercent: null,
                RemainingUngradedLabels: [],
                Signature: signature);
        }

        var context = new EvaluationContext(course);
        var currentEval = parsed.Root.EvaluateScalar(context, ungradedFill: 0m, collectRefs: true);
        if (currentEval.Error is not null)
        {
            return new CourseGradeSummaryDto(
                HasEquation: true,
                Equation: equation,
                EquationError: currentEval.Error,
                GradeScale: scale,
                CurrentPercent: null,
                ProjectedPercent: null,
                MaxPossiblePercent: null,
                CurrentGrade: null,
                ProjectedGrade: null,
                MaxPossibleGrade: null,
                GradedItemCount: allGradedPercents.Count,
                TotalTrackedItemCount: allItems.Count,
                TargetGradeLabel: targetBand?.Label,
                TargetMinPercent: targetBand?.MinPercent,
                TargetStatus: targetBand is null ? "not_set" : "no_equation",
                MinimumRequiredAveragePercent: null,
                RemainingUngradedLabels: [],
                Signature: signature);
        }

        var maxEval = parsed.Root.EvaluateScalar(context, ungradedFill: 100m, collectRefs: false);
        decimal? projectedRaw = null;
        if (context.ReferencedGradedPercents.Count > 0)
        {
            var pace = context.ReferencedGradedPercents.Average();
            var projEval = parsed.Root.EvaluateScalar(context, ungradedFill: pace, collectRefs: false);
            if (projEval.Error is null)
            {
                projectedRaw = projEval.Value;
            }
        }

        var currentPercent = Round1(currentEval.Value);
        var projectedPercent = projectedRaw.HasValue ? Round1(projectedRaw.Value) : (decimal?)null;
        var maxPossiblePercent = maxEval.Error is null ? Round1(maxEval.Value) : (decimal?)null;

        string targetStatusResult = "not_set";
        decimal? minRequiredAverage = null;
        var remainingLabels = context.RemainingUngradedLabels;

        if (targetBand is not null)
        {
            var targetMin = targetBand.MinPercent;
            if (currentEval.Value >= targetMin)
            {
                targetStatusResult = "achieved";
                minRequiredAverage = 0m;
            }
            else if (maxEval.Error is not null || maxEval.Value < targetMin)
            {
                targetStatusResult = "impossible";
                minRequiredAverage = null;
            }
            else
            {
                targetStatusResult = "achievable";
                var lo = 0m;
                var hi = 100m;
                for (var iter = 0; iter < 32; iter++)
                {
                    var mid = (lo + hi) / 2m;
                    var midEval = parsed.Root.EvaluateScalar(context, ungradedFill: mid, collectRefs: false);
                    if (midEval.Error is null && midEval.Value >= targetMin)
                    {
                        hi = mid;
                    }
                    else
                    {
                        lo = mid;
                    }
                }

                var candidate = Math.Floor(hi * 10m) / 10m;
                var candidateEval = parsed.Root.EvaluateScalar(context, ungradedFill: candidate, collectRefs: false);
                var roundedUp = candidateEval.Error is null && candidateEval.Value >= targetMin
                    ? candidate
                    : Math.Min(100m, candidate + 0.1m);
                minRequiredAverage = roundedUp;
            }
        }

        return new CourseGradeSummaryDto(
            HasEquation: true,
            Equation: equation,
            EquationError: null,
            GradeScale: scale,
            CurrentPercent: currentPercent,
            ProjectedPercent: projectedPercent,
            MaxPossiblePercent: maxPossiblePercent,
            CurrentGrade: ResolveGrade(scale, currentEval.Value),
            ProjectedGrade: ResolveGrade(scale, projectedRaw),
            MaxPossibleGrade: maxEval.Error is null ? ResolveGrade(scale, maxEval.Value) : null,
            GradedItemCount: context.ReferencedGradedCount,
            TotalTrackedItemCount: context.ReferencedTotalSlotCount,
            TargetGradeLabel: targetBand?.Label,
            TargetMinPercent: targetBand?.MinPercent,
            TargetStatus: targetStatusResult,
            MinimumRequiredAveragePercent: minRequiredAverage,
            RemainingUngradedLabels: remainingLabels,
            Signature: signature);
    }

    private static decimal Round1(decimal value) =>
        Math.Round(value, 1, MidpointRounding.AwayFromZero);

    private static string FormatNumber(decimal value) =>
        value.ToString("0.##", CultureInfo.InvariantCulture);

    // -------------------------------------------------------------------------
    // Reference resolution & evaluation context
    // -------------------------------------------------------------------------

    private sealed class EvaluationContext
    {
        private readonly UniversityCourse _course;
        private readonly HashSet<string> _recordedRefKeys = new(StringComparer.OrdinalIgnoreCase);

        public List<decimal> ReferencedGradedPercents { get; } = [];
        public List<string> RemainingUngradedLabels { get; } = [];
        public int ReferencedGradedCount { get; private set; }
        public int ReferencedTotalSlotCount { get; private set; }

        public EvaluationContext(UniversityCourse course)
        {
            _course = course;
        }

        public (List<decimal>? Values, string? Error) ResolveReferenceValues(
            string rawName,
            int? explicitTotalSlots,
            decimal ungradedFill,
            bool collectRefs)
        {
            var normalized = NormalizeName(rawName);
            if (string.IsNullOrEmpty(normalized))
            {
                return (null, "Empty activity reference.");
            }

            // 1. Match activities by custom title
            var matchedActivities = _course.Activities
                .Where(a => !string.IsNullOrWhiteSpace(a.Title)
                    && string.Equals(NormalizeName(a.Title!), normalized, StringComparison.OrdinalIgnoreCase))
                .ToList();

            // 2. Match activities by ActivityType or known alias
            if (matchedActivities.Count == 0)
            {
                var targetType = ActivityTypeAliases.TryGetValue(normalized, out var mappedType)
                    ? mappedType
                    : normalized.Replace(' ', '_');

                matchedActivities = _course.Activities
                    .Where(a => string.Equals(a.ActivityType, targetType, StringComparison.OrdinalIgnoreCase))
                    .ToList();
            }

            if (matchedActivities.Count > 0)
            {
                var items = matchedActivities
                    .SelectMany(a => a.Items)
                    .OrderBy(i => i.SequenceNumber ?? int.MaxValue)
                    .ThenBy(i => i.CreatedAt)
                    .ToList();

                var plannedSum = matchedActivities
                    .Where(a => a.PlannedTotalCount.HasValue)
                    .Sum(a => a.PlannedTotalCount!.Value);

                var defaultLabel = matchedActivities.Count == 1
                    ? (matchedActivities[0].Title ?? UniversityConstants.GetDefaultActivityLabel(matchedActivities[0].ActivityType))
                    : UniversityConstants.GetDefaultActivityLabel(matchedActivities[0].ActivityType);

                var totalSlots = Math.Max(
                    items.Count,
                    explicitTotalSlots ?? (plannedSum > 0 ? plannedSum : Math.Max(1, items.Count)));

                var values = new List<decimal>(totalSlots);
                var refKey = $"act:{string.Join(',', matchedActivities.Select(a => a.Id))}:{totalSlots}";
                var shouldRecord = collectRefs && _recordedRefKeys.Add(refKey);

                foreach (var item in items)
                {
                    var eff = GetEffectiveGradePercent(item);
                    if (eff.HasValue)
                    {
                        values.Add(eff.Value);
                        if (shouldRecord)
                        {
                            ReferencedGradedPercents.Add(eff.Value);
                            ReferencedGradedCount++;
                            ReferencedTotalSlotCount++;
                        }
                    }
                    else
                    {
                        values.Add(ungradedFill);
                        if (shouldRecord)
                        {
                            RemainingUngradedLabels.Add(item.Title);
                            ReferencedTotalSlotCount++;
                        }
                    }
                }

                var missingSlots = totalSlots - items.Count;
                for (var s = 0; s < missingSlots; s++)
                {
                    values.Add(ungradedFill);
                    if (shouldRecord)
                    {
                        var slotLabel = missingSlots == 1 && items.Count == 0
                            ? defaultLabel
                            : string.Create(CultureInfo.InvariantCulture, $"{defaultLabel} #{items.Count + s + 1}");
                        RemainingUngradedLabels.Add(slotLabel);
                        ReferencedTotalSlotCount++;
                    }
                }

                return (values, null);
            }

            // 3. Match individual item by title
            var matchedItems = _course.Activities
                .SelectMany(a => a.Items)
                .Where(i => string.Equals(NormalizeName(i.Title), normalized, StringComparison.OrdinalIgnoreCase))
                .ToList();

            if (matchedItems.Count > 0)
            {
                var refKey = $"item:{string.Join(',', matchedItems.Select(i => i.Id))}";
                var shouldRecord = collectRefs && _recordedRefKeys.Add(refKey);
                var values = new List<decimal>(matchedItems.Count);
                foreach (var item in matchedItems)
                {
                    var eff = GetEffectiveGradePercent(item);
                    if (eff.HasValue)
                    {
                        values.Add(eff.Value);
                        if (shouldRecord)
                        {
                            ReferencedGradedPercents.Add(eff.Value);
                            ReferencedGradedCount++;
                            ReferencedTotalSlotCount++;
                        }
                    }
                    else
                    {
                        values.Add(ungradedFill);
                        if (shouldRecord)
                        {
                            RemainingUngradedLabels.Add(item.Title);
                            ReferencedTotalSlotCount++;
                        }
                    }
                }

                return (values, null);
            }

            var available = _course.Activities
                .Select(a => a.Title ?? UniversityConstants.GetDefaultActivityLabel(a.ActivityType))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            var hint = available.Count > 0
                ? $" Available: {string.Join(", ", available)}."
                : " Add activities to this course first.";

            return (null, $"Unknown activity or item \"{rawName}\".{hint}");
        }

        private static string NormalizeName(string input)
        {
            var sb = new StringBuilder(input.Length);
            var prevSpace = false;
            foreach (var ch in input.Trim())
            {
                if (char.IsWhiteSpace(ch) || ch == '_')
                {
                    if (!prevSpace && sb.Length > 0)
                    {
                        sb.Append(' ');
                        prevSpace = true;
                    }
                }
                else
                {
                    sb.Append(char.ToLowerInvariant(ch));
                    prevSpace = false;
                }
            }

            return sb.ToString().Trim();
        }
    }

    // -------------------------------------------------------------------------
    // Recursive-descent equation lexer, AST, and parser
    // -------------------------------------------------------------------------

    private enum TokenKind
    {
        Number,
        Word,
        QuotedString,
        Plus,
        Minus,
        Star,
        Slash,
        Percent,
        LParen,
        RParen,
        Comma,
        Eof,
    }

    private readonly record struct Token(TokenKind Kind, string Text, decimal NumericValue = 0m);

    private readonly record struct EvalResult(decimal Value, string? Error)
    {
        public static EvalResult Ok(decimal value) => new(value, null);
        public static EvalResult Fail(string error) => new(0m, error);
    }

    private abstract class ExprNode
    {
        public abstract EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs);

        public virtual (List<decimal>? Values, string? Error) EvaluateList(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var scalar = EvaluateScalar(ctx, ungradedFill, collectRefs);
            if (scalar.Error is not null)
            {
                return (null, scalar.Error);
            }

            return ([scalar.Value], null);
        }
    }

    private sealed class NumberNode(decimal value) : ExprNode
    {
        public override EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs) =>
            EvalResult.Ok(value);
    }

    private sealed class UnaryNode(char op, ExprNode operand) : ExprNode
    {
        public override EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var inner = operand.EvaluateScalar(ctx, ungradedFill, collectRefs);
            if (inner.Error is not null) return inner;
            return op == '-' ? EvalResult.Ok(-inner.Value) : inner;
        }
    }

    private sealed class BinaryNode(char op, ExprNode left, ExprNode right) : ExprNode
    {
        public override EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var l = left.EvaluateScalar(ctx, ungradedFill, collectRefs);
            if (l.Error is not null) return l;

            var r = right.EvaluateScalar(ctx, ungradedFill, collectRefs);
            if (r.Error is not null) return r;

            try
            {
                return op switch
                {
                    '+' => EvalResult.Ok(l.Value + r.Value),
                    '-' => EvalResult.Ok(l.Value - r.Value),
                    '*' => EvalResult.Ok(l.Value * r.Value),
                    '/' => r.Value == 0m
                        ? EvalResult.Fail("Division by zero in equation.")
                        : EvalResult.Ok(l.Value / r.Value),
                    _ => EvalResult.Fail($"Unsupported operator '{op}'."),
                };
            }
            catch (OverflowException)
            {
                return EvalResult.Fail("Equation result overflowed.");
            }
        }
    }

    private sealed class ReferenceNode(string name) : ExprNode
    {
        public override (List<decimal>? Values, string? Error) EvaluateList(EvaluationContext ctx, decimal ungradedFill, bool collectRefs) =>
            ctx.ResolveReferenceValues(name, explicitTotalSlots: null, ungradedFill, collectRefs);

        public override EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var (values, error) = EvaluateList(ctx, ungradedFill, collectRefs);
            if (error is not null) return EvalResult.Fail(error);
            if (values is null || values.Count == 0) return EvalResult.Ok(0m);
            return EvalResult.Ok(values.Average());
        }
    }

    private enum SelectorMode
    {
        Best,
        Worst,
        Drop,
    }

    private sealed class SelectorNode(SelectorMode mode, int count, int? totalSlots, string referenceName) : ExprNode
    {
        public override (List<decimal>? Values, string? Error) EvaluateList(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var (values, error) = ctx.ResolveReferenceValues(referenceName, totalSlots, ungradedFill, collectRefs);
            if (error is not null || values is null)
            {
                return (null, error ?? "Failed to resolve reference.");
            }

            if (values.Count == 0)
            {
                return ([], null);
            }

            List<decimal> selected = mode switch
            {
                SelectorMode.Best => values
                    .OrderByDescending(v => v)
                    .Take(Math.Min(count, values.Count))
                    .ToList(),
                SelectorMode.Worst => values
                    .OrderBy(v => v)
                    .Take(Math.Min(count, values.Count))
                    .ToList(),
                SelectorMode.Drop => values
                    .OrderBy(v => v)
                    .Skip(Math.Min(count, values.Count))
                    .ToList(),
                _ => values,
            };

            return (selected, null);
        }

        public override EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var (values, error) = EvaluateList(ctx, ungradedFill, collectRefs);
            if (error is not null) return EvalResult.Fail(error);
            if (values is null || values.Count == 0) return EvalResult.Ok(0m);
            return EvalResult.Ok(values.Average());
        }
    }

    private sealed class FunctionCallNode(string name, List<ExprNode> args) : ExprNode
    {
        public override EvalResult EvaluateScalar(EvaluationContext ctx, decimal ungradedFill, bool collectRefs)
        {
            var lower = name.ToLowerInvariant();
            if (lower == "clamp")
            {
                if (args.Count != 3)
                {
                    return EvalResult.Fail("clamp() expects 3 arguments: clamp(value, min, max).");
                }

                var v = args[0].EvaluateScalar(ctx, ungradedFill, collectRefs);
                if (v.Error is not null) return v;
                var lo = args[1].EvaluateScalar(ctx, ungradedFill, collectRefs);
                if (lo.Error is not null) return lo;
                var hi = args[2].EvaluateScalar(ctx, ungradedFill, collectRefs);
                if (hi.Error is not null) return hi;

                return EvalResult.Ok(Math.Clamp(v.Value, Math.Min(lo.Value, hi.Value), Math.Max(lo.Value, hi.Value)));
            }

            var flatValues = new List<decimal>();
            foreach (var arg in args)
            {
                var (vals, err) = arg.EvaluateList(ctx, ungradedFill, collectRefs);
                if (err is not null) return EvalResult.Fail(err);
                if (vals is not null) flatValues.AddRange(vals);
            }

            try
            {
                return lower switch
                {
                    "sum" => EvalResult.Ok(flatValues.Sum()),
                    "avg" or "average" or "mean" => EvalResult.Ok(flatValues.Count > 0 ? flatValues.Average() : 0m),
                    "min" => EvalResult.Ok(flatValues.Count > 0 ? flatValues.Min() : 0m),
                    "max" => EvalResult.Ok(flatValues.Count > 0 ? flatValues.Max() : 0m),
                    "count" => EvalResult.Ok(flatValues.Count),
                    _ => EvalResult.Fail($"Unknown function \"{name}()\"."),
                };
            }
            catch (OverflowException)
            {
                return EvalResult.Fail("Equation result overflowed.");
            }
        }
    }

    private readonly record struct ParseResult(ExprNode? Root, string? Error);

    private sealed class EquationParser
    {
        private readonly List<Token> _tokens;
        private int _pos;

        private EquationParser(List<Token> tokens)
        {
            _tokens = tokens;
        }

        public static ParseResult Parse(string input)
        {
            var (tokens, lexError) = Tokenize(input);
            if (lexError is not null)
            {
                return new ParseResult(null, lexError);
            }

            var parser = new EquationParser(tokens);
            var (node, err) = parser.ParseAdditive();
            if (err is not null)
            {
                return new ParseResult(null, err);
            }

            if (parser.Current.Kind != TokenKind.Eof)
            {
                return new ParseResult(null, $"Unexpected token \"{parser.Current.Text}\".");
            }

            return new ParseResult(node, null);
        }

        private Token Current => _pos < _tokens.Count ? _tokens[_pos] : new Token(TokenKind.Eof, string.Empty);

        private Token Peek(int offset) => _pos + offset < _tokens.Count ? _tokens[_pos + offset] : new Token(TokenKind.Eof, string.Empty);

        private Token Advance()
        {
            var t = Current;
            if (_pos < _tokens.Count) _pos++;
            return t;
        }

        private (ExprNode? Node, string? Error) ParseAdditive()
        {
            var (left, err) = ParseMultiplicative();
            if (err is not null) return (null, err);

            while (Current.Kind is TokenKind.Plus or TokenKind.Minus)
            {
                var op = Advance().Kind == TokenKind.Plus ? '+' : '-';
                var (right, rErr) = ParseMultiplicative();
                if (rErr is not null) return (null, rErr);
                left = new BinaryNode(op, left!, right!);
            }

            return (left, null);
        }

        private (ExprNode? Node, string? Error) ParseMultiplicative()
        {
            var (left, err) = ParseUnary();
            if (err is not null) return (null, err);

            while (Current.Kind is TokenKind.Star or TokenKind.Slash)
            {
                var op = Advance().Kind == TokenKind.Star ? '*' : '/';
                var (right, rErr) = ParseUnary();
                if (rErr is not null) return (null, rErr);
                left = new BinaryNode(op, left!, right!);
            }

            return (left, null);
        }

        private (ExprNode? Node, string? Error) ParseUnary()
        {
            if (Current.Kind is TokenKind.Plus or TokenKind.Minus)
            {
                var op = Advance().Kind == TokenKind.Minus ? '-' : '+';
                var (operand, err) = ParseUnary();
                if (err is not null) return (null, err);
                return (new UnaryNode(op, operand!), null);
            }

            return ParsePrimary();
        }

        private (ExprNode? Node, string? Error) ParsePrimary()
        {
            if (Current.Kind == TokenKind.Number)
            {
                var num = Advance().NumericValue;
                if (Current.Kind == TokenKind.Percent)
                {
                    Advance();
                    num /= 100m;
                }

                return (new NumberNode(num), null);
            }

            if (Current.Kind == TokenKind.LParen)
            {
                Advance();
                var (inner, err) = ParseAdditive();
                if (err is not null) return (null, err);
                if (Current.Kind != TokenKind.RParen)
                {
                    return (null, "Missing closing parenthesis ')'.");
                }

                Advance();
                return (inner, null);
            }

            if (Current.Kind == TokenKind.QuotedString)
            {
                var name = Advance().Text;
                return (new ReferenceNode(name), null);
            }

            if (Current.Kind == TokenKind.Word)
            {
                var word = Current.Text;
                var lower = word.ToLowerInvariant();

                // Selector syntax: "best 3 of 5 labs" / "best 3 labs" / "best(3, labs)" / "best(3, 5, labs)"
                if (lower is "best" or "worst" or "drop")
                {
                    var mode = lower switch
                    {
                        "best" => SelectorMode.Best,
                        "worst" => SelectorMode.Worst,
                        _ => SelectorMode.Drop,
                    };

                    if (Peek(1).Kind == TokenKind.LParen)
                    {
                        return ParseSelectorFunctionCall(mode);
                    }

                    if (Peek(1).Kind == TokenKind.Number)
                    {
                        return ParseNaturalSelector(mode);
                    }
                }

                // Function call: sum(...), avg(...), min(...), max(...), count(...), clamp(...)
                if (Peek(1).Kind == TokenKind.LParen)
                {
                    Advance(); // function name
                    Advance(); // '('
                    var args = new List<ExprNode>();
                    if (Current.Kind != TokenKind.RParen)
                    {
                        while (true)
                        {
                            var (arg, argErr) = ParseAdditive();
                            if (argErr is not null) return (null, argErr);
                            args.Add(arg!);

                            if (Current.Kind == TokenKind.Comma)
                            {
                                Advance();
                                continue;
                            }

                            break;
                        }
                    }

                    if (Current.Kind != TokenKind.RParen)
                    {
                        return (null, $"Missing closing ')' in {word}(...).");
                    }

                    Advance();
                    if (args.Count == 0)
                    {
                        return (null, $"Function {word}() requires at least one argument.");
                    }

                    return (new FunctionCallNode(word, args), null);
                }

                // Multi-word reference like "final exam", "midterm 1", "labs"
                var refName = ConsumeReferenceName();
                return (new ReferenceNode(refName), null);
            }

            return (null, Current.Kind == TokenKind.Eof
                ? "Unexpected end of equation."
                : $"Unexpected token \"{Current.Text}\".");
        }

        private (ExprNode? Node, string? Error) ParseNaturalSelector(SelectorMode mode)
        {
            var keyword = Advance().Text; // best / worst / drop
            if (Current.Kind != TokenKind.Number)
            {
                return (null, $"Expected a whole number after \"{keyword}\".");
            }

            var countToken = Advance();
            if (countToken.NumericValue < 0m || countToken.NumericValue % 1m != 0m || countToken.NumericValue > 1000m)
            {
                return (null, $"Count after \"{keyword}\" must be a whole number between 0 and 1000.");
            }

            var count = (int)countToken.NumericValue;
            int? totalSlots = null;

            if (Current.Kind == TokenKind.Word && string.Equals(Current.Text, "of", StringComparison.OrdinalIgnoreCase))
            {
                Advance(); // 'of'
                if (Current.Kind == TokenKind.Number)
                {
                    var totalToken = Advance();
                    if (totalToken.NumericValue < 1m || totalToken.NumericValue % 1m != 0m || totalToken.NumericValue > 1000m)
                    {
                        return (null, "Total count after \"of\" must be a whole number between 1 and 1000.");
                    }

                    totalSlots = (int)totalToken.NumericValue;
                }
            }

            string refName;
            if (Current.Kind == TokenKind.QuotedString)
            {
                refName = Advance().Text;
            }
            else if (Current.Kind == TokenKind.Word)
            {
                refName = ConsumeReferenceName();
            }
            else
            {
                return (null, $"Expected an activity name after \"{keyword} {count}\".");
            }

            return (new SelectorNode(mode, count, totalSlots, refName), null);
        }

        private (ExprNode? Node, string? Error) ParseSelectorFunctionCall(SelectorMode mode)
        {
            var keyword = Advance().Text;
            Advance(); // '('

            if (Current.Kind != TokenKind.Number)
            {
                return (null, $"{keyword}() first argument must be a whole number.");
            }

            var countVal = Advance().NumericValue;
            if (countVal < 0m || countVal % 1m != 0m || countVal > 1000m)
            {
                return (null, $"{keyword}() count must be a whole number between 0 and 1000.");
            }

            if (Current.Kind != TokenKind.Comma)
            {
                return (null, $"Expected ',' in {keyword}(...).");
            }

            Advance(); // ','

            int? totalSlots = null;
            if (Current.Kind == TokenKind.Number && Peek(1).Kind == TokenKind.Comma)
            {
                var totalVal = Advance().NumericValue;
                if (totalVal < 1m || totalVal % 1m != 0m || totalVal > 1000m)
                {
                    return (null, $"{keyword}() total count must be a whole number between 1 and 1000.");
                }

                totalSlots = (int)totalVal;
                Advance(); // ','
            }

            string refName;
            if (Current.Kind == TokenKind.QuotedString)
            {
                refName = Advance().Text;
            }
            else if (Current.Kind == TokenKind.Word)
            {
                refName = ConsumeReferenceName();
            }
            else
            {
                return (null, $"Expected an activity name in {keyword}(...).");
            }

            if (Current.Kind != TokenKind.RParen)
            {
                return (null, $"Missing closing ')' in {keyword}(...).");
            }

            Advance();
            return (new SelectorNode(mode, (int)countVal, totalSlots, refName), null);
        }

        private string ConsumeReferenceName()
        {
            var parts = new List<string>();
            while (Current.Kind is TokenKind.Word or TokenKind.Number)
            {
                // Stop if this word is actually the start of a function call
                if (Current.Kind == TokenKind.Word && Peek(1).Kind == TokenKind.LParen && parts.Count > 0)
                {
                    break;
                }

                parts.Add(Advance().Text);
            }

            return string.Join(' ', parts);
        }

        private static (List<Token> Tokens, string? Error) Tokenize(string input)
        {
            var tokens = new List<Token>();
            var i = 0;

            while (i < input.Length)
            {
                var ch = input[i];
                if (char.IsWhiteSpace(ch))
                {
                    i++;
                    continue;
                }

                switch (ch)
                {
                    case '+': tokens.Add(new Token(TokenKind.Plus, "+")); i++; continue;
                    case '-': tokens.Add(new Token(TokenKind.Minus, "-")); i++; continue;
                    case '*': tokens.Add(new Token(TokenKind.Star, "*")); i++; continue;
                    case '/': tokens.Add(new Token(TokenKind.Slash, "/")); i++; continue;
                    case '%': tokens.Add(new Token(TokenKind.Percent, "%")); i++; continue;
                    case '(': tokens.Add(new Token(TokenKind.LParen, "(")); i++; continue;
                    case ')': tokens.Add(new Token(TokenKind.RParen, ")")); i++; continue;
                    case ',': tokens.Add(new Token(TokenKind.Comma, ",")); i++; continue;
                }

                if (ch is '"' or '\'')
                {
                    var quote = ch;
                    i++;
                    var start = i;
                    while (i < input.Length && input[i] != quote)
                    {
                        i++;
                    }

                    if (i >= input.Length)
                    {
                        return ([], "Unterminated quoted activity name.");
                    }

                    var content = input[start..i].Trim();
                    i++;
                    if (string.IsNullOrEmpty(content))
                    {
                        return ([], "Quoted activity name cannot be empty.");
                    }

                    tokens.Add(new Token(TokenKind.QuotedString, content));
                    continue;
                }

                if (char.IsDigit(ch) || (ch == '.' && i + 1 < input.Length && char.IsDigit(input[i + 1])))
                {
                    var start = i;
                    var hasDot = false;
                    while (i < input.Length && (char.IsDigit(input[i]) || (input[i] == '.' && !hasDot)))
                    {
                        if (input[i] == '.') hasDot = true;
                        i++;
                    }

                    var text = input[start..i];
                    if (!decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var val))
                    {
                        return ([], $"Invalid number \"{text}\".");
                    }

                    tokens.Add(new Token(TokenKind.Number, text, val));
                    continue;
                }

                if (char.IsLetter(ch) || ch == '_')
                {
                    var start = i;
                    while (i < input.Length && (char.IsLetterOrDigit(input[i]) || input[i] == '_'))
                    {
                        i++;
                    }

                    tokens.Add(new Token(TokenKind.Word, input[start..i]));
                    continue;
                }

                return ([], $"Unexpected character '{ch}' in equation.");
            }

            tokens.Add(new Token(TokenKind.Eof, string.Empty));
            return (tokens, null);
        }
    }
}
