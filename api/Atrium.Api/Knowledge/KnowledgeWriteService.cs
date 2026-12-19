using System.Diagnostics;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Atrium.Api.Attachments;
using Atrium.Api.Auth;
using Atrium.Api.Calendar;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Days;
using Atrium.Api.Endpoints;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Atrium.Api.Storage;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using UglyToad.PdfPig;

namespace Atrium.Api.Knowledge;

public sealed record ExtractedPdfImageDto(
    Guid AttachmentId,
    int PageNumber,
    int Width,
    int Height,
    string Url,
    string Markdown);

public sealed record ExtractPdfImagesResponse(
    Guid SourceAttachmentId,
    Guid NoteId,
    IReadOnlyList<ExtractedPdfImageDto> Images);

public sealed record BatchActivityItemInput(
    string Title,
    string? Theme = null,
    string? Notes = null,
    int? SequenceNumber = null,
    DateTimeOffset? StartAt = null,
    DateTimeOffset? EndAt = null,
    bool IsAllDay = false,
    string? Location = null);

public sealed record BatchCreateActivityItemsResponse(
    Guid ActivityId,
    Guid CourseId,
    int CreatedCount,
    IReadOnlyList<UniversityActivityItemDto> Items);

public sealed partial class KnowledgeWriteService(
    AppDbContext db,
    IAttachmentStorage storage,
    LearningService learningService)
{
    private const int MaxNoteTitleLength = 200;
    private const int MaxNoteContentLength = 500_000;
    private const int MaxChecklistTitleLength = 280;
    private const int MinPdfImageDimension = 120;
    private const int MaxExtractedImagesPerCall = 6;
    private const int MaxExtractedImageBytes = 5 * 1024 * 1024;

    [GeneratedRegex(@"^#[0-9a-fA-F]{6}$", RegexOptions.CultureInvariant)]
    private static partial Regex HexColorRegex();

    public async Task<KnowledgeResult<NoteDetailDto>> CreateNoteAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        string? title,
        string? content,
        Guid? folderId,
        Guid? universityCourseId,
        Guid? universityActivityItemId,
        Guid? calendarEventId,
        DateTimeOffset? occurrenceStartAt,
        string? dailyDate,
        CancellationToken ct,
        Guid? learningCurriculumId = null,
        Guid? learningTopicId = null,
        string? readAloudScript = null)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<NoteDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "notes:write"))
        {
            return KnowledgeResult.Forbidden<NoteDetailDto>("Missing required scope: notes:write");
        }

        var hasUniLink = universityCourseId.HasValue || universityActivityItemId.HasValue;
        var hasLearningLink = learningCurriculumId.HasValue || learningTopicId.HasValue;
        if (enforceScopes && hasLearningLink && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<NoteDetailDto>("Missing required scope: learning:write");
        }

        var linkGroupCount =
            (!string.IsNullOrWhiteSpace(dailyDate) ? 1 : 0)
            + (hasUniLink ? 1 : 0)
            + (hasLearningLink ? 1 : 0)
            + (calendarEventId.HasValue ? 1 : 0)
            + (folderId.HasValue ? 1 : 0);
        if (linkGroupCount > 1)
        {
            return KnowledgeResult.BadRequest<NoteDetailDto>(
                "A note can belong to at most one parent (folder, university course/item, learning curriculum/topic, calendar event, or daily date).");
        }

        var rawContent = content ?? string.Empty;
        if (rawContent.Length > MaxNoteContentLength)
        {
            return KnowledgeResult.BadRequest<NoteDetailDto>($"Note content must be {MaxNoteContentLength} characters or fewer.");
        }

        var parsed = NoteFrontmatter.Parse(rawContent);
        var resolvedTitle = !string.IsNullOrWhiteSpace(title)
            ? title.Trim()
            : (!string.IsNullOrWhiteSpace(parsed.Title) ? parsed.Title.Trim() : "Untitled");
        if (resolvedTitle.Length == 0 || resolvedTitle.Length > MaxNoteTitleLength)
        {
            return KnowledgeResult.BadRequest<NoteDetailDto>($"Note title must be 1–{MaxNoteTitleLength} characters.");
        }

        Guid? resolvedFolderId = null;
        Guid? resolvedCourseId = null;
        Guid? resolvedItemId = null;
        Guid? resolvedCurriculumId = null;
        Guid? resolvedTopicId = null;
        Guid? resolvedEventId = null;
        DateTimeOffset? resolvedOccurrence = null;
        DateOnly? resolvedDailyDate = null;
        string? linkLabel = null;

        if (!string.IsNullOrWhiteSpace(dailyDate))
        {
            if (!DateOnly.TryParseExact(dailyDate.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsedDay))
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>("dailyDate must be a valid yyyy-MM-dd date.");
            }

            var existingDaily = await db.Notes.AnyAsync(
                n => n.UserId == userId.Value && n.DailyDate == parsedDay && n.DeletedAt == null,
                ct);
            if (existingDaily)
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>("A daily note already exists for that date; use update_note instead.");
            }

            resolvedDailyDate = parsedDay;
            linkLabel = parsedDay.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }
        else if (universityActivityItemId.HasValue)
        {
            var item = await db.UniversityActivityItems
                .AsNoTracking()
                .Include(i => i.Course)
                .Include(i => i.Activity)
                .FirstOrDefaultAsync(i => i.Id == universityActivityItemId.Value && i.UserId == userId.Value, ct);
            if (item is null)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("University activity item not found.");
            }

            resolvedCourseId = item.CourseId;
            resolvedItemId = item.Id;
            var sem = string.IsNullOrWhiteSpace(item.Course.Semester) ? "Uncategorized" : item.Course.Semester.Trim();
            var actLabel = string.IsNullOrWhiteSpace(item.Activity.Title)
                ? UniversityConstants.GetDefaultActivityLabel(item.Activity.ActivityType)
                : item.Activity.Title.Trim();
            linkLabel = $"{sem} / {item.Course.Name} / {actLabel} / {item.Title}";
        }
        else if (universityCourseId.HasValue)
        {
            var course = await db.UniversityCourses
                .AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == universityCourseId.Value && c.UserId == userId.Value, ct);
            if (course is null)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("University course not found.");
            }

            resolvedCourseId = course.Id;
            var sem = string.IsNullOrWhiteSpace(course.Semester) ? "Uncategorized" : course.Semester.Trim();
            linkLabel = $"{sem} / {course.Name}";
        }
        else if (learningTopicId.HasValue)
        {
            var topic = await db.LearningTopics
                .AsNoTracking()
                .Include(t => t.Curriculum)
                .Include(t => t.Module)
                .FirstOrDefaultAsync(t => t.Id == learningTopicId.Value && t.UserId == userId.Value, ct);
            if (topic is null)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("Learning topic not found.");
            }

            if (learningCurriculumId.HasValue && learningCurriculumId.Value != topic.CurriculumId)
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>("Learning topic does not belong to the specified curriculum.");
            }

            resolvedCurriculumId = topic.CurriculumId;
            resolvedTopicId = topic.Id;
            linkLabel = LearningService.BuildTopicLinkLabel(topic.Curriculum, topic.Module, topic);
        }
        else if (learningCurriculumId.HasValue)
        {
            var curriculum = await db.LearningCurriculums
                .AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == learningCurriculumId.Value && c.UserId == userId.Value, ct);
            if (curriculum is null)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("Learning curriculum not found.");
            }

            resolvedCurriculumId = curriculum.Id;
            linkLabel = LearningService.BuildCurriculumLinkLabel(curriculum);
        }
        else if (calendarEventId.HasValue)
        {
            var evt = await db.CalendarEvents
                .AsNoTracking()
                .FirstOrDefaultAsync(e => e.Id == calendarEventId.Value && e.UserId == userId.Value && e.DeletedAt == null, ct);
            if (evt is null)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("Calendar event not found.");
            }

            resolvedEventId = evt.RecurrenceMasterId ?? evt.Id;
            var isRec = !string.IsNullOrWhiteSpace(evt.RecurrenceRule) || evt.RecurrenceMasterId.HasValue;
            resolvedOccurrence = isRec ? (occurrenceStartAt ?? evt.RecurrenceOriginalStartAt)?.ToUniversalTime() : null;
            linkLabel = evt.Title;

            var exists = await db.Notes.AnyAsync(
                n => n.UserId == userId.Value
                    && n.CalendarEventId == resolvedEventId
                    && n.CalendarOccurrenceStartAt == resolvedOccurrence
                    && n.DeletedAt == null,
                ct);
            if (exists)
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>("A note already exists for that event; use update_note instead.");
            }
        }
        else if (folderId.HasValue)
        {
            var folder = await db.NoteFolders
                .AsNoTracking()
                .FirstOrDefaultAsync(f => f.Id == folderId.Value && f.UserId == userId.Value && f.DeletedAt == null, ct);
            if (folder is null)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("Folder not found.");
            }

            if (enforceScopes && !await IsFolderChainAgentReadableAsync(userId.Value, folder.Id, ct))
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("Folder not found.");
            }

            resolvedFolderId = folder.Id;
        }

        var normalizedScript = string.IsNullOrWhiteSpace(readAloudScript)
            ? null
            : readAloudScript.Trim().Length > MaxNoteContentLength
                ? readAloudScript.Trim()[..MaxNoteContentLength]
                : readAloudScript.Trim();

        var now = DateTimeOffset.UtcNow;
        var note = new Note
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            FolderId = resolvedFolderId,
            UniversityCourseId = resolvedCourseId,
            UniversityActivityItemId = resolvedItemId,
            LearningCurriculumId = resolvedCurriculumId,
            LearningTopicId = resolvedTopicId,
            CalendarEventId = resolvedEventId,
            CalendarOccurrenceStartAt = resolvedOccurrence,
            DailyDate = resolvedDailyDate,
            Title = resolvedTitle,
            Content = rawContent,
            ReadAloudScript = normalizedScript,
            ContentHash = NoteFrontmatter.ComputeContentHash(rawContent),
            Version = 1,
            AllowAgentRead = true,
            CreatedAt = now,
            UpdatedAt = now,
        };

        foreach (var tag in parsed.Tags)
        {
            note.Tags.Add(new NoteTag
            {
                NoteId = note.Id,
                UserId = userId.Value,
                Tag = tag,
            });
        }

        db.Notes.Add(note);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(ToNoteDetailDto(note, linkLabel));
    }

    public async Task<KnowledgeResult<NoteDetailDto>> UpdateNoteAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid noteId,
        string? title,
        string? content,
        CancellationToken ct,
        string? readAloudScript = null)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<NoteDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "notes:write"))
        {
            return KnowledgeResult.Forbidden<NoteDetailDto>("Missing required scope: notes:write");
        }

        var note = await db.Notes
            .Include(n => n.Tags)
            .FirstOrDefaultAsync(n => n.Id == noteId && n.UserId == userId.Value && n.DeletedAt == null, ct);
        if (note is null)
        {
            return KnowledgeResult.NotFound<NoteDetailDto>("Note not found.");
        }

        if (enforceScopes)
        {
            var folderOk = !note.FolderId.HasValue || await IsFolderChainAgentReadableAsync(userId.Value, note.FolderId.Value, ct);
            if (!note.AllowAgentRead || !folderOk)
            {
                return KnowledgeResult.NotFound<NoteDetailDto>("Note not found.");
            }
        }

        if (title is not null)
        {
            var trimmed = title.Trim();
            if (trimmed.Length == 0 || trimmed.Length > MaxNoteTitleLength)
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>($"Note title must be 1–{MaxNoteTitleLength} characters.");
            }

            note.Title = trimmed;
        }

        if (readAloudScript is not null)
        {
            var trimmedScript = readAloudScript.Trim();
            if (trimmedScript.Length > MaxNoteContentLength)
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>($"Read aloud script must be {MaxNoteContentLength} characters or fewer.");
            }

            note.ReadAloudScript = trimmedScript.Length == 0 ? null : trimmedScript;
        }

        if (content is not null)
        {
            if (content.Length > MaxNoteContentLength)
            {
                return KnowledgeResult.BadRequest<NoteDetailDto>($"Note content must be {MaxNoteContentLength} characters or fewer.");
            }

            note.Content = content;
            note.ContentHash = NoteFrontmatter.ComputeContentHash(content);

            var parsed = NoteFrontmatter.Parse(content);
            var desiredSet = new HashSet<string>(parsed.Tags, StringComparer.Ordinal);
            var toRemove = note.Tags.Where(t => !desiredSet.Contains(t.Tag)).ToList();
            foreach (var oldTag in toRemove)
            {
                note.Tags.Remove(oldTag);
                db.NoteTags.Remove(oldTag);
            }

            var existingSet = note.Tags.Select(t => t.Tag).ToHashSet(StringComparer.Ordinal);
            foreach (var tag in parsed.Tags)
            {
                if (!existingSet.Contains(tag))
                {
                    note.Tags.Add(new NoteTag
                    {
                        NoteId = note.Id,
                        UserId = userId.Value,
                        Tag = tag,
                    });
                }
            }
        }

        note.Version += 1;
        note.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(ToNoteDetailDto(note, null));
    }

    public async Task<KnowledgeResult<ExtractPdfImagesResponse>> ExtractPdfImagesAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid attachmentId,
        Guid noteId,
        int? startPage,
        int? endPage,
        int maxImages,
        CancellationToken ct,
        IReadOnlyList<int>? pages = null)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<ExtractPdfImagesResponse>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "notes:write"))
        {
            return KnowledgeResult.Forbidden<ExtractPdfImagesResponse>("Missing required scope: notes:write");
        }

        var source = await db.Attachments
            .AsNoTracking()
            .FirstOrDefaultAsync(
                a => a.Id == attachmentId
                    && a.UserId == userId.Value
                    && a.DeletedAt == null
                    && a.Kind == AttachmentKinds.Artifact,
                ct);
        if (source is null)
        {
            return KnowledgeResult.NotFound<ExtractPdfImagesResponse>("Source artifact not found.");
        }

        var isPdf = source.FileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)
            || source.ContentType.Contains("pdf", StringComparison.OrdinalIgnoreCase);
        if (!isPdf)
        {
            return KnowledgeResult.BadRequest<ExtractPdfImagesResponse>("Image extraction is currently supported for PDF artifacts only.");
        }

        var targetNote = await db.Notes
            .AsNoTracking()
            .FirstOrDefaultAsync(n => n.Id == noteId && n.UserId == userId.Value && n.DeletedAt == null, ct);
        if (targetNote is null)
        {
            return KnowledgeResult.NotFound<ExtractPdfImagesResponse>("Target note not found.");
        }

        if (enforceScopes)
        {
            var folderOk = !targetNote.FolderId.HasValue || await IsFolderChainAgentReadableAsync(userId.Value, targetNote.FolderId.Value, ct);
            if (!source.AllowAgentRead || !targetNote.AllowAgentRead || !folderOk)
            {
                return KnowledgeResult.NotFound<ExtractPdfImagesResponse>("Resource not found.");
            }
        }

        await using var pdfStream = await storage.OpenReadAsync(source.StorageKey, ct);
        if (pdfStream is null)
        {
            return KnowledgeResult.NotFound<ExtractPdfImagesResponse>("Source PDF file is missing from storage.");
        }

        var limit = Math.Clamp(maxImages <= 0 ? 4 : maxImages, 1, MaxExtractedImagesPerCall);
        var extracted = new List<ExtractedPdfImageDto>();

        try
        {
            using var ms = new MemoryStream();
            await pdfStream.CopyToAsync(ms, ct);
            ms.Position = 0;

            using var document = PdfDocument.Open(ms);
            var totalPages = document.NumberOfPages;
            var targetPages = new List<int>();
            var explicitPageSelection = false;

            if (pages is { Count: > 0 })
            {
                explicitPageSelection = true;
                foreach (var p in pages)
                {
                    if (p >= 1 && p <= totalPages && !targetPages.Contains(p))
                    {
                        targetPages.Add(p);
                    }
                }
            }
            else
            {
                var fromPage = Math.Clamp(startPage ?? 1, 1, Math.Max(1, totalPages));
                var toPage = Math.Clamp(endPage ?? totalPages, fromPage, Math.Max(1, totalPages));
                explicitPageSelection = startPage.HasValue || endPage.HasValue;
                for (var p = fromPage; p <= toPage; p++)
                {
                    targetPages.Add(p);
                }
            }

            // 1. Pre-scan image hashes across the PDF to detect repeating slide backgrounds, logos, and master templates
            var imagePageOccurrences = new Dictionary<string, int>(StringComparer.Ordinal);
            for (var p = 1; p <= totalPages; p++)
            {
                ct.ThrowIfCancellationRequested();
                var pageHashes = new HashSet<string>(StringComparer.Ordinal);
                foreach (var img in document.GetPage(p).GetImages())
                {
                    if (img.WidthInSamples < MinPdfImageDimension || img.HeightInSamples < MinPdfImageDimension)
                    {
                        continue;
                    }

                    var rawBytes = img.RawBytes.ToArray();
                    if (rawBytes.Length == 0) continue;
                    var rawHash = Convert.ToHexStringLower(SHA256.HashData(rawBytes));
                    if (pageHashes.Add(rawHash))
                    {
                        imagePageOccurrences[rawHash] = imagePageOccurrences.GetValueOrDefault(rawHash, 0) + 1;
                    }
                }
            }

            var repeatThreshold = totalPages >= 6 ? 3 : 2;
            var templateHashes = imagePageOccurrences
                .Where(kvp => totalPages >= 3 && kvp.Value >= repeatThreshold)
                .Select(kvp => kvp.Key)
                .ToHashSet(StringComparer.Ordinal);

            var extractedHashes = new HashSet<string>(StringComparer.Ordinal);
            var pagesNeedingRenderFallback = new List<int>();

            foreach (var pageNum in targetPages)
            {
                if (extracted.Count >= limit) break;
                ct.ThrowIfCancellationRequested();
                var page = document.GetPage(pageNum);
                var pageImages = page.GetImages().ToList();
                var pageHasText = !string.IsNullOrWhiteSpace(page.Text) && page.Text.Trim().Length > 15;
                var pageImgIndex = 0;

                foreach (var img in pageImages)
                {
                    if (extracted.Count >= limit) break;
                    if (img.WidthInSamples < MinPdfImageDimension || img.HeightInSamples < MinPdfImageDimension)
                    {
                        continue;
                    }

                    var raw = img.RawBytes.ToArray();
                    if (raw.Length == 0) continue;
                    var rawHash = Convert.ToHexStringLower(SHA256.HashData(raw));

                    // Skip repeating slide master backgrounds / logos / headers
                    if (templateHashes.Contains(rawHash))
                    {
                        continue;
                    }

                    // Skip full-page decorative background images when the page also has text or other content
                    var widthRatio = page.Width > 0 ? img.BoundingBox.Width / page.Width : 0;
                    var heightRatio = page.Height > 0 ? img.BoundingBox.Height / page.Height : 0;
                    if (widthRatio >= 0.88 && heightRatio >= 0.88 && (pageHasText || pageImages.Count > 1))
                    {
                        continue;
                    }

                    if (!extractedHashes.Add(rawHash))
                    {
                        continue;
                    }

                    byte[]? imageBytes = null;
                    string contentType;
                    string extension;

                    if (img.TryGetPng(out var pngBytes) && pngBytes is { Length: > 0 and <= MaxExtractedImageBytes })
                    {
                        imageBytes = pngBytes;
                        contentType = "image/png";
                        extension = "png";
                    }
                    else if (raw.Length is > 4 and <= MaxExtractedImageBytes && raw[0] == 0xFF && raw[1] == 0xD8)
                    {
                        imageBytes = raw;
                        contentType = "image/jpeg";
                        extension = "jpg";
                    }
                    else
                    {
                        continue;
                    }

                    pageImgIndex++;
                    var saved = await SaveExtractedInlineImageAsync(
                        userId.Value,
                        targetNote.Id,
                        pageNum,
                        pageImgIndex,
                        img.WidthInSamples,
                        img.HeightInSamples,
                        imageBytes,
                        contentType,
                        extension,
                        ct);
                    extracted.Add(saved);
                }

                // When specific pages were requested and no non-background raster figures were found
                // (e.g., slide uses vector diagrams + text), queue the slide for pdftoppm rendering
                if (pageImgIndex == 0 && (explicitPageSelection || targetPages.Count <= limit))
                {
                    pagesNeedingRenderFallback.Add(pageNum);
                }
            }

            if (pagesNeedingRenderFallback.Count > 0 && extracted.Count < limit)
            {
                var pdfBytes = ms.ToArray();
                foreach (var pageNum in pagesNeedingRenderFallback)
                {
                    if (extracted.Count >= limit) break;
                    var renderedPng = await TryRenderPdfPageWithPdftoppmAsync(pdfBytes, pageNum, ct);
                    if (renderedPng is { Length: > 0 and <= MaxExtractedImageBytes })
                    {
                        var saved = await SaveExtractedInlineImageAsync(
                            userId.Value,
                            targetNote.Id,
                            pageNum,
                            1,
                            1280,
                            720,
                            renderedPng,
                            "image/png",
                            "png",
                            ct);
                        extracted.Add(saved);
                    }
                }
            }

            if (extracted.Count > 0)
            {
                await db.SaveChangesAsync(ct);
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return KnowledgeResult.BadRequest<ExtractPdfImagesResponse>($"Could not extract images from PDF: {ex.Message}");
        }

        return KnowledgeResult.Ok(new ExtractPdfImagesResponse(source.Id, targetNote.Id, extracted));
    }

    public async Task<KnowledgeResult<DailyCheckItemDto>> CreateChecklistItemAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        string? date,
        string? title,
        string? dueTime,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<DailyCheckItemDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "tasks:write"))
        {
            return KnowledgeResult.Forbidden<DailyCheckItemDto>("Missing required scope: tasks:write");
        }

        DateOnly parsedDate;
        if (string.IsNullOrWhiteSpace(date))
        {
            parsedDate = DateOnly.FromDateTime(DateTime.UtcNow);
        }
        else if (!DateOnly.TryParseExact(date.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out parsedDate))
        {
            return KnowledgeResult.BadRequest<DailyCheckItemDto>("date must be a valid yyyy-MM-dd date.");
        }

        var trimmedTitle = (title ?? string.Empty).Trim();
        if (trimmedTitle.Length == 0 || trimmedTitle.Length > MaxChecklistTitleLength)
        {
            return KnowledgeResult.BadRequest<DailyCheckItemDto>($"Checklist title must be 1–{MaxChecklistTitleLength} characters.");
        }

        string? normalizedDueTime = null;
        if (!string.IsNullOrWhiteSpace(dueTime))
        {
            if (!TimeOnly.TryParseExact(dueTime.Trim(), "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsedTime))
            {
                return KnowledgeResult.BadRequest<DailyCheckItemDto>("dueTime must be in 24-hour HH:mm format.");
            }

            normalizedDueTime = parsedTime.ToString("HH:mm", CultureInfo.InvariantCulture);
        }

        var maxSort = await db.DailyCheckItems
            .Where(i => i.UserId == userId.Value && i.Date == parsedDate)
            .MaxAsync(i => (int?)i.SortOrder, ct);

        var now = DateTimeOffset.UtcNow;
        var item = new DailyCheckItem
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            Date = parsedDate,
            Title = trimmedTitle,
            IsCompleted = false,
            CompletedAt = null,
            DueTime = normalizedDueTime,
            SortOrder = (maxSort ?? -1) + 1,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.DailyCheckItems.Add(item);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(new DailyCheckItemDto(
            item.Id,
            parsedDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            item.Title,
            item.IsCompleted,
            item.CompletedAt,
            item.DueTime,
            item.SortOrder,
            item.CreatedAt,
            item.UpdatedAt));
    }

    public async Task<KnowledgeResult<DailyCheckItemDto>> ToggleChecklistItemAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid itemId,
        bool isCompleted,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<DailyCheckItemDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "tasks:write"))
        {
            return KnowledgeResult.Forbidden<DailyCheckItemDto>("Missing required scope: tasks:write");
        }

        var item = await db.DailyCheckItems
            .FirstOrDefaultAsync(i => i.Id == itemId && i.UserId == userId.Value, ct);
        if (item is null)
        {
            return KnowledgeResult.NotFound<DailyCheckItemDto>("Checklist item not found.");
        }

        var now = DateTimeOffset.UtcNow;
        item.IsCompleted = isCompleted;
        item.CompletedAt = isCompleted ? (item.CompletedAt ?? now) : null;
        item.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(new DailyCheckItemDto(
            item.Id,
            item.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            item.Title,
            item.IsCompleted,
            item.CompletedAt,
            item.DueTime,
            item.SortOrder,
            item.CreatedAt,
            item.UpdatedAt));
    }

    public async Task<KnowledgeResult<CalendarEventDto>> CreateEventAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        string? title,
        DateTimeOffset startAt,
        DateTimeOffset endAt,
        Guid? calendarId,
        bool isAllDay,
        string? location,
        string? description,
        string? recurrenceRule,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<CalendarEventDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "calendar:write"))
        {
            return KnowledgeResult.Forbidden<CalendarEventDto>("Missing required scope: calendar:write");
        }

        var trimmedTitle = (title ?? string.Empty).Trim();
        if (trimmedTitle.Length == 0 || trimmedTitle.Length > 200)
        {
            return KnowledgeResult.BadRequest<CalendarEventDto>("Event title must be 1–200 characters.");
        }

        if (endAt < startAt)
        {
            return KnowledgeResult.BadRequest<CalendarEventDto>("Event endAt must be on or after startAt.");
        }

        string? normalizedRule = null;
        if (!string.IsNullOrWhiteSpace(recurrenceRule))
        {
            if (!RRuleExpander.TryParse(recurrenceRule.Trim(), out _, out var err))
            {
                return KnowledgeResult.BadRequest<CalendarEventDto>(err ?? "Invalid recurrenceRule.");
            }

            normalizedRule = recurrenceRule.Trim();
        }

        UserCalendar? targetCalendar;
        if (calendarId.HasValue)
        {
            targetCalendar = await db.Calendars
                .FirstOrDefaultAsync(c => c.Id == calendarId.Value && c.UserId == userId.Value, ct);
            if (targetCalendar is null)
            {
                return KnowledgeResult.NotFound<CalendarEventDto>("Calendar not found.");
            }
        }
        else
        {
            var calendars = await CalendarEndpoints.EnsureUserCalendarsAsync(db, userId.Value, ct);
            targetCalendar = calendars.OrderByDescending(c => c.IsDefault).ThenBy(c => c.CreatedAt).First();
        }

        var now = DateTimeOffset.UtcNow;
        var evt = new CalendarEvent
        {
            Id = Guid.NewGuid(),
            CalendarId = targetCalendar.Id,
            UserId = userId.Value,
            Title = trimmedTitle,
            Description = string.IsNullOrWhiteSpace(description) ? null : description.Trim(),
            Location = string.IsNullOrWhiteSpace(location) ? null : location.Trim(),
            StartAt = startAt.ToUniversalTime(),
            EndAt = endAt.ToUniversalTime(),
            IsAllDay = isAllDay,
            Timezone = targetCalendar.Timezone,
            Status = "confirmed",
            RecurrenceRule = normalizedRule,
            Source = "Agent",
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.CalendarEvents.Add(evt);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(new CalendarEventDto(
            evt.Id,
            evt.CalendarId,
            targetCalendar.Name,
            targetCalendar.Color,
            evt.Title,
            evt.Description,
            evt.Location,
            evt.StartAt,
            evt.EndAt,
            evt.IsAllDay,
            evt.Timezone,
            evt.Status,
            evt.ExternalUid,
            evt.RecurrenceRule,
            evt.Source,
            evt.CreatedAt,
            evt.UpdatedAt,
            Version: evt.Version));
    }

    public async Task<KnowledgeResult<UniversityCourseDto>> CreateCourseAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        string? name,
        string? code,
        string? semester,
        string? instructor,
        decimal? credits,
        string? color,
        string? description,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityCourseDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "university:write"))
        {
            return KnowledgeResult.Forbidden<UniversityCourseDto>("Missing required scope: university:write");
        }

        var trimmedName = (name ?? string.Empty).Trim();
        if (trimmedName.Length == 0 || trimmedName.Length > 140)
        {
            return KnowledgeResult.BadRequest<UniversityCourseDto>("Course name must be 1–140 characters.");
        }

        var normalizedColor = string.IsNullOrWhiteSpace(color) ? UniversityConstants.DefaultCalendarColor : color.Trim();
        if (!HexColorRegex().IsMatch(normalizedColor))
        {
            return KnowledgeResult.BadRequest<UniversityCourseDto>("Color must be a 6-digit hex code like #3b6ea5.");
        }

        var now = DateTimeOffset.UtcNow;
        var course = new UniversityCourse
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            Name = trimmedName,
            Code = TrimOrNull(code, 32),
            Semester = TrimOrNull(semester, 64),
            Description = TrimOrNull(description, 2000),
            Instructor = TrimOrNull(instructor, 120),
            Credits = credits is >= 0 and <= 100 ? credits : null,
            Color = normalizedColor.ToLowerInvariant(),
            Status = "active",
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityCourses.Add(course);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(new UniversityCourseDto(
            course.Id,
            course.Name,
            course.Code,
            course.Semester,
            course.Description,
            course.Instructor,
            course.Credits,
            course.Color,
            course.Status,
            course.MetadataJson,
            [],
            course.CreatedAt,
            course.UpdatedAt));
    }

    public async Task<KnowledgeResult<UniversityCourseActivityDto>> CreateActivityAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid courseId,
        string? activityType,
        string? title,
        string? defaultLocation,
        int? minAttendanceCount,
        decimal? minAttendancePercent,
        int? plannedTotalCount,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityCourseActivityDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "university:write"))
        {
            return KnowledgeResult.Forbidden<UniversityCourseActivityDto>("Missing required scope: university:write");
        }

        var normalizedType = (activityType ?? string.Empty).Trim().ToLowerInvariant();
        if (!UniversityConstants.ValidActivityTypes.Contains(normalizedType))
        {
            return KnowledgeResult.BadRequest<UniversityCourseActivityDto>(
                "activityType must be lecture, practice, laboratory, homework_assignment, semester_assignment, midterm, or exam.");
        }

        var course = await db.UniversityCourses
            .Include(c => c.Activities)
            .FirstOrDefaultAsync(c => c.Id == courseId && c.UserId == userId.Value, ct);
        if (course is null)
        {
            return KnowledgeResult.NotFound<UniversityCourseActivityDto>("University course not found.");
        }

        var supportsAttendance = UniversityConstants.SupportsAttendance(normalizedType);
        var now = DateTimeOffset.UtcNow;
        var nextSort = course.Activities.Count > 0 ? course.Activities.Max(a => a.SortOrder) + 1 : 0;

        var activity = new UniversityCourseActivity
        {
            Id = Guid.NewGuid(),
            CourseId = course.Id,
            UserId = userId.Value,
            ActivityType = normalizedType,
            Title = TrimOrNull(title, 120),
            DefaultLocation = TrimOrNull(defaultLocation, 280),
            MinAttendanceCount = supportsAttendance ? minAttendanceCount : null,
            MinAttendancePercent = supportsAttendance ? minAttendancePercent : null,
            PlannedTotalCount = supportsAttendance ? plannedTotalCount : null,
            SortOrder = nextSort,
            RequiredForSignature = UniversityConstants.DefaultRequiredForSignature(normalizedType),
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityCourseActivities.Add(activity);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(new UniversityCourseActivityDto(
            activity.Id,
            activity.CourseId,
            activity.ActivityType,
            activity.Title,
            activity.Description,
            activity.DefaultLocation,
            activity.MinAttendanceCount,
            activity.MinAttendancePercent,
            activity.PlannedTotalCount,
            activity.SortOrder,
            activity.MetadataJson,
            UniversityAttendanceCalculator.Calculate(activity),
            [],
            activity.CreatedAt,
            activity.UpdatedAt));
    }

    public async Task<KnowledgeResult<UniversityActivityItemDto>> CreateActivityItemAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid activityId,
        string? title,
        string? theme,
        string? notes,
        int? sequenceNumber,
        DateTimeOffset? startAt,
        DateTimeOffset? endAt,
        bool isAllDay,
        string? location,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityActivityItemDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "university:write"))
        {
            return KnowledgeResult.Forbidden<UniversityActivityItemDto>("Missing required scope: university:write");
        }

        var trimmedTitle = (title ?? string.Empty).Trim();
        if (trimmedTitle.Length == 0 || trimmedTitle.Length > 200)
        {
            return KnowledgeResult.BadRequest<UniversityActivityItemDto>("Item title must be 1–200 characters.");
        }

        if (startAt.HasValue && endAt.HasValue && endAt.Value < startAt.Value)
        {
            return KnowledgeResult.BadRequest<UniversityActivityItemDto>("endAt must be on or after startAt.");
        }

        var activity = await db.UniversityCourseActivities
            .Include(a => a.Course)
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId.Value, ct);
        if (activity is null)
        {
            return KnowledgeResult.NotFound<UniversityActivityItemDto>("University activity not found.");
        }

        var now = DateTimeOffset.UtcNow;
        var cleanTheme = TrimOrNull(theme, 280);
        var cleanNotes = TrimOrNull(notes, 4000);
        var cleanLocation = TrimOrNull(location, 280) ?? activity.DefaultLocation;

        CalendarEvent? linkedEvent = null;
        if (startAt.HasValue && endAt.HasValue)
        {
            var uniCalendar = await EnsureUniversityCalendarAsync(userId.Value, ct);
            var prefix = !string.IsNullOrWhiteSpace(activity.Course.Code) ? activity.Course.Code : activity.Course.Name;
            var eventTitle = $"{prefix} · {trimmedTitle}";
            if (eventTitle.Length > 200) eventTitle = eventTitle[..200];

            var descBuilder = new StringBuilder(activity.Title ?? UniversityConstants.GetDefaultActivityLabel(activity.ActivityType));
            if (cleanTheme is not null) descBuilder.Append("\nTheme: ").Append(cleanTheme);
            if (cleanNotes is not null) descBuilder.Append("\nNotes: ").Append(cleanNotes);

            linkedEvent = new CalendarEvent
            {
                Id = Guid.NewGuid(),
                CalendarId = uniCalendar.Id,
                UserId = userId.Value,
                Title = eventTitle,
                Description = descBuilder.ToString(),
                Location = cleanLocation,
                StartAt = startAt.Value.ToUniversalTime(),
                EndAt = endAt.Value.ToUniversalTime(),
                IsAllDay = isAllDay,
                Timezone = uniCalendar.Timezone,
                Status = "confirmed",
                Source = UniversityConstants.CalendarEventSource,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.CalendarEvents.Add(linkedEvent);
        }

        var item = new UniversityActivityItem
        {
            Id = Guid.NewGuid(),
            ActivityId = activity.Id,
            CourseId = activity.CourseId,
            UserId = userId.Value,
            CalendarEventId = linkedEvent?.Id,
            CalendarEvent = linkedEvent,
            Title = trimmedTitle,
            Theme = cleanTheme,
            Notes = cleanNotes,
            SequenceNumber = sequenceNumber,
            AttendanceStatus = "pending",
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityActivityItems.Add(item);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(new UniversityActivityItemDto(
            item.Id,
            item.ActivityId,
            item.CourseId,
            item.CalendarEventId,
            item.Title,
            item.Theme,
            item.Notes,
            item.SequenceNumber,
            item.AttendanceStatus,
            linkedEvent?.StartAt,
            linkedEvent?.EndAt,
            linkedEvent?.IsAllDay ?? false,
            linkedEvent?.Location,
            item.MetadataJson,
            item.CreatedAt,
            item.UpdatedAt));
    }

    public async Task<KnowledgeResult<BatchCreateActivityItemsResponse>> CreateActivityItemsBatchAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid activityId,
        IReadOnlyList<BatchActivityItemInput> items,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<BatchCreateActivityItemsResponse>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes && !HasScope(principal, "university:write"))
        {
            return KnowledgeResult.Forbidden<BatchCreateActivityItemsResponse>("Missing required scope: university:write");
        }

        if (items is null || items.Count == 0)
        {
            return KnowledgeResult.BadRequest<BatchCreateActivityItemsResponse>("At least 1 item is required.");
        }

        if (items.Count > 50)
        {
            return KnowledgeResult.BadRequest<BatchCreateActivityItemsResponse>("At most 50 items can be created per batch call.");
        }

        var activity = await db.UniversityCourseActivities
            .Include(a => a.Course)
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId.Value, ct);
        if (activity is null)
        {
            return KnowledgeResult.NotFound<BatchCreateActivityItemsResponse>("University course activity not found.");
        }

        var now = DateTimeOffset.UtcNow;
        UserCalendar? uniCalendar = null;
        var createdPairs = new List<(UniversityActivityItem Item, CalendarEvent? Event)>(items.Count);

        for (var idx = 0; idx < items.Count; idx++)
        {
            var entry = items[idx];
            var trimmedTitle = entry.Title?.Trim() ?? string.Empty;
            if (trimmedTitle.Length is 0 or > 200)
            {
                return KnowledgeResult.BadRequest<BatchCreateActivityItemsResponse>($"Item #{idx + 1}: title must be 1–200 characters.");
            }

            if (entry.StartAt.HasValue != entry.EndAt.HasValue)
            {
                return KnowledgeResult.BadRequest<BatchCreateActivityItemsResponse>($"Item #{idx + 1}: both startAt and endAt must be provided together.");
            }

            if (entry.StartAt.HasValue && entry.EndAt.HasValue && entry.EndAt.Value <= entry.StartAt.Value)
            {
                return KnowledgeResult.BadRequest<BatchCreateActivityItemsResponse>($"Item #{idx + 1}: endAt must be after startAt.");
            }

            var cleanTheme = string.IsNullOrWhiteSpace(entry.Theme) ? null : entry.Theme.Trim();
            if (cleanTheme is not null && cleanTheme.Length > 200) cleanTheme = cleanTheme[..200];

            var cleanNotes = string.IsNullOrWhiteSpace(entry.Notes) ? null : entry.Notes.Trim();
            if (cleanNotes is not null && cleanNotes.Length > 2000) cleanNotes = cleanNotes[..2000];

            var cleanLocation = string.IsNullOrWhiteSpace(entry.Location)
                ? activity.DefaultLocation
                : entry.Location.Trim();
            if (cleanLocation is not null && cleanLocation.Length > 200) cleanLocation = cleanLocation[..200];

            CalendarEvent? linkedEvent = null;
            if (entry.StartAt.HasValue && entry.EndAt.HasValue)
            {
                uniCalendar ??= await EnsureUniversityCalendarAsync(userId.Value, ct);
                var prefix = !string.IsNullOrWhiteSpace(activity.Course.Code) ? activity.Course.Code : activity.Course.Name;
                var eventTitle = $"{prefix} · {trimmedTitle}";
                if (eventTitle.Length > 200) eventTitle = eventTitle[..200];

                var descBuilder = new StringBuilder(activity.Title ?? UniversityConstants.GetDefaultActivityLabel(activity.ActivityType));
                if (cleanTheme is not null) descBuilder.Append("\nTheme: ").Append(cleanTheme);
                if (cleanNotes is not null) descBuilder.Append("\nNotes: ").Append(cleanNotes);

                linkedEvent = new CalendarEvent
                {
                    Id = Guid.NewGuid(),
                    CalendarId = uniCalendar.Id,
                    UserId = userId.Value,
                    Title = eventTitle,
                    Description = descBuilder.ToString(),
                    Location = cleanLocation,
                    StartAt = entry.StartAt.Value.ToUniversalTime(),
                    EndAt = entry.EndAt.Value.ToUniversalTime(),
                    IsAllDay = entry.IsAllDay,
                    Timezone = uniCalendar.Timezone,
                    Status = "confirmed",
                    Source = UniversityConstants.CalendarEventSource,
                    CreatedAt = now,
                    UpdatedAt = now,
                };
                db.CalendarEvents.Add(linkedEvent);
            }

            var item = new UniversityActivityItem
            {
                Id = Guid.NewGuid(),
                ActivityId = activity.Id,
                CourseId = activity.CourseId,
                UserId = userId.Value,
                CalendarEventId = linkedEvent?.Id,
                CalendarEvent = linkedEvent,
                Title = trimmedTitle,
                Theme = cleanTheme,
                Notes = cleanNotes,
                SequenceNumber = entry.SequenceNumber,
                AttendanceStatus = "pending",
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.UniversityActivityItems.Add(item);
            createdPairs.Add((item, linkedEvent));
        }

        await db.SaveChangesAsync(ct);

        var dtos = createdPairs.Select(p => new UniversityActivityItemDto(
            p.Item.Id,
            p.Item.ActivityId,
            p.Item.CourseId,
            p.Item.CalendarEventId,
            p.Item.Title,
            p.Item.Theme,
            p.Item.Notes,
            p.Item.SequenceNumber,
            p.Item.AttendanceStatus,
            p.Event?.StartAt,
            p.Event?.EndAt,
            p.Event?.IsAllDay ?? false,
            p.Event?.Location,
            p.Item.MetadataJson,
            p.Item.CreatedAt,
            p.Item.UpdatedAt)).ToList();

        return KnowledgeResult.Ok(new BatchCreateActivityItemsResponse(activity.Id, activity.CourseId, dtos.Count, dtos));
    }

    public Task<KnowledgeResult<LearningCurriculumDetailDto>> CreateCurriculumAsync(
        ClaimsPrincipal principal,
        bool requirePatScope,
        CreateCurriculumRequest request,
        CancellationToken ct) =>
        learningService.CreateCurriculumAsync(principal, requirePatScope, request, ct);

    public Task<KnowledgeResult<LearningCurriculumDetailDto>> UpdateCurriculumStructureAsync(
        ClaimsPrincipal principal,
        bool requirePatScope,
        Guid curriculumId,
        UpdateCurriculumStructureRequest request,
        CancellationToken ct) =>
        learningService.UpdateCurriculumStructureAsync(principal, requirePatScope, curriculumId, request, ct);

    private static readonly JsonSerializerOptions QuizJsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private sealed record ResolvedStudyParents(
        Guid? CourseId,
        Guid? UniversityActivityItemId,
        Guid? LearningCurriculumId,
        Guid? LearningTopicId,
        Guid? LearnSessionId);

    private async Task<KnowledgeResult<ResolvedStudyParents>> ResolveStudyTargetParentsAsync(
        Guid userId,
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid? courseId,
        Guid? universityActivityItemId,
        Guid? learningCurriculumId,
        Guid? learningTopicId,
        Guid? learnSessionId,
        CancellationToken ct)
    {
        var hasUniParent = courseId.HasValue || universityActivityItemId.HasValue;
        var hasLearningParent = learningCurriculumId.HasValue || learningTopicId.HasValue;

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes)
        {
            if (hasLearningParent && !hasUniParent)
            {
                if (!HasScope(principal, "learning:write"))
                {
                    return KnowledgeResult.Forbidden<ResolvedStudyParents>("Missing required scope: learning:write");
                }
            }
            else if (hasUniParent && !hasLearningParent)
            {
                if (!HasScope(principal, "university:write"))
                {
                    return KnowledgeResult.Forbidden<ResolvedStudyParents>("Missing required scope: university:write");
                }
            }
            else if (learnSessionId.HasValue && !hasUniParent && !hasLearningParent)
            {
                if (!HasScope(principal, "learning:write"))
                {
                    return KnowledgeResult.Forbidden<ResolvedStudyParents>("Missing required scope: learning:write");
                }
            }
            else if (!HasScope(principal, "university:write") && !HasScope(principal, "learning:write"))
            {
                return KnowledgeResult.Forbidden<ResolvedStudyParents>("Missing required scope: university:write or learning:write");
            }
        }

        if (hasUniParent && hasLearningParent)
        {
            return KnowledgeResult.BadRequest<ResolvedStudyParents>(
                "Cannot link to both a university course and a learning curriculum.");
        }

        if (learnSessionId.HasValue)
        {
            var sessionExists = await db.LearnSessions
                .AsNoTracking()
                .AnyAsync(s => s.Id == learnSessionId.Value && s.UserId == userId, ct);
            if (!sessionExists)
            {
                return KnowledgeResult.NotFound<ResolvedStudyParents>("Learn session not found.");
            }
        }

        if (universityActivityItemId.HasValue)
        {
            var item = await db.UniversityActivityItems
                .AsNoTracking()
                .FirstOrDefaultAsync(i => i.Id == universityActivityItemId.Value && i.UserId == userId, ct);
            if (item is null)
            {
                return KnowledgeResult.NotFound<ResolvedStudyParents>("University activity item not found.");
            }

            if (courseId.HasValue && courseId.Value != item.CourseId)
            {
                return KnowledgeResult.BadRequest<ResolvedStudyParents>("Activity item does not belong to the specified course.");
            }

            return KnowledgeResult.Ok(new ResolvedStudyParents(item.CourseId, item.Id, null, null, learnSessionId));
        }

        if (courseId.HasValue)
        {
            var courseExists = await db.UniversityCourses
                .AsNoTracking()
                .AnyAsync(c => c.Id == courseId.Value && c.UserId == userId, ct);
            if (!courseExists)
            {
                return KnowledgeResult.NotFound<ResolvedStudyParents>("University course not found.");
            }

            return KnowledgeResult.Ok(new ResolvedStudyParents(courseId.Value, null, null, null, learnSessionId));
        }

        if (learningTopicId.HasValue)
        {
            var topic = await db.LearningTopics
                .AsNoTracking()
                .FirstOrDefaultAsync(t => t.Id == learningTopicId.Value && t.UserId == userId, ct);
            if (topic is null)
            {
                return KnowledgeResult.NotFound<ResolvedStudyParents>("Learning topic not found.");
            }

            if (learningCurriculumId.HasValue && learningCurriculumId.Value != topic.CurriculumId)
            {
                return KnowledgeResult.BadRequest<ResolvedStudyParents>("Learning topic does not belong to the specified curriculum.");
            }

            return KnowledgeResult.Ok(new ResolvedStudyParents(null, null, topic.CurriculumId, topic.Id, learnSessionId));
        }

        if (learningCurriculumId.HasValue)
        {
            var curriculumExists = await db.LearningCurriculums
                .AsNoTracking()
                .AnyAsync(c => c.Id == learningCurriculumId.Value && c.UserId == userId, ct);
            if (!curriculumExists)
            {
                return KnowledgeResult.NotFound<ResolvedStudyParents>("Learning curriculum not found.");
            }

            return KnowledgeResult.Ok(new ResolvedStudyParents(null, null, learningCurriculumId.Value, null, learnSessionId));
        }

        if (learnSessionId.HasValue)
        {
            return KnowledgeResult.Ok(new ResolvedStudyParents(null, null, null, null, learnSessionId));
        }

        return KnowledgeResult.BadRequest<ResolvedStudyParents>(
            "At least one parent (courseId, universityActivityItemId, learningCurriculumId, learningTopicId, or learnSessionId) is required.");
    }

    private static KnowledgeResult<T> ForwardError<T, TSource>(KnowledgeResult<TSource> source) =>
        new(default, source.Error, source.StatusCode);

    public async Task<KnowledgeResult<UniversityQuizDetailDto>> CreateQuizAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid? courseId,
        Guid? universityActivityItemId,
        string? title,
        string? description,
        IReadOnlyList<QuizQuestionDto> questions,
        CancellationToken ct,
        Guid? learningCurriculumId = null,
        Guid? learningTopicId = null,
        Guid? learnSessionId = null,
        string? purpose = null)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityQuizDetailDto>();

        var parentsResult = await ResolveStudyTargetParentsAsync(
            userId.Value,
            principal,
            enforceAgentRules,
            courseId,
            universityActivityItemId,
            learningCurriculumId,
            learningTopicId,
            learnSessionId,
            ct);
        if (!parentsResult.IsSuccess || parentsResult.Value is null)
        {
            return ForwardError<UniversityQuizDetailDto, ResolvedStudyParents>(parentsResult);
        }

        var parents = parentsResult.Value;

        var trimmedTitle = title?.Trim() ?? string.Empty;
        if (trimmedTitle.Length is 0 or > 200)
        {
            return KnowledgeResult.BadRequest<UniversityQuizDetailDto>("Quiz title must be 1–200 characters.");
        }

        var normalizedPurpose = string.IsNullOrWhiteSpace(purpose)
            ? "practice"
            : purpose.Trim().ToLowerInvariant();
        if (!LearningConstants.ValidQuizPurposes.Contains(normalizedPurpose))
        {
            return KnowledgeResult.BadRequest<UniversityQuizDetailDto>(
                "Quiz purpose must be practice, diagnostic, or verification.");
        }

        if (questions is null || questions.Count == 0 || questions.Count > 50)
        {
            return KnowledgeResult.BadRequest<UniversityQuizDetailDto>("Quiz must contain between 1 and 50 questions.");
        }

        var candidateUniTargetIds = new HashSet<Guid>();
        var candidateTopicTargetIds = new HashSet<Guid>();
        var normalizedQuestions = new List<QuizQuestionDto>(questions.Count);
        for (var i = 0; i < questions.Count; i++)
        {
            var q = questions[i];
            var prompt = q?.Prompt?.Trim() ?? string.Empty;
            if (prompt.Length == 0)
            {
                return KnowledgeResult.BadRequest<UniversityQuizDetailDto>($"Question #{i + 1}: prompt is required.");
            }

            var options = q?.Options?.Select(o => o?.Trim() ?? string.Empty).Where(o => o.Length > 0).ToList() ?? [];
            if (options.Count < 2 || options.Count > 6)
            {
                return KnowledgeResult.BadRequest<UniversityQuizDetailDto>($"Question #{i + 1}: must have 2–6 non-empty options.");
            }

            if (q!.CorrectIndex < 0 || q.CorrectIndex >= options.Count)
            {
                return KnowledgeResult.BadRequest<UniversityQuizDetailDto>($"Question #{i + 1}: correctIndex ({q.CorrectIndex}) is out of range (0..{options.Count - 1}).");
            }

            var explanation = string.IsNullOrWhiteSpace(q.Explanation)
                ? "See the course material for details."
                : q.Explanation.Trim();
            var sourceRef = string.IsNullOrWhiteSpace(q.SourceReference) ? null : q.SourceReference.Trim();

            var normalizedConcepts = NormalizeQuestionConcepts(q.Concepts);

            var hasTargetKind = !string.IsNullOrWhiteSpace(q.TargetKind);
            var hasTargetId = q.TargetId.HasValue;
            if (hasTargetKind != hasTargetId)
            {
                return KnowledgeResult.BadRequest<UniversityQuizDetailDto>(
                    $"Question #{i + 1}: targetKind and targetId must be provided together.");
            }

            string? normalizedTargetKind = null;
            Guid? normalizedTargetId = null;
            if (hasTargetKind)
            {
                normalizedTargetKind = q.TargetKind!.Trim().ToLowerInvariant();
                normalizedTargetId = q.TargetId!.Value;
                if (normalizedTargetKind == LearningConstants.MasteryTargetUniItem)
                {
                    candidateUniTargetIds.Add(normalizedTargetId.Value);
                }
                else if (normalizedTargetKind == LearningConstants.MasteryTargetLearningTopic)
                {
                    candidateTopicTargetIds.Add(normalizedTargetId.Value);
                }
                else
                {
                    return KnowledgeResult.BadRequest<UniversityQuizDetailDto>(
                        $"Question #{i + 1}: targetKind must be 'uni_item' or 'learning_topic'.");
                }
            }

            normalizedQuestions.Add(new QuizQuestionDto(
                prompt,
                options,
                q.CorrectIndex,
                explanation,
                sourceRef,
                normalizedConcepts,
                normalizedTargetKind,
                normalizedTargetId));
        }

        if (candidateUniTargetIds.Count > 0)
        {
            var ownedUniCount = await db.UniversityActivityItems
                .AsNoTracking()
                .CountAsync(i => i.UserId == userId.Value && candidateUniTargetIds.Contains(i.Id), ct);
            if (ownedUniCount != candidateUniTargetIds.Count)
            {
                return KnowledgeResult.NotFound<UniversityQuizDetailDto>("Referenced university activity item target not found.");
            }
        }

        if (candidateTopicTargetIds.Count > 0)
        {
            var ownedTopicCount = await db.LearningTopics
                .AsNoTracking()
                .CountAsync(t => t.UserId == userId.Value && candidateTopicTargetIds.Contains(t.Id), ct);
            if (ownedTopicCount != candidateTopicTargetIds.Count)
            {
                return KnowledgeResult.NotFound<UniversityQuizDetailDto>("Referenced learning topic target not found.");
            }
        }

        var cleanDesc = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
        if (cleanDesc is not null && cleanDesc.Length > 500) cleanDesc = cleanDesc[..500];

        var now = DateTimeOffset.UtcNow;
        var entity = new UniversityQuiz
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            CourseId = parents.CourseId,
            UniversityActivityItemId = parents.UniversityActivityItemId,
            LearningCurriculumId = parents.LearningCurriculumId,
            LearningTopicId = parents.LearningTopicId,
            LearnSessionId = parents.LearnSessionId,
            Purpose = normalizedPurpose,
            Title = trimmedTitle,
            Description = cleanDesc,
            QuestionsJson = JsonSerializer.Serialize(normalizedQuestions, QuizJsonOptions),
            QuestionCount = normalizedQuestions.Count,
            AttemptCount = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityQuizzes.Add(entity);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(QuizEndpoints.ToDetailDto(entity));
    }

    public async Task<KnowledgeResult<UniversityFlashcardDeckDetailDto>> CreateFlashcardDeckAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid? courseId,
        Guid? universityActivityItemId,
        string? title,
        string? description,
        IReadOnlyList<FlashcardItemDto>? cards,
        CancellationToken ct,
        Guid? learningCurriculumId = null,
        Guid? learningTopicId = null,
        Guid? learnSessionId = null)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityFlashcardDeckDetailDto>();

        var parentsResult = await ResolveStudyTargetParentsAsync(
            userId.Value,
            principal,
            enforceAgentRules,
            courseId,
            universityActivityItemId,
            learningCurriculumId,
            learningTopicId,
            learnSessionId,
            ct);
        if (!parentsResult.IsSuccess || parentsResult.Value is null)
        {
            return ForwardError<UniversityFlashcardDeckDetailDto, ResolvedStudyParents>(parentsResult);
        }

        var parents = parentsResult.Value;

        var trimmedTitle = (title ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(trimmedTitle) || trimmedTitle.Length > 200)
        {
            return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>("Flashcard deck title must be 1–200 characters.");
        }

        if (cards is null || cards.Count == 0 || cards.Count > 100)
        {
            return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>("Flashcard deck must contain between 1 and 100 cards.");
        }

        var normalizedCards = new List<FlashcardItemDto>(cards.Count);
        for (var i = 0; i < cards.Count; i++)
        {
            var c = cards[i];
            if (c is null)
            {
                return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>($"Card #{i + 1}: card entry cannot be null.");
            }

            var front = (c.Front ?? string.Empty).Trim();
            if (string.IsNullOrEmpty(front))
            {
                return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>($"Card #{i + 1}: front is required.");
            }
            if (front.Length > 2000) front = front[..2000];

            var back = (c.Back ?? string.Empty).Trim();
            if (string.IsNullOrEmpty(back))
            {
                return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>($"Card #{i + 1}: back is required.");
            }
            if (back.Length > 4000) back = back[..4000];

            var hint = string.IsNullOrWhiteSpace(c.Hint) ? null : c.Hint.Trim();
            if (hint is not null && hint.Length > 500) hint = hint[..500];
            var category = string.IsNullOrWhiteSpace(c.Category) ? null : c.Category.Trim();
            if (category is not null && category.Length > 48) category = category[..48];
            var sourceRef = string.IsNullOrWhiteSpace(c.SourceReference) ? null : c.SourceReference.Trim();
            if (sourceRef is not null && sourceRef.Length > 200) sourceRef = sourceRef[..200];

            normalizedCards.Add(new FlashcardItemDto(front, back, hint, category, sourceRef));
        }

        var cardsJson = JsonSerializer.Serialize(normalizedCards, QuizJsonOptions);
        if (System.Text.Encoding.UTF8.GetByteCount(cardsJson) > 262_144)
        {
            return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>("Flashcard deck payload exceeds the 256 KB limit.");
        }

        var cleanDesc = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
        if (cleanDesc is not null && cleanDesc.Length > 500) cleanDesc = cleanDesc[..500];

        var now = DateTimeOffset.UtcNow;
        var entity = new UniversityFlashcardDeck
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            CourseId = parents.CourseId,
            UniversityActivityItemId = parents.UniversityActivityItemId,
            LearningCurriculumId = parents.LearningCurriculumId,
            LearningTopicId = parents.LearningTopicId,
            LearnSessionId = parents.LearnSessionId,
            Title = trimmedTitle,
            Description = cleanDesc,
            CardsJson = cardsJson,
            CardCount = normalizedCards.Count,
            AttemptCount = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityFlashcardDecks.Add(entity);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(FlashcardEndpoints.ToDetailDto(entity));
    }

    private static List<string>? NormalizeQuestionConcepts(IReadOnlyList<string>? concepts)
    {
        if (concepts is null || concepts.Count == 0)
        {
            return null;
        }

        var list = new List<string>(Math.Min(concepts.Count, 10));
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in concepts)
        {
            var trimmed = TrimOrNull(raw, 80);
            if (trimmed is not null && seen.Add(trimmed))
            {
                list.Add(trimmed);
                if (list.Count >= 10)
                {
                    break;
                }
            }
        }

        return list.Count > 0 ? list : null;
    }

    private const int MaxExplainerHtmlLength = 512 * 1024;
    private const int MaxExplainerRevisions = 10;
    private const int MaxExplainerPatches = 50;

    public async Task<KnowledgeResult<UniversityExplainerDetailDto>> CreateExplainerAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid? courseId,
        Guid? universityActivityItemId,
        Guid? chatThreadId,
        string? title,
        string? description,
        string? htmlContent,
        CancellationToken ct,
        Guid? learningCurriculumId = null,
        Guid? learningTopicId = null,
        Guid? learnSessionId = null)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityExplainerDetailDto>();

        var hasAnyParent = courseId.HasValue
            || universityActivityItemId.HasValue
            || learningCurriculumId.HasValue
            || learningTopicId.HasValue
            || learnSessionId.HasValue;

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (!hasAnyParent && enforceScopes && !HasScope(principal, "notes:write"))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>("Missing required scope: notes:write");
        }

        var trimmedTitle = title?.Trim() ?? string.Empty;
        if (trimmedTitle.Length is 0 or > 200)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer title must be 1–200 characters.");
        }

        var trimmedHtml = htmlContent?.Trim() ?? string.Empty;
        if (trimmedHtml.Length == 0)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer html content is required.");
        }

        if (trimmedHtml.Length > MaxExplainerHtmlLength)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer html content exceeds maximum size (512 KB).");
        }

        Guid? resolvedCourseId = null;
        Guid? resolvedItemId = null;
        Guid? resolvedLearningCurriculumId = null;
        Guid? resolvedLearningTopicId = null;
        Guid? resolvedLearnSessionId = null;

        if (hasAnyParent)
        {
            var parentsResult = await ResolveStudyTargetParentsAsync(
                userId.Value,
                principal,
                enforceAgentRules,
                courseId,
                universityActivityItemId,
                learningCurriculumId,
                learningTopicId,
                learnSessionId,
                ct);
            if (!parentsResult.IsSuccess || parentsResult.Value is null)
            {
                return ForwardError<UniversityExplainerDetailDto, ResolvedStudyParents>(parentsResult);
            }

            resolvedCourseId = parentsResult.Value.CourseId;
            resolvedItemId = parentsResult.Value.UniversityActivityItemId;
            resolvedLearningCurriculumId = parentsResult.Value.LearningCurriculumId;
            resolvedLearningTopicId = parentsResult.Value.LearningTopicId;
            resolvedLearnSessionId = parentsResult.Value.LearnSessionId;
        }

        Guid? verifiedThreadId = null;
        if (chatThreadId.HasValue)
        {
            var threadExists = await db.ChatThreads
                .AsNoTracking()
                .AnyAsync(t => t.Id == chatThreadId.Value && t.UserId == userId.Value, ct);
            if (threadExists) verifiedThreadId = chatThreadId.Value;
        }

        var cleanDesc = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
        if (cleanDesc is not null && cleanDesc.Length > 500) cleanDesc = cleanDesc[..500];

        var now = DateTimeOffset.UtcNow;
        var entity = new UniversityExplainer
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            CourseId = resolvedCourseId,
            UniversityActivityItemId = resolvedItemId,
            LearningCurriculumId = resolvedLearningCurriculumId,
            LearningTopicId = resolvedLearningTopicId,
            LearnSessionId = resolvedLearnSessionId,
            ChatThreadId = verifiedThreadId,
            Title = trimmedTitle,
            Description = cleanDesc,
            HtmlContent = trimmedHtml,
            Version = 1,
            RevisionsJson = "[]",
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityExplainers.Add(entity);
        await db.SaveChangesAsync(ct);

        return KnowledgeResult.Ok(ExplainerEndpoints.ToDetailDto(entity));
    }

    private static string GetExplainerRequiredScope(UniversityExplainer entity, string action) =>
        entity.CourseId.HasValue
            ? $"university:{action}"
            : (entity.LearningCurriculumId.HasValue || entity.LearningTopicId.HasValue)
                ? $"learning:{action}"
                : $"notes:{action}";

    public async Task<KnowledgeResult<UniversityExplainerDetailDto>> GetExplainerAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid explainerId,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityExplainerDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes
            && !HasScope(principal, "university:read")
            && !HasScope(principal, "notes:read")
            && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>("Missing required scope: university:read, learning:read, or notes:read");
        }

        var entity = await db.UniversityExplainers
            .AsNoTracking()
            .FirstOrDefaultAsync(e => e.Id == explainerId && e.UserId == userId.Value, ct);
        if (entity is null)
        {
            return KnowledgeResult.NotFound<UniversityExplainerDetailDto>("Interactive explainer not found.");
        }

        var requiredScope = GetExplainerRequiredScope(entity, "read");
        if (enforceScopes && !HasScope(principal, requiredScope))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>($"Missing required scope: {requiredScope}");
        }

        return KnowledgeResult.Ok(ExplainerEndpoints.ToDetailDto(entity));
    }

    public async Task<KnowledgeResult<UniversityExplainerDetailDto>> UpdateExplainerAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid explainerId,
        string? title,
        string? description,
        string? htmlContent,
        Guid? chatThreadId,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityExplainerDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes
            && !HasScope(principal, "university:write")
            && !HasScope(principal, "notes:write")
            && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>("Missing required scope: university:write, learning:write, or notes:write");
        }

        var entity = await db.UniversityExplainers
            .FirstOrDefaultAsync(e => e.Id == explainerId && e.UserId == userId.Value, ct);
        if (entity is null)
        {
            return KnowledgeResult.NotFound<UniversityExplainerDetailDto>("Interactive explainer not found.");
        }

        var requiredScope = GetExplainerRequiredScope(entity, "write");
        if (enforceScopes && !HasScope(principal, requiredScope))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>($"Missing required scope: {requiredScope}");
        }

        var nextTitle = title is not null ? title.Trim() : entity.Title;
        if (nextTitle.Length is 0 or > 200)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer title must be 1–200 characters.");
        }

        var nextHtml = htmlContent is not null ? htmlContent.Trim() : entity.HtmlContent;
        if (nextHtml.Length == 0)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer html content cannot be empty.");
        }

        if (nextHtml.Length > MaxExplainerHtmlLength)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer html content exceeds maximum size (512 KB).");
        }

        var nextDesc = description is not null
            ? (string.IsNullOrWhiteSpace(description) ? null : description.Trim())
            : entity.Description;
        if (nextDesc is not null && nextDesc.Length > 500) nextDesc = nextDesc[..500];

        PushExplainerRevision(entity);
        entity.Title = nextTitle;
        entity.Description = nextDesc;
        entity.HtmlContent = nextHtml;
        entity.Version += 1;
        entity.UpdatedAt = DateTimeOffset.UtcNow;

        if (chatThreadId.HasValue && entity.ChatThreadId is null)
        {
            var threadExists = await db.ChatThreads
                .AsNoTracking()
                .AnyAsync(t => t.Id == chatThreadId.Value && t.UserId == userId.Value, ct);
            if (threadExists) entity.ChatThreadId = chatThreadId.Value;
        }

        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(ExplainerEndpoints.ToDetailDto(entity));
    }

    public async Task<KnowledgeResult<UniversityExplainerDetailDto>> PatchExplainerAsync(
        ClaimsPrincipal principal,
        bool enforceAgentRules,
        Guid explainerId,
        IReadOnlyList<ExplainerPatchOperation> patches,
        string? title,
        string? description,
        Guid? chatThreadId,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<UniversityExplainerDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentRules);
        if (enforceScopes
            && !HasScope(principal, "university:write")
            && !HasScope(principal, "notes:write")
            && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>("Missing required scope: university:write, learning:write, or notes:write");
        }

        if (patches is null || patches.Count == 0)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("At least one patch operation is required.");
        }

        if (patches.Count > MaxExplainerPatches)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>($"Too many patch operations (max {MaxExplainerPatches}).");
        }

        var entity = await db.UniversityExplainers
            .FirstOrDefaultAsync(e => e.Id == explainerId && e.UserId == userId.Value, ct);
        if (entity is null)
        {
            return KnowledgeResult.NotFound<UniversityExplainerDetailDto>("Interactive explainer not found.");
        }

        var requiredScope = GetExplainerRequiredScope(entity, "write");
        if (enforceScopes && !HasScope(principal, requiredScope))
        {
            return KnowledgeResult.Forbidden<UniversityExplainerDetailDto>($"Missing required scope: {requiredScope}");
        }

        var workingHtml = entity.HtmlContent;
        for (var i = 0; i < patches.Count; i++)
        {
            var op = patches[i];
            if (string.IsNullOrEmpty(op.Find))
            {
                return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>($"Patch #{i + 1}: 'find' must be non-empty.");
            }

            var idx = workingHtml.IndexOf(op.Find, StringComparison.Ordinal);
            if (idx < 0)
            {
                return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>(
                    $"Patch #{i + 1}: target snippet was not found in the current explainer HTML. Call read_explainer first to inspect the exact text, or use update_explainer for a full rewrite.");
            }

            var replacement = op.Replace ?? string.Empty;
            var projectedLength = (long)workingHtml.Length - op.Find.Length + replacement.Length;
            if (projectedLength > MaxExplainerHtmlLength)
            {
                return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Patched explainer html exceeds maximum size (512 KB).");
            }

            workingHtml = string.Concat(workingHtml.AsSpan(0, idx), replacement, workingHtml.AsSpan(idx + op.Find.Length));
        }

        if (string.IsNullOrWhiteSpace(workingHtml))
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Patched explainer html content cannot be empty.");
        }

        var nextTitle = title is not null ? title.Trim() : entity.Title;
        if (nextTitle.Length is 0 or > 200)
        {
            return KnowledgeResult.BadRequest<UniversityExplainerDetailDto>("Explainer title must be 1–200 characters.");
        }

        var nextDesc = description is not null
            ? (string.IsNullOrWhiteSpace(description) ? null : description.Trim())
            : entity.Description;
        if (nextDesc is not null && nextDesc.Length > 500) nextDesc = nextDesc[..500];

        PushExplainerRevision(entity);
        entity.Title = nextTitle;
        entity.Description = nextDesc;
        entity.HtmlContent = workingHtml;
        entity.Version += 1;
        entity.UpdatedAt = DateTimeOffset.UtcNow;

        if (chatThreadId.HasValue && entity.ChatThreadId is null)
        {
            var threadExists = await db.ChatThreads
                .AsNoTracking()
                .AnyAsync(t => t.Id == chatThreadId.Value && t.UserId == userId.Value, ct);
            if (threadExists) entity.ChatThreadId = chatThreadId.Value;
        }

        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(ExplainerEndpoints.ToDetailDto(entity));
    }

    private static void PushExplainerRevision(UniversityExplainer entity)
    {
        var snapshots = ExplainerEndpoints.DeserializeRevisions(entity.RevisionsJson);
        snapshots.Add(new ExplainerRevisionSnapshot(
            entity.Version,
            entity.Title,
            entity.Description,
            entity.HtmlContent,
            entity.UpdatedAt));
        if (snapshots.Count > MaxExplainerRevisions)
        {
            snapshots = snapshots.Skip(snapshots.Count - MaxExplainerRevisions).ToList();
        }

        entity.RevisionsJson = JsonSerializer.Serialize(snapshots, ExplainerEndpoints.JsonOptions);
    }

    private async Task<ExtractedPdfImageDto> SaveExtractedInlineImageAsync(
        Guid userId,
        Guid noteId,
        int pageNum,
        int figIndex,
        int width,
        int height,
        byte[] imageBytes,
        string contentType,
        string extension,
        CancellationToken ct)
    {
        var newId = Guid.NewGuid();
        var storageKey = $"{userId:N}/{newId:N}";
        var sha256 = Convert.ToHexStringLower(SHA256.HashData(imageBytes));

        await using var imgStream = new MemoryStream(imageBytes);
        await storage.SaveAsync(storageKey, imgStream, ct);

        var fileName = string.Create(CultureInfo.InvariantCulture, $"pdf-p{pageNum}-fig{figIndex}.{extension}");
        db.Attachments.Add(new Attachment
        {
            Id = newId,
            UserId = userId,
            Kind = AttachmentKinds.InlineImage,
            FileName = fileName,
            ContentType = contentType,
            SizeBytes = imageBytes.Length,
            Sha256 = sha256,
            StorageKey = storageKey,
            NoteId = noteId,
            AllowAgentRead = true,
            TextExtractionStatus = AttachmentExtractionStatuses.Unsupported,
            CreatedAt = DateTimeOffset.UtcNow,
        });

        var url = $"/api/attachments/{newId}";
        var md = string.Create(CultureInfo.InvariantCulture, $"![Slide {pageNum} figure {figIndex}]({url})");
        return new ExtractedPdfImageDto(newId, pageNum, width, height, url, md);
    }

    private static async Task<byte[]?> TryRenderPdfPageWithPdftoppmAsync(
        byte[] pdfBytes,
        int pageNum,
        CancellationToken ct)
    {
        var tempDir = Path.Combine(Path.GetTempPath(), $"atrium-pdf-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempDir);
        try
        {
            var pdfPath = Path.Combine(tempDir, "input.pdf");
            var outPrefix = Path.Combine(tempDir, "slide");
            await File.WriteAllBytesAsync(pdfPath, pdfBytes, ct);

            using var process = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = "pdftoppm",
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                },
            };
            process.StartInfo.ArgumentList.Add("-png");
            process.StartInfo.ArgumentList.Add("-r");
            process.StartInfo.ArgumentList.Add("150");
            process.StartInfo.ArgumentList.Add("-f");
            process.StartInfo.ArgumentList.Add(pageNum.ToString(CultureInfo.InvariantCulture));
            process.StartInfo.ArgumentList.Add("-l");
            process.StartInfo.ArgumentList.Add(pageNum.ToString(CultureInfo.InvariantCulture));
            process.StartInfo.ArgumentList.Add(pdfPath);
            process.StartInfo.ArgumentList.Add(outPrefix);

            if (!process.Start()) return null;

            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(10));
            try
            {
                await process.WaitForExitAsync(timeoutCts.Token);
            }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch { /* best effort */ }
                return null;
            }

            if (process.ExitCode != 0) return null;

            var pngFile = Directory.GetFiles(tempDir, "slide*.png").FirstOrDefault();
            if (pngFile is null) return null;
            return await File.ReadAllBytesAsync(pngFile, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return null;
        }
        finally
        {
            try { Directory.Delete(tempDir, recursive: true); } catch { /* best effort */ }
        }
    }

    private async Task<UserCalendar> EnsureUniversityCalendarAsync(Guid userId, CancellationToken ct)
    {
        var calendars = await CalendarEndpoints.EnsureUserCalendarsAsync(db, userId, ct);
        var existing = calendars.FirstOrDefault(c =>
            string.Equals(c.Module, UniversityConstants.CalendarModuleKey, StringComparison.OrdinalIgnoreCase));
        if (existing is not null) return existing;

        var tz = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.Timezone).FirstOrDefaultAsync(ct) ?? "UTC";
        var now = DateTimeOffset.UtcNow;
        var created = new UserCalendar
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = UniversityConstants.DefaultCalendarName,
            Description = UniversityConstants.DefaultCalendarDescription,
            Color = UniversityConstants.DefaultCalendarColor,
            Timezone = string.IsNullOrWhiteSpace(tz) ? "UTC" : tz,
            IsDefault = false,
            IsVisible = true,
            Module = UniversityConstants.CalendarModuleKey,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Calendars.Add(created);
        await db.SaveChangesAsync(ct);
        return created;
    }

    private async Task<bool> IsFolderChainAgentReadableAsync(Guid userId, Guid folderId, CancellationToken ct)
    {
        var folders = await db.NoteFolders
            .AsNoTracking()
            .Where(f => f.UserId == userId && f.DeletedAt == null)
            .ToDictionaryAsync(f => f.Id, ct);

        Guid? current = folderId;
        var guard = 0;
        while (current.HasValue && guard++ < 64)
        {
            if (!folders.TryGetValue(current.Value, out var folder) || !folder.AllowAgentRead)
            {
                return false;
            }

            current = folder.ParentFolderId;
        }

        return !current.HasValue;
    }

    private static bool ShouldEnforceAgentRules(ClaimsPrincipal principal, bool enforceAgentRules) =>
        enforceAgentRules
        || string.Equals(principal.FindFirstValue(AuthConstants.AuthTypeClaim), AuthConstants.PatAuthType, StringComparison.Ordinal);

    private static bool HasScope(ClaimsPrincipal principal, string scope) =>
        principal.FindAll(AuthConstants.ScopeClaim)
            .Any(c => string.Equals(c.Value, scope, StringComparison.Ordinal));

    private static string? TrimOrNull(string? raw, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        return trimmed.Length <= maxLength ? trimmed : trimmed[..maxLength];
    }

    private static NoteDetailDto ToNoteDetailDto(Note n, string? linkLabel)
    {
        var linkKind = n.DailyDate.HasValue
            ? NoteLinkKinds.Daily
            : n.UniversityActivityItemId.HasValue
                ? NoteLinkKinds.UniversityItem
                : n.UniversityCourseId.HasValue
                    ? NoteLinkKinds.UniversityCourse
                    : n.LearningTopicId.HasValue
                        ? NoteLinkKinds.LearningTopic
                        : n.LearningCurriculumId.HasValue
                            ? NoteLinkKinds.LearningCurriculum
                            : n.CalendarEventId.HasValue
                                ? NoteLinkKinds.CalendarEvent
                                : NoteLinkKinds.General;

        return new NoteDetailDto(
            n.Id,
            n.FolderId,
            n.Title,
            n.Content,
            n.Tags.Select(t => t.Tag).OrderBy(t => t, StringComparer.Ordinal).ToList(),
            n.ContentHash,
            n.Version,
            n.AllowAgentRead,
            n.AllowAgentRead,
            n.CreatedAt,
            n.UpdatedAt,
            n.UniversityCourseId,
            n.UniversityActivityItemId,
            n.CalendarEventId,
            n.CalendarOccurrenceStartAt,
            linkKind,
            linkLabel,
            n.DailyDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            RecipeId: n.Recipe is { DeletedAt: null } ? n.Recipe.Id : null,
            LearningCurriculumId: n.LearningCurriculumId,
            LearningTopicId: n.LearningTopicId,
            NoteKind: n.NoteKind,
            PrimarySketchId: n.PrimarySketchId,
            ReadAloudScript: n.ReadAloudScript);
    }
}

