using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed class LearnScopeFilter
{
    public IReadOnlySet<Guid> AllowedCourseIds { get; }
    public IReadOnlySet<Guid> AllowedActivityItemIds { get; }
    public IReadOnlySet<Guid> AllowedCurriculumIds { get; }
    public IReadOnlySet<Guid> AllowedTopicIds { get; }
    public IReadOnlySet<Guid> CourseIdsContainingAllowedItems { get; }
    public IReadOnlySet<Guid> CurriculumIdsContainingAllowedTopics { get; }
    public bool HasExplicitSources { get; }
    public bool AllowWebSearch { get; }

    private LearnScopeFilter(
        HashSet<Guid> allowedCourseIds,
        HashSet<Guid> allowedActivityItemIds,
        HashSet<Guid> allowedCurriculumIds,
        HashSet<Guid> allowedTopicIds,
        HashSet<Guid> courseIdsContainingAllowedItems,
        HashSet<Guid> curriculumIdsContainingAllowedTopics,
        bool allowWebSearch)
    {
        AllowedCourseIds = allowedCourseIds;
        AllowedActivityItemIds = allowedActivityItemIds;
        AllowedCurriculumIds = allowedCurriculumIds;
        AllowedTopicIds = allowedTopicIds;
        CourseIdsContainingAllowedItems = courseIdsContainingAllowedItems;
        CurriculumIdsContainingAllowedTopics = curriculumIdsContainingAllowedTopics;
        HasExplicitSources =
            allowedCourseIds.Count > 0
            || allowedActivityItemIds.Count > 0
            || allowedCurriculumIds.Count > 0
            || allowedTopicIds.Count > 0;
        AllowWebSearch = allowWebSearch;
    }

    public static async Task<LearnScopeFilter> BuildAsync(
        AppDbContext db,
        Guid userId,
        LearnScopeDto scope,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(db);
        ArgumentNullException.ThrowIfNull(scope);

        var allowedCourses = (scope.CourseIds ?? []).ToHashSet();
        var allowedItems = (scope.ActivityItemIds ?? []).ToHashSet();
        var allowedCurriculums = (scope.CurriculumIds ?? []).ToHashSet();
        var allowedTopics = (scope.TopicIds ?? []).ToHashSet();

        var itemCourseParents = new HashSet<Guid>(allowedCourses);
        if (allowedCourses.Count > 0)
        {
            var courseItemIds = await db.UniversityActivityItems
                .AsNoTracking()
                .Where(i => i.UserId == userId && allowedCourses.Contains(i.CourseId))
                .Select(i => i.Id)
                .ToListAsync(ct);
            foreach (var id in courseItemIds)
            {
                allowedItems.Add(id);
            }
        }

        if (allowedItems.Count > 0)
        {
            var itemCourses = await db.UniversityActivityItems
                .AsNoTracking()
                .Where(i => i.UserId == userId && allowedItems.Contains(i.Id))
                .Select(i => i.CourseId)
                .Distinct()
                .ToListAsync(ct);
            foreach (var cid in itemCourses)
            {
                itemCourseParents.Add(cid);
            }
        }

        var topicCurrParents = new HashSet<Guid>(allowedCurriculums);
        if (allowedCurriculums.Count > 0)
        {
            var currTopicIds = await db.LearningTopics
                .AsNoTracking()
                .Where(t => t.UserId == userId && allowedCurriculums.Contains(t.CurriculumId))
                .Select(t => t.Id)
                .ToListAsync(ct);
            foreach (var id in currTopicIds)
            {
                allowedTopics.Add(id);
            }
        }

        if (allowedTopics.Count > 0)
        {
            var topicCurriculums = await db.LearningTopics
                .AsNoTracking()
                .Where(t => t.UserId == userId && allowedTopics.Contains(t.Id))
                .Select(t => t.CurriculumId)
                .Distinct()
                .ToListAsync(ct);
            foreach (var cid in topicCurriculums)
            {
                topicCurrParents.Add(cid);
            }
        }

        return new LearnScopeFilter(
            allowedCourses,
            allowedItems,
            allowedCurriculums,
            allowedTopics,
            itemCourseParents,
            topicCurrParents,
            scope.AllowWebSearch);
    }

    public bool IsCourseAllowed(Guid courseId) =>
        !HasExplicitSources || AllowedCourseIds.Contains(courseId);

    public bool HasAnyItemInCourse(Guid courseId) =>
        !HasExplicitSources || CourseIdsContainingAllowedItems.Contains(courseId);

    public bool IsActivityItemAllowed(Guid itemId) =>
        !HasExplicitSources || AllowedActivityItemIds.Contains(itemId);

    public bool IsCurriculumAllowed(Guid curriculumId) =>
        !HasExplicitSources || AllowedCurriculumIds.Contains(curriculumId);

    public bool HasAnyTopicInCurriculum(Guid curriculumId) =>
        !HasExplicitSources || CurriculumIdsContainingAllowedTopics.Contains(curriculumId);

    public bool IsTopicAllowed(Guid topicId) =>
        !HasExplicitSources || AllowedTopicIds.Contains(topicId);

    public bool IsTargetRefAllowed(string targetKind, Guid targetId)
    {
        if (!HasExplicitSources) return true;
        return string.Equals(targetKind, LearningConstants.MasteryTargetUniItem, StringComparison.OrdinalIgnoreCase)
            ? AllowedActivityItemIds.Contains(targetId)
            : string.Equals(targetKind, LearningConstants.MasteryTargetLearningTopic, StringComparison.OrdinalIgnoreCase)
                && AllowedTopicIds.Contains(targetId);
    }

    public bool IsNoteAllowed(Note note, IReadOnlyDictionary<Guid, bool>? effectiveFolderAccess = null)
    {
        ArgumentNullException.ThrowIfNull(note);

        if (note.DeletedAt.HasValue || !note.AllowAgentRead)
        {
            return false;
        }

        if (note.FolderId.HasValue
            && effectiveFolderAccess is not null
            && (!effectiveFolderAccess.TryGetValue(note.FolderId.Value, out var folderReadable) || !folderReadable))
        {
            return false;
        }

        if (!HasExplicitSources)
        {
            return true;
        }

        if (note.UniversityActivityItemId.HasValue)
        {
            return AllowedActivityItemIds.Contains(note.UniversityActivityItemId.Value);
        }

        if (note.UniversityCourseId.HasValue)
        {
            return AllowedCourseIds.Contains(note.UniversityCourseId.Value);
        }

        if (note.LearningTopicId.HasValue)
        {
            return AllowedTopicIds.Contains(note.LearningTopicId.Value);
        }

        if (note.LearningCurriculumId.HasValue)
        {
            return AllowedCurriculumIds.Contains(note.LearningCurriculumId.Value);
        }

        return false;
    }

    public bool IsAttachmentAllowed(
        Attachment attachment,
        Note? linkedNote = null,
        IReadOnlyDictionary<Guid, bool>? effectiveFolderAccess = null)
    {
        ArgumentNullException.ThrowIfNull(attachment);

        if (attachment.DeletedAt.HasValue || !attachment.AllowAgentRead)
        {
            return false;
        }

        if (attachment.NoteId.HasValue)
        {
            return linkedNote is not null && IsNoteAllowed(linkedNote, effectiveFolderAccess);
        }

        if (!HasExplicitSources)
        {
            return true;
        }

        if (attachment.UniversityActivityItemId.HasValue)
        {
            return AllowedActivityItemIds.Contains(attachment.UniversityActivityItemId.Value);
        }

        if (attachment.UniversityCourseId.HasValue)
        {
            return AllowedCourseIds.Contains(attachment.UniversityCourseId.Value);
        }

        if (attachment.LearningTopicId.HasValue)
        {
            return AllowedTopicIds.Contains(attachment.LearningTopicId.Value);
        }

        if (attachment.LearningCurriculumId.HasValue)
        {
            return AllowedCurriculumIds.Contains(attachment.LearningCurriculumId.Value);
        }

        return false;
    }
}
