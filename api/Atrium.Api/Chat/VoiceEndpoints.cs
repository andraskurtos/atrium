using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Chat;

namespace Atrium.Api.Endpoints;

public static class VoiceEndpoints
{
    public static void MapVoiceEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/voice")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/config", async (
            ClaimsPrincipal principal,
            VoiceService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var config = await service.GetConfigAsync(userId.Value, ct);
            return Results.Ok(config);
        });

        group.MapPut("/config", async (
            UpdateVoiceConfigRequest request,
            ClaimsPrincipal principal,
            VoiceService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.UpdateConfigAsync(userId.Value, request, ct);
            return result.Success
                ? Results.Ok(result.Data)
                : Results.Json(new { error = result.Error }, statusCode: result.StatusCode);
        });

        group.MapGet("/elevenlabs/voices", async (
            ClaimsPrincipal principal,
            VoiceService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.ListElevenLabsVoicesAsync(userId.Value, ct);
            return result.Success
                ? Results.Ok(result.Data)
                : Results.Json(new { error = result.Error }, statusCode: result.StatusCode);
        });

        group.MapPost("/speak", async (
            SpeakRequest request,
            ClaimsPrincipal principal,
            VoiceService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.SpeakAsync(userId.Value, request, ct);
            if (!result.Success || result.Data is null)
            {
                return Results.Json(new { error = result.Error }, statusCode: result.StatusCode);
            }

            return Results.Bytes(result.Data.Bytes, contentType: result.Data.ContentType);
        });

        group.MapPost("/transcribe", async (
            HttpRequest request,
            ClaimsPrincipal principal,
            VoiceService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            if (!request.HasFormContentType)
            {
                return Results.BadRequest(new { error = "Expected multipart/form-data upload." });
            }

            if (request.ContentLength > VoiceConstants.MaxTranscribeBytes + 1_048_576)
            {
                return Results.Json(
                    new { error = $"Audio file exceeds maximum size of {VoiceConstants.MaxTranscribeBytes / (1024 * 1024)} MB." },
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }

            IFormCollection form;
            try
            {
                form = await request.ReadFormAsync(ct);
            }
            catch (InvalidDataException)
            {
                return Results.BadRequest(new { error = "Invalid or incomplete multipart/form-data upload." });
            }
            catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
            {
                return Results.Json(
                    new { error = $"Audio file exceeds maximum size of {VoiceConstants.MaxTranscribeBytes / (1024 * 1024)} MB." },
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }
            catch (BadHttpRequestException)
            {
                return Results.BadRequest(new { error = "Malformed audio upload request." });
            }

            var file = form.Files.GetFile("audio") ?? (form.Files.Count > 0 ? form.Files[0] : null);
            if (file is null || file.Length == 0)
            {
                return Results.BadRequest(new { error = "A non-empty audio file is required." });
            }

            if (file.Length > VoiceConstants.MaxTranscribeBytes)
            {
                return Results.Json(
                    new { error = $"Audio file exceeds maximum size of {VoiceConstants.MaxTranscribeBytes / (1024 * 1024)} MB." },
                    statusCode: StatusCodes.Status413PayloadTooLarge);
            }

            var contentType = file.ContentType?.Trim() ?? string.Empty;
            if (!IsAllowedAudioContentType(contentType))
            {
                return Results.BadRequest(new { error = "Uploaded file must be an audio recording (audio/* or video/webm)." });
            }

            await using var buffer = new MemoryStream();
            await using (var source = file.OpenReadStream())
            {
                var chunk = new byte[81_920];
                long total = 0;
                int read;
                while ((read = await source.ReadAsync(chunk, ct)) > 0)
                {
                    total += read;
                    if (total > VoiceConstants.MaxTranscribeBytes)
                    {
                        return Results.Json(
                            new { error = $"Audio file exceeds maximum size of {VoiceConstants.MaxTranscribeBytes / (1024 * 1024)} MB." },
                            statusCode: StatusCodes.Status413PayloadTooLarge);
                    }

                    await buffer.WriteAsync(chunk.AsMemory(0, read), ct);
                }
            }

            var language = form["language"].ToString().Trim();
            var sanitizedName = AttachmentEndpoints.SanitizeFileName(file.FileName);
            var result = await service.TranscribeAsync(
                userId.Value,
                buffer.ToArray(),
                sanitizedName,
                contentType,
                string.IsNullOrEmpty(language) ? null : language,
                ct);

            return result.Success
                ? Results.Ok(result.Data)
                : Results.Json(new { error = result.Error }, statusCode: result.StatusCode);
        })
        .DisableAntiforgery();
    }

    private static bool IsAllowedAudioContentType(string contentType) =>
        contentType.StartsWith("audio/", StringComparison.OrdinalIgnoreCase)
        || contentType.StartsWith("video/webm", StringComparison.OrdinalIgnoreCase);
}
