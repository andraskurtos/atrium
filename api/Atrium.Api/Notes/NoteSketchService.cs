using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Attachments;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.Storage;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Notes;

public sealed record NoteSketchPreviewResult(
    int StatusCode,
    string? Error,
    Stream? Stream,
    string? ContentType);

public sealed class NoteSketchService(
    AppDbContext db,
    IAttachmentStorage storage,
    AiConfigService aiConfigService,
    IHttpClientFactory httpClientFactory,
    TimeProvider? timeProvider = null)
{
    public const int MaxStrokeJsonBytes = 5 * 1024 * 1024;
    public const int MaxPreviewBytes = 10 * 1024 * 1024;
    public const int MaxTitleLength = 160;
    public const int MaxPageCount = 500;

    public const string DefaultHandwrittenStrokeJson =
        "{\"version\":1,\"activePageIndex\":0,\"pages\":[{\"id\":\"page-1\",\"width\":1200,\"height\":1550,\"paper\":\"dots\",\"strokes\":[]}]}";

    private const string TranscriptionSystemPrompt =
        "Transcribe the handwritten notes, equations, and diagrams in this image into clean GitHub-Flavored Markdown. Format all mathematics using LaTeX (`$...$` for inline, `$$...$$` for display equations). Describe any diagrams concisely in a blockquote (`> [Diagram: ...]`). Output only the transcribed Markdown without extra commentary.";

    private static readonly byte[] PngMagic = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    public async Task<KnowledgeResult<NoteSketchDto>> CreateAsync(
        Guid userId,
        CreateNoteSketchRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (request.NoteId.HasValue && request.LearnSessionId.HasValue)
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(
                "A sketch cannot belong to both a note and a learn session.");
        }

        if (!request.NoteId.HasValue && !request.LearnSessionId.HasValue)
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(
                "A sketch must belong to either a note or a learn session.");
        }

        if (!ValidateStrokeJson(request.StrokeJson, out var strokeError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(strokeError!);
        }

        if (request.PageCount < 1 || request.PageCount > MaxPageCount)
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(
                $"PageCount must be between 1 and {MaxPageCount}.");
        }

        if (!TryNormalizeTitle(request.Title, "Sketch", out var title, out var titleError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(titleError!);
        }

        if (!TryDecodePreviewPng(request.PreviewPngBase64, out var pngBytes, out var pngError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(pngError!);
        }

        Note? note = null;
        if (request.NoteId.HasValue)
        {
            note = await db.Notes
                .AsNoTracking()
                .FirstOrDefaultAsync(n => n.Id == request.NoteId.Value && n.UserId == userId && n.DeletedAt == null, ct);
            if (note is null)
            {
                return KnowledgeResult.NotFound<NoteSketchDto>("Note not found.");
            }
        }
        else if (request.LearnSessionId.HasValue)
        {
            var sessionExists = await db.LearnSessions
                .AsNoTracking()
                .AnyAsync(s => s.Id == request.LearnSessionId.Value && s.UserId == userId, ct);
            if (!sessionExists)
            {
                return KnowledgeResult.NotFound<NoteSketchDto>("Learn session not found.");
            }

            var scratchpadExists = await db.NoteSketches
                .AsNoTracking()
                .AnyAsync(s => s.LearnSessionId == request.LearnSessionId.Value && s.UserId == userId, ct);
            if (scratchpadExists)
            {
                return KnowledgeResult.BadRequest<NoteSketchDto>(
                    "Learn session already has a scratchpad; use the scratchpad update endpoint.");
            }
        }

        var now = _timeProvider.GetUtcNow();
        var sketchId = Guid.NewGuid();
        Attachment? previewAttachment = null;

        if (pngBytes is not null)
        {
            previewAttachment = await SavePreviewAttachmentAsync(
                userId,
                sketchId,
                note?.Id,
                note is not null && note.AllowAgentRead,
                pngBytes,
                now,
                ct);
            db.Attachments.Add(previewAttachment);
        }

        var sketch = new NoteSketch
        {
            Id = sketchId,
            UserId = userId,
            NoteId = request.NoteId,
            LearnSessionId = request.LearnSessionId,
            Title = title,
            StrokeJson = request.StrokeJson,
            PreviewAttachmentId = previewAttachment?.Id,
            PageCount = request.PageCount,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.NoteSketches.Add(sketch);
        await db.SaveChangesAsync(ct);

        return new KnowledgeResult<NoteSketchDto>(ToDto(sketch), null, StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<NoteSketchDto>> GetAsync(
        Guid userId,
        Guid sketchId,
        CancellationToken ct)
    {
        var sketch = await db.NoteSketches
            .AsNoTracking()
            .Include(s => s.Note)
            .FirstOrDefaultAsync(s => s.Id == sketchId && s.UserId == userId, ct);

        if (sketch is null || sketch.Note is { DeletedAt: not null })
        {
            return KnowledgeResult.NotFound<NoteSketchDto>("Sketch not found.");
        }

        return KnowledgeResult.Ok(ToDto(sketch));
    }

    public async Task<KnowledgeResult<NoteSketchDto>> UpdateAsync(
        Guid userId,
        Guid sketchId,
        UpdateNoteSketchRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!ValidateStrokeJson(request.StrokeJson, out var strokeError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(strokeError!);
        }

        if (request.PageCount < 1 || request.PageCount > MaxPageCount)
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(
                $"PageCount must be between 1 and {MaxPageCount}.");
        }

        if (!TryDecodePreviewPng(request.PreviewPngBase64, out var pngBytes, out var pngError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(pngError!);
        }

        var sketch = await db.NoteSketches
            .Include(s => s.Note)
            .Include(s => s.PreviewAttachment)
            .FirstOrDefaultAsync(s => s.Id == sketchId && s.UserId == userId, ct);

        if (sketch is null || sketch.Note is { DeletedAt: not null })
        {
            return KnowledgeResult.NotFound<NoteSketchDto>("Sketch not found.");
        }

        if (request.Title is not null)
        {
            if (!TryNormalizeTitle(request.Title, sketch.Title, out var title, out var titleError))
            {
                return KnowledgeResult.BadRequest<NoteSketchDto>(titleError!);
            }

            sketch.Title = title;
        }

        var now = _timeProvider.GetUtcNow();
        sketch.StrokeJson = request.StrokeJson;
        sketch.PageCount = request.PageCount;
        sketch.UpdatedAt = now;

        Attachment? oldAttachment = null;
        if (pngBytes is not null)
        {
            oldAttachment = sketch.PreviewAttachment;
            var newAttachment = await SavePreviewAttachmentAsync(
                userId,
                sketch.Id,
                sketch.NoteId,
                sketch.Note?.AllowAgentRead ?? true,
                pngBytes,
                now,
                ct);
            db.Attachments.Add(newAttachment);
            sketch.PreviewAttachmentId = newAttachment.Id;
            sketch.PreviewAttachment = newAttachment;
        }

        await db.SaveChangesAsync(ct);

        if (oldAttachment is not null)
        {
            db.Attachments.Remove(oldAttachment);
            await db.SaveChangesAsync(ct);
            await SafeDeleteStorageFileAsync(oldAttachment.StorageKey, ct);
        }

        return KnowledgeResult.Ok(ToDto(sketch));
    }

    public async Task<KnowledgeResult<bool>> DeleteAsync(
        Guid userId,
        Guid sketchId,
        CancellationToken ct)
    {
        var sketch = await db.NoteSketches
            .Include(s => s.PreviewAttachment)
            .FirstOrDefaultAsync(s => s.Id == sketchId && s.UserId == userId, ct);

        if (sketch is null)
        {
            return KnowledgeResult.NotFound<bool>("Sketch not found.");
        }

        var referencingNotes = await db.Notes
            .Where(n => n.UserId == userId && n.PrimarySketchId == sketch.Id)
            .ToListAsync(ct);
        foreach (var note in referencingNotes)
        {
            note.PrimarySketchId = null;
        }

        var oldAttachment = sketch.PreviewAttachment;
        db.NoteSketches.Remove(sketch);
        await db.SaveChangesAsync(ct);

        if (oldAttachment is not null)
        {
            db.Attachments.Remove(oldAttachment);
            await db.SaveChangesAsync(ct);
            await SafeDeleteStorageFileAsync(oldAttachment.StorageKey, ct);
        }

        return KnowledgeResult.Ok(true);
    }

    public async Task<NoteSketchPreviewResult> GetPreviewAsync(
        ClaimsPrincipal principal,
        Guid sketchId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null)
        {
            return new NoteSketchPreviewResult(StatusCodes.Status401Unauthorized, "Unauthorized.", null, null);
        }

        var isPat = string.Equals(
            principal.FindFirstValue(AuthConstants.AuthTypeClaim),
            AuthConstants.PatAuthType,
            StringComparison.Ordinal);

        if (isPat)
        {
            var hasScope = principal.FindAll(AuthConstants.ScopeClaim)
                .Any(c => string.Equals(c.Value, "notes:read", StringComparison.Ordinal));
            if (!hasScope)
            {
                return new NoteSketchPreviewResult(StatusCodes.Status403Forbidden, "Missing required scope: notes:read", null, null);
            }
        }

        var sketch = await db.NoteSketches
            .AsNoTracking()
            .Include(s => s.Note)
            .Include(s => s.PreviewAttachment)
            .FirstOrDefaultAsync(s => s.Id == sketchId && s.UserId == userId.Value, ct);

        if (sketch is null
            || sketch.Note is { DeletedAt: not null }
            || sketch.PreviewAttachment is null
            || sketch.PreviewAttachment.DeletedAt is not null)
        {
            return new NoteSketchPreviewResult(StatusCodes.Status404NotFound, "Sketch preview not found.", null, null);
        }

        if (isPat && !await IsSketchAgentReadableAsync(userId.Value, sketch, ct))
        {
            return new NoteSketchPreviewResult(StatusCodes.Status404NotFound, "Sketch preview not found.", null, null);
        }

        var stream = await storage.OpenReadAsync(sketch.PreviewAttachment.StorageKey, ct);
        if (stream is null)
        {
            return new NoteSketchPreviewResult(StatusCodes.Status404NotFound, "Sketch preview not found.", null, null);
        }

        return new NoteSketchPreviewResult(StatusCodes.Status200OK, null, stream, sketch.PreviewAttachment.ContentType);
    }

    public async Task<KnowledgeResult<NoteSketchDto?>> GetLearnScratchpadAsync(
        Guid userId,
        Guid sessionId,
        CancellationToken ct)
    {
        var sessionExists = await db.LearnSessions
            .AsNoTracking()
            .AnyAsync(s => s.Id == sessionId && s.UserId == userId, ct);
        if (!sessionExists)
        {
            return KnowledgeResult.NotFound<NoteSketchDto?>("Learn session not found.");
        }

        var sketch = await db.NoteSketches
            .AsNoTracking()
            .FirstOrDefaultAsync(s => s.LearnSessionId == sessionId && s.UserId == userId, ct);

        if (sketch is null)
        {
            return new KnowledgeResult<NoteSketchDto?>(null, null, StatusCodes.Status204NoContent);
        }

        return KnowledgeResult.Ok<NoteSketchDto?>(ToDto(sketch));
    }

    public async Task<KnowledgeResult<NoteSketchDto>> UpsertLearnScratchpadAsync(
        Guid userId,
        Guid sessionId,
        UpdateNoteSketchRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!ValidateStrokeJson(request.StrokeJson, out var strokeError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(strokeError!);
        }

        if (request.PageCount < 1 || request.PageCount > MaxPageCount)
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(
                $"PageCount must be between 1 and {MaxPageCount}.");
        }

        if (!TryNormalizeTitle(request.Title, "Scratchpad", out var title, out var titleError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(titleError!);
        }

        if (!TryDecodePreviewPng(request.PreviewPngBase64, out var pngBytes, out var pngError))
        {
            return KnowledgeResult.BadRequest<NoteSketchDto>(pngError!);
        }

        var sessionExists = await db.LearnSessions
            .AsNoTracking()
            .AnyAsync(s => s.Id == sessionId && s.UserId == userId, ct);
        if (!sessionExists)
        {
            return KnowledgeResult.NotFound<NoteSketchDto>("Learn session not found.");
        }

        var now = _timeProvider.GetUtcNow();
        var existing = await db.NoteSketches
            .Include(s => s.PreviewAttachment)
            .FirstOrDefaultAsync(s => s.LearnSessionId == sessionId && s.UserId == userId, ct);

        if (existing is null)
        {
            var sketchId = Guid.NewGuid();
            Attachment? previewAttachment = null;
            if (pngBytes is not null)
            {
                previewAttachment = await SavePreviewAttachmentAsync(
                    userId,
                    sketchId,
                    noteId: null,
                    allowAgentRead: false,
                    pngBytes,
                    now,
                    ct);
                db.Attachments.Add(previewAttachment);
            }

            var created = new NoteSketch
            {
                Id = sketchId,
                UserId = userId,
                LearnSessionId = sessionId,
                Title = title,
                StrokeJson = request.StrokeJson,
                PreviewAttachmentId = previewAttachment?.Id,
                PageCount = request.PageCount,
                CreatedAt = now,
                UpdatedAt = now,
            };

            db.NoteSketches.Add(created);
            await db.SaveChangesAsync(ct);

            return KnowledgeResult.Ok(ToDto(created));
        }

        if (request.Title is not null)
        {
            existing.Title = title;
        }

        existing.StrokeJson = request.StrokeJson;
        existing.PageCount = request.PageCount;
        existing.UpdatedAt = now;

        Attachment? oldAttachment = null;
        if (pngBytes is not null)
        {
            oldAttachment = existing.PreviewAttachment;
            var newAttachment = await SavePreviewAttachmentAsync(
                userId,
                existing.Id,
                noteId: null,
                allowAgentRead: false,
                pngBytes,
                now,
                ct);
            db.Attachments.Add(newAttachment);
            existing.PreviewAttachmentId = newAttachment.Id;
            existing.PreviewAttachment = newAttachment;
        }

        await db.SaveChangesAsync(ct);

        if (oldAttachment is not null)
        {
            db.Attachments.Remove(oldAttachment);
            await db.SaveChangesAsync(ct);
            await SafeDeleteStorageFileAsync(oldAttachment.StorageKey, ct);
        }

        return KnowledgeResult.Ok(ToDto(existing));
    }

    public async Task CleanupNoteSketchesAsync(
        Guid userId,
        IReadOnlyCollection<Guid> noteIds,
        CancellationToken ct)
    {
        if (noteIds.Count == 0) return;

        var sketches = await db.NoteSketches
            .Include(s => s.PreviewAttachment)
            .Where(s => s.UserId == userId && s.NoteId != null && noteIds.Contains(s.NoteId.Value))
            .ToListAsync(ct);

        if (sketches.Count == 0) return;

        var notes = await db.Notes
            .Where(n => n.UserId == userId && noteIds.Contains(n.Id) && n.PrimarySketchId != null)
            .ToListAsync(ct);
        foreach (var note in notes)
        {
            note.PrimarySketchId = null;
        }

        var attachments = sketches
            .Where(s => s.PreviewAttachment is not null)
            .Select(s => s.PreviewAttachment!)
            .DistinctBy(a => a.Id)
            .ToList();

        db.NoteSketches.RemoveRange(sketches);
        await db.SaveChangesAsync(ct);

        if (attachments.Count > 0)
        {
            db.Attachments.RemoveRange(attachments);
            await db.SaveChangesAsync(ct);

            foreach (var att in attachments)
            {
                await SafeDeleteStorageFileAsync(att.StorageKey, ct);
            }
        }
    }

    public async Task CleanupLearnScratchpadAsync(
        Guid userId,
        Guid sessionId,
        CancellationToken ct)
    {
        var sketches = await db.NoteSketches
            .Include(s => s.PreviewAttachment)
            .Where(s => s.UserId == userId && s.LearnSessionId == sessionId)
            .ToListAsync(ct);

        if (sketches.Count == 0) return;

        var attachments = sketches
            .Where(s => s.PreviewAttachment is not null)
            .Select(s => s.PreviewAttachment!)
            .DistinctBy(a => a.Id)
            .ToList();

        db.NoteSketches.RemoveRange(sketches);
        await db.SaveChangesAsync(ct);

        if (attachments.Count > 0)
        {
            db.Attachments.RemoveRange(attachments);
            await db.SaveChangesAsync(ct);

            foreach (var att in attachments)
            {
                await SafeDeleteStorageFileAsync(att.StorageKey, ct);
            }
        }
    }

    public async Task<KnowledgeResult<TranscribeHandwritingResponse>> TranscribeHandwritingAsync(
        Guid userId,
        TranscribeHandwritingRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        byte[]? pngBytes = null;
        if (!string.IsNullOrWhiteSpace(request.ImageBase64))
        {
            if (!TryDecodePreviewPng(request.ImageBase64, out pngBytes, out var pngError) || pngBytes is null)
            {
                return KnowledgeResult.BadRequest<TranscribeHandwritingResponse>(pngError ?? "Invalid PNG image.");
            }
        }
        else if (request.SketchId.HasValue)
        {
            var sketch = await db.NoteSketches
                .AsNoTracking()
                .Include(s => s.Note)
                .Include(s => s.PreviewAttachment)
                .FirstOrDefaultAsync(s => s.Id == request.SketchId.Value && s.UserId == userId, ct);

            if (sketch is null || sketch.Note is { DeletedAt: not null })
            {
                return KnowledgeResult.NotFound<TranscribeHandwritingResponse>("Sketch not found.");
            }

            if (sketch.PreviewAttachment is null || sketch.PreviewAttachment.DeletedAt is not null)
            {
                return KnowledgeResult.BadRequest<TranscribeHandwritingResponse>(
                    "Sketch does not have a rendered PNG preview yet.");
            }

            await using var stream = await storage.OpenReadAsync(sketch.PreviewAttachment.StorageKey, ct);
            if (stream is null)
            {
                return KnowledgeResult.NotFound<TranscribeHandwritingResponse>("Sketch preview file not found.");
            }

            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms, ct);
            pngBytes = ms.ToArray();
        }
        else
        {
            return KnowledgeResult.BadRequest<TranscribeHandwritingResponse>(
                "Either sketchId or imageBase64 must be provided.");
        }

        var resolved = await aiConfigService.ResolveModelForChatAsync(
            userId,
            requestedModelId: null,
            turnHasImages: true,
            ct);

        if (!resolved.Success || resolved.Model is null || !resolved.Model.SupportsVision)
        {
            return KnowledgeResult.BadRequest<TranscribeHandwritingResponse>(
                "Configure a Vision-capable model in Account → AI Settings to transcribe handwriting.");
        }

        var model = resolved.Model;
        var completionsUrl = ResolveCompletionsUrl(model.BaseUrl);
        var dataUrl = "data:image/png;base64," + Convert.ToBase64String(pngBytes);
        var pagePrompt = request.PageIndex.HasValue
            ? $"Transcribe page {request.PageIndex.Value + 1} of these handwritten notes into clean Markdown."
            : "Transcribe these handwritten notes into clean Markdown.";

        var payload = new
        {
            model = model.ModelId,
            stream = false,
            messages = new object[]
            {
                new { role = "system", content = TranscriptionSystemPrompt },
                new
                {
                    role = "user",
                    content = new object[]
                    {
                        new { type = "text", text = pagePrompt },
                        new { type = "image_url", image_url = new { url = dataUrl } },
                    },
                },
            },
        };

        var client = httpClientFactory.CreateClient(OpenAiChatService.HttpClientName);
        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, completionsUrl);
        httpRequest.Content = new StringContent(
            JsonSerializer.Serialize(payload, JsonOptions),
            Encoding.UTF8,
            "application/json");
        if (!string.IsNullOrWhiteSpace(model.ApiKey))
        {
            httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", model.ApiKey);
        }

        using var response = await client.SendAsync(httpRequest, ct);
        var responseText = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            return new KnowledgeResult<TranscribeHandwritingResponse>(
                default,
                $"Vision model request failed with HTTP {(int)response.StatusCode}.",
                StatusCodes.Status502BadGateway);
        }

        var markdown = ExtractChoiceContent(responseText);
        if (string.IsNullOrWhiteSpace(markdown))
        {
            return new KnowledgeResult<TranscribeHandwritingResponse>(
                default,
                "Vision model returned an empty transcription.",
                StatusCodes.Status502BadGateway);
        }

        return KnowledgeResult.Ok(new TranscribeHandwritingResponse(markdown.Trim(), model.DisplayName));
    }

    public static NoteSketchDto ToDto(NoteSketch sketch)
    {
        ArgumentNullException.ThrowIfNull(sketch);
        return new NoteSketchDto(
            sketch.Id,
            sketch.NoteId,
            sketch.LearnSessionId,
            sketch.Title,
            sketch.StrokeJson,
            sketch.PreviewAttachmentId.HasValue ? $"/api/notes/sketches/{sketch.Id}/preview" : null,
            sketch.PageCount,
            sketch.CreatedAt,
            sketch.UpdatedAt);
    }

    private async Task<Attachment> SavePreviewAttachmentAsync(
        Guid userId,
        Guid sketchId,
        Guid? noteId,
        bool allowAgentRead,
        byte[] pngBytes,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var attachmentId = Guid.NewGuid();
        var storageKey = $"{userId:N}/{attachmentId:N}";
        var sha256 = Convert.ToHexStringLower(SHA256.HashData(pngBytes));

        await using var ms = new MemoryStream(pngBytes, writable: false);
        await storage.SaveAsync(storageKey, ms, ct);

        return new Attachment
        {
            Id = attachmentId,
            UserId = userId,
            Kind = AttachmentKinds.SketchPreview,
            FileName = $"sketch-{sketchId:N}.png",
            ContentType = "image/png",
            SizeBytes = pngBytes.Length,
            Sha256 = sha256,
            StorageKey = storageKey,
            NoteId = noteId,
            AllowAgentRead = allowAgentRead,
            TextExtractionStatus = AttachmentExtractionStatuses.Unsupported,
            CreatedAt = now,
        };
    }

    private async Task<bool> IsSketchAgentReadableAsync(
        Guid userId,
        NoteSketch sketch,
        CancellationToken ct)
    {
        if (sketch.Note is null || !sketch.Note.AllowAgentRead)
        {
            return false;
        }

        if (!sketch.Note.FolderId.HasValue)
        {
            return true;
        }

        var folders = await db.NoteFolders
            .AsNoTracking()
            .Where(f => f.UserId == userId && f.DeletedAt == null)
            .ToDictionaryAsync(f => f.Id, ct);

        Guid? current = sketch.Note.FolderId;
        var guard = 0;
        while (current.HasValue && guard++ < 64)
        {
            if (!folders.TryGetValue(current.Value, out var folder) || !folder.AllowAgentRead)
            {
                return false;
            }

            current = folder.ParentFolderId;
        }

        return true;
    }

    private async Task SafeDeleteStorageFileAsync(string storageKey, CancellationToken ct)
    {
        try
        {
            await storage.DeleteAsync(storageKey, ct);
        }
        catch (IOException)
        {
            // Best-effort disk cleanup
        }
    }

    private static bool ValidateStrokeJson(string? strokeJson, out string? error)
    {
        if (string.IsNullOrWhiteSpace(strokeJson))
        {
            error = "StrokeJson is required.";
            return false;
        }

        var byteCount = Encoding.UTF8.GetByteCount(strokeJson);
        if (byteCount > MaxStrokeJsonBytes)
        {
            error = $"StrokeJson exceeds the {MaxStrokeJsonBytes / (1024 * 1024)} MB limit.";
            return false;
        }

        try
        {
            using var doc = JsonDocument.Parse(strokeJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
            {
                error = "StrokeJson must be a JSON object.";
                return false;
            }
        }
        catch (JsonException)
        {
            error = "StrokeJson is not valid JSON.";
            return false;
        }

        error = null;
        return true;
    }

    private static bool TryNormalizeTitle(
        string? rawTitle,
        string fallback,
        out string title,
        out string? error)
    {
        var trimmed = string.IsNullOrWhiteSpace(rawTitle) ? fallback : rawTitle.Trim();
        if (trimmed.Length > MaxTitleLength)
        {
            title = string.Empty;
            error = $"Sketch title must be {MaxTitleLength} characters or fewer.";
            return false;
        }

        title = trimmed;
        error = null;
        return true;
    }

    private static bool TryDecodePreviewPng(
        string? rawBase64,
        out byte[]? bytes,
        out string? error)
    {
        if (string.IsNullOrWhiteSpace(rawBase64))
        {
            bytes = null;
            error = null;
            return true;
        }

        var trimmed = rawBase64.Trim();
        const string dataUrlPrefix = "data:image/png;base64,";
        if (trimmed.StartsWith(dataUrlPrefix, StringComparison.OrdinalIgnoreCase))
        {
            trimmed = trimmed[dataUrlPrefix.Length..].Trim();
        }

        byte[] decoded;
        try
        {
            decoded = Convert.FromBase64String(trimmed);
        }
        catch (FormatException)
        {
            bytes = null;
            error = "Preview PNG must be valid base64.";
            return false;
        }

        if (decoded.Length == 0 || decoded.Length > MaxPreviewBytes)
        {
            bytes = null;
            error = $"Preview PNG must be between 1 byte and {MaxPreviewBytes / (1024 * 1024)} MB.";
            return false;
        }

        if (decoded.Length < PngMagic.Length || !decoded.AsSpan(0, PngMagic.Length).SequenceEqual(PngMagic))
        {
            bytes = null;
            error = "Preview image must be a valid PNG file.";
            return false;
        }

        bytes = decoded;
        error = null;
        return true;
    }

    private static string ResolveCompletionsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        if (trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
        {
            return trimmed;
        }

        return trimmed + "/chat/completions";
    }

    private static string? ExtractChoiceContent(string responseText)
    {
        try
        {
            using var doc = JsonDocument.Parse(responseText);
            if (doc.RootElement.TryGetProperty("choices", out var choices)
                && choices.ValueKind == JsonValueKind.Array
                && choices.GetArrayLength() > 0
                && choices[0].TryGetProperty("message", out var message)
                && message.TryGetProperty("content", out var content)
                && content.ValueKind == JsonValueKind.String)
            {
                return content.GetString();
            }
        }
        catch (JsonException)
        {
            return null;
        }

        return null;
    }
}
