using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Attachments;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Endpoints;
using Atrium.Api.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Atrium.Api.Chat;

public sealed record RenderPlotRequest(
    string Code,
    string? Title = null,
    string? Format = "svg",
    double WidthInches = 7.0,
    double HeightInches = 4.5);

public sealed record RenderPlotResult(
    bool Ok,
    Guid? AttachmentId,
    string? Markdown,
    string? Error);

public sealed partial class PlotRunnerService(
    AppDbContext db,
    IAttachmentStorage storage,
    IHttpClientFactory httpClientFactory,
    IOptions<PlotRunnerOptions> optionsAccessor,
    IHostEnvironment environment,
    ILogger<PlotRunnerService> logger)
{
    public const string HttpClientName = "AtriumPlotRunner";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };
    private static readonly byte[] PngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    private string NormalizedMode =>
        (optionsAccessor.Value.Mode ?? string.Empty).Trim().ToLowerInvariant();

    public bool IsEnabled =>
        NormalizedMode is PlotRunnerOptions.ModeSidecar or PlotRunnerOptions.ModeSubprocess;

    public async Task<RenderPlotResult> RenderAndSavePlotAsync(
        Guid userId,
        RenderPlotRequest request,
        Guid? courseId,
        Guid? learningCurriculumId,
        Guid? learningTopicId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!IsEnabled)
        {
            return new RenderPlotResult(false, null, null, "Plot rendering is disabled.");
        }

        if (string.IsNullOrWhiteSpace(request.Code))
        {
            return new RenderPlotResult(false, null, null, "Python plot code is required.");
        }

        var format = (request.Format ?? "svg").Trim().ToLowerInvariant();
        if (format is not ("svg" or "png"))
        {
            return new RenderPlotResult(false, null, null, "Plot format must be 'svg' or 'png'.");
        }

        var widthInches = double.IsFinite(request.WidthInches) && request.WidthInches > 0
            ? Math.Clamp(request.WidthInches, 2.0, 16.0)
            : 7.0;
        var heightInches = double.IsFinite(request.HeightInches) && request.HeightInches > 0
            ? Math.Clamp(request.HeightInches, 2.0, 16.0)
            : 4.5;

        var ownershipCheck = await ValidateAndResolveOwnersAsync(
            userId,
            courseId,
            learningCurriculumId,
            learningTopicId,
            ct);
        if (ownershipCheck.Error is not null)
        {
            return new RenderPlotResult(false, null, null, ownershipCheck.Error);
        }

        var options = optionsAccessor.Value;
        var runnerResponse = NormalizedMode == PlotRunnerOptions.ModeSidecar
            ? await ExecuteViaSidecarAsync(request.Code, format, widthInches, heightInches, options, ct)
            : await ExecuteViaSubprocessAsync(request.Code, format, widthInches, heightInches, options, ct);

        if (!runnerResponse.Ok)
        {
            return new RenderPlotResult(false, null, null, runnerResponse.Error ?? "Plot execution failed.");
        }

        var expectedContentType = format == "svg" ? "image/svg+xml" : "image/png";
        if (!string.Equals(runnerResponse.ContentType, expectedContentType, StringComparison.OrdinalIgnoreCase))
        {
            return new RenderPlotResult(false, null, null, "Plot runner returned an unexpected content type.");
        }

        if (string.IsNullOrWhiteSpace(runnerResponse.DataBase64))
        {
            return new RenderPlotResult(false, null, null, "Plot runner returned empty output.");
        }

        byte[] outputBytes;
        try
        {
            outputBytes = Convert.FromBase64String(runnerResponse.DataBase64);
        }
        catch (FormatException)
        {
            return new RenderPlotResult(false, null, null, "Plot runner returned invalid base64 output.");
        }

        var maxBytes = Math.Clamp(options.MaxOutputBytes, 65_536, 10_000_000);
        if (outputBytes.Length == 0 || outputBytes.Length > maxBytes)
        {
            return new RenderPlotResult(
                false,
                null,
                null,
                outputBytes.Length == 0
                    ? "Generated plot was empty."
                    : $"Generated plot exceeds maximum allowed size of {maxBytes} bytes.");
        }

        if (format == "png")
        {
            if (outputBytes.Length < PngSignature.Length || !outputBytes.AsSpan(0, PngSignature.Length).SequenceEqual(PngSignature))
            {
                return new RenderPlotResult(false, null, null, "Generated PNG output failed format validation.");
            }
        }
        else
        {
            var svgText = Encoding.UTF8.GetString(outputBytes);
            if (!svgText.Contains("<svg", StringComparison.OrdinalIgnoreCase)
                || svgText.Contains("<script", StringComparison.OrdinalIgnoreCase)
                || svgText.Contains("<foreignObject", StringComparison.OrdinalIgnoreCase)
                || svgText.Contains("javascript:", StringComparison.OrdinalIgnoreCase))
            {
                return new RenderPlotResult(false, null, null, "Generated SVG output failed security validation.");
            }
        }

        var attachmentId = Guid.NewGuid();
        var storageKey = $"{userId:N}/{attachmentId:N}";
        var sha256 = Convert.ToHexStringLower(SHA256.HashData(outputBytes));
        var fileName = BuildSafePlotFileName(request.Title, format);

        await using (var ms = new MemoryStream(outputBytes, writable: false))
        {
            await storage.SaveAsync(storageKey, ms, ct);
        }

        var entity = new Attachment
        {
            Id = attachmentId,
            UserId = userId,
            Kind = AttachmentKinds.GeneratedPlot,
            FileName = fileName,
            ContentType = expectedContentType,
            SizeBytes = outputBytes.Length,
            Sha256 = sha256,
            StorageKey = storageKey,
            UniversityCourseId = ownershipCheck.CourseId,
            LearningCurriculumId = ownershipCheck.LearningCurriculumId,
            LearningTopicId = ownershipCheck.LearningTopicId,
            AllowAgentRead = true,
            TextExtractionStatus = AttachmentExtractionStatuses.Unsupported,
            CreatedAt = DateTimeOffset.UtcNow,
        };

        db.Attachments.Add(entity);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch
        {
            try
            {
                await storage.DeleteAsync(storageKey, CancellationToken.None);
            }
            catch (IOException)
            {
                // Best-effort cleanup if database persistence fails
            }

            throw;
        }

        var altText = SanitizeAltText(request.Title);
        var markdown = string.Create(CultureInfo.InvariantCulture, $"![{altText}](/api/attachments/{attachmentId})");
        return new RenderPlotResult(true, attachmentId, markdown, null);
    }

    private sealed record OwnerResolution(
        Guid? CourseId,
        Guid? LearningCurriculumId,
        Guid? LearningTopicId,
        string? Error);

    private async Task<OwnerResolution> ValidateAndResolveOwnersAsync(
        Guid userId,
        Guid? courseId,
        Guid? learningCurriculumId,
        Guid? learningTopicId,
        CancellationToken ct)
    {
        if (courseId.HasValue)
        {
            var ownsCourse = await db.UniversityCourses
                .AsNoTracking()
                .AnyAsync(c => c.Id == courseId.Value && c.UserId == userId, ct);
            if (!ownsCourse)
            {
                return new OwnerResolution(null, null, null, "Target university course was not found.");
            }
        }

        Guid? resolvedCurriculumId = learningCurriculumId;
        Guid? resolvedTopicId = learningTopicId;

        if (learningTopicId.HasValue)
        {
            var topic = await db.LearningTopics
                .AsNoTracking()
                .FirstOrDefaultAsync(t => t.Id == learningTopicId.Value && t.UserId == userId, ct);
            if (topic is null)
            {
                return new OwnerResolution(null, null, null, "Target learning topic was not found.");
            }

            if (learningCurriculumId.HasValue && learningCurriculumId.Value != topic.CurriculumId)
            {
                return new OwnerResolution(null, null, null, "Learning topic does not belong to the specified curriculum.");
            }

            resolvedCurriculumId = topic.CurriculumId;
        }
        else if (learningCurriculumId.HasValue)
        {
            var ownsCurriculum = await db.LearningCurriculums
                .AsNoTracking()
                .AnyAsync(c => c.Id == learningCurriculumId.Value && c.UserId == userId, ct);
            if (!ownsCurriculum)
            {
                return new OwnerResolution(null, null, null, "Target learning curriculum was not found.");
            }
        }

        return new OwnerResolution(courseId, resolvedCurriculumId, resolvedTopicId, null);
    }

    private sealed record RunnerJsonResponse(
        bool Ok,
        string? ContentType,
        string? DataBase64,
        string? Error);

    private async Task<RunnerJsonResponse> ExecuteViaSidecarAsync(
        string code,
        string format,
        double widthInches,
        double heightInches,
        PlotRunnerOptions options,
        CancellationToken ct)
    {
        if (!Uri.TryCreate(options.Url?.Trim(), UriKind.Absolute, out var baseUri)
            || baseUri.Scheme is not ("http" or "https"))
        {
            return new RunnerJsonResponse(false, null, null, "PlotRunner URL configuration is invalid.");
        }

        var endpoint = baseUri.AbsoluteUri.TrimEnd('/') + "/render";
        var client = httpClientFactory.CreateClient(HttpClientName);

        var timeoutSeconds = Math.Clamp(options.TimeoutSeconds, 1, 60);
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeoutCts.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds + 5));

        var payloadJson = JsonSerializer.Serialize(new
        {
            code,
            format,
            widthInches,
            heightInches,
        }, JsonOptions);

        using var req = new HttpRequestMessage(HttpMethod.Post, endpoint)
        {
            Content = new StringContent(payloadJson, Encoding.UTF8, "application/json"),
        };

        HttpResponseMessage res;
        try
        {
            res = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token);
        }
        catch (HttpRequestException ex)
        {
            LogSidecarRequestFailed(logger, ex);
            return new RunnerJsonResponse(false, null, null, $"Could not reach plot runner sidecar: {ex.Message}");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new RunnerJsonResponse(false, null, null, "Plot runner sidecar timeout.");
        }

        using (res)
        {
            var maxResponseBytes = Math.Clamp(options.MaxOutputBytes, 65_536, 10_000_000) * 2 + 65_536;
            var responseBody = await ReadBodyCappedAsync(res.Content, maxResponseBytes, timeoutCts.Token);
            if (responseBody is null)
            {
                return new RunnerJsonResponse(false, null, null, "Plot runner response exceeded maximum allowed payload size.");
            }

            if (res.IsSuccessStatusCode || res.StatusCode == HttpStatusCode.BadRequest)
            {
                return ParseRunnerJson(responseBody);
            }

            return new RunnerJsonResponse(
                false,
                null,
                null,
                $"Plot runner sidecar returned HTTP {(int)res.StatusCode}.");
        }
    }

    private async Task<RunnerJsonResponse> ExecuteViaSubprocessAsync(
        string code,
        string format,
        double widthInches,
        double heightInches,
        PlotRunnerOptions options,
        CancellationToken ct)
    {
        var scriptPath = ResolveScriptPath(options.ScriptPath);
        if (scriptPath is null)
        {
            return new RunnerJsonResponse(false, null, null, "plot_runner.py was not found for subprocess mode.");
        }

        var timeoutSeconds = Math.Clamp(options.TimeoutSeconds, 1, 60);
        var maxBytes = Math.Clamp(options.MaxOutputBytes, 65_536, 10_000_000);
        var pythonExe = string.IsNullOrWhiteSpace(options.PythonExecutable) ? "python3" : options.PythonExecutable.Trim();
        var psi = new ProcessStartInfo(pythonExe)
        {
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(scriptPath) ?? Path.GetTempPath(),
        };
        psi.ArgumentList.Add("-I");
        psi.ArgumentList.Add(scriptPath);
        psi.ArgumentList.Add("--cli");
        psi.ArgumentList.Add("--timeout");
        psi.ArgumentList.Add(timeoutSeconds.ToString(CultureInfo.InvariantCulture));
        psi.ArgumentList.Add("--max-bytes");
        psi.ArgumentList.Add(maxBytes.ToString(CultureInfo.InvariantCulture));

        // Scrub parent secrets (DB, JWT, AI API keys) before launching Python.
        psi.Environment.Clear();
        var tempRoot = Path.GetTempPath();
        var mplDir = Path.Combine(tempRoot, "atrium-mpl");
        psi.Environment["MPLBACKEND"] = "Agg";
        psi.Environment["MPLCONFIGDIR"] = mplDir;
        psi.Environment["HOME"] = tempRoot;
        psi.Environment["XDG_CACHE_HOME"] = Path.Combine(tempRoot, "atrium-cache");
        psi.Environment["OPENBLAS_NUM_THREADS"] = "1";
        psi.Environment["OMP_NUM_THREADS"] = "1";
        psi.Environment["MKL_NUM_THREADS"] = "1";
        psi.Environment["LC_ALL"] = "C.UTF-8";
        psi.Environment["LANG"] = "C.UTF-8";
        var pathEnv = Environment.GetEnvironmentVariable("PATH");
        psi.Environment["PATH"] = string.IsNullOrWhiteSpace(pathEnv) ? "/usr/local/bin:/usr/bin:/bin" : pathEnv;

        using var process = new Process { StartInfo = psi };
        try
        {
            if (!process.Start())
            {
                return new RunnerJsonResponse(false, null, null, "Failed to start local Python plot runner process.");
            }
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return new RunnerJsonResponse(false, null, null, $"Could not start Python executable '{pythonExe}': {ex.Message}");
        }

        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeoutCts.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds + 3));

        var requestJson = JsonSerializer.Serialize(new
        {
            code,
            format,
            widthInches,
            heightInches,
        }, JsonOptions);

        try
        {
            await process.StandardInput.WriteAsync(requestJson.AsMemory(), timeoutCts.Token);
            await process.StandardInput.FlushAsync(timeoutCts.Token);
            process.StandardInput.Close();

            var stdoutTask = process.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            var stderrTask = process.StandardError.ReadToEndAsync(timeoutCts.Token);
            await process.WaitForExitAsync(timeoutCts.Token);

            var stdout = await stdoutTask;
            var stderr = await stderrTask;

            if (!string.IsNullOrWhiteSpace(stdout))
            {
                return ParseRunnerJson(stdout);
            }

            var errMsg = string.IsNullOrWhiteSpace(stderr)
                ? $"Plot runner process exited with code {process.ExitCode}."
                : stderr.Trim();
            return new RunnerJsonResponse(false, null, null, errMsg);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            TryKillProcessTree(process);
            return new RunnerJsonResponse(false, null, null, $"Plot runner subprocess timeout after {timeoutSeconds}s.");
        }
    }

    private string? ResolveScriptPath(string? configuredPath)
    {
        if (!string.IsNullOrWhiteSpace(configuredPath))
        {
            var resolved = Path.GetFullPath(configuredPath.Trim(), environment.ContentRootPath);
            return File.Exists(resolved) ? resolved : null;
        }

        var candidates = new[]
        {
            Path.Combine(environment.ContentRootPath, "plot-runner", "plot_runner.py"),
            Path.GetFullPath(Path.Combine(environment.ContentRootPath, "..", "..", "plot-runner", "plot_runner.py")),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "plot-runner", "plot_runner.py")),
        };

        foreach (var candidate in candidates)
        {
            if (File.Exists(candidate))
            {
                return candidate;
            }
        }

        return null;
    }

    private static RunnerJsonResponse ParseRunnerJson(string json)
    {
        try
        {
            var parsed = JsonSerializer.Deserialize<RunnerJsonResponse>(json, JsonOptions);
            return parsed ?? new RunnerJsonResponse(false, null, null, "Empty JSON response from plot runner.");
        }
        catch (JsonException)
        {
            return new RunnerJsonResponse(false, null, null, "Malformed JSON response from plot runner.");
        }
    }

    private static async Task<string?> ReadBodyCappedAsync(HttpContent content, int maxBytes, CancellationToken ct)
    {
        await using var stream = await content.ReadAsStreamAsync(ct);
        await using var ms = new MemoryStream();
        var buffer = new byte[16_384];
        var total = 0;
        int read;
        while ((read = await stream.ReadAsync(buffer, ct)) > 0)
        {
            total += read;
            if (total > maxBytes)
            {
                return null;
            }

            ms.Write(buffer, 0, read);
        }

        return Encoding.UTF8.GetString(ms.ToArray());
    }

    private static void TryKillProcessTree(Process process)
    {
        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
            }
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
        {
            // Process already exited
        }
    }

    private static string BuildSafePlotFileName(string? title, string format)
    {
        var ext = "." + format;
        var baseName = AttachmentEndpoints.SanitizeFileName(string.IsNullOrWhiteSpace(title) ? "plot" : title);
        if (baseName.EndsWith(ext, StringComparison.OrdinalIgnoreCase))
        {
            return baseName;
        }

        var maxStemLen = Math.Max(1, 255 - ext.Length);
        if (baseName.Length > maxStemLen)
        {
            baseName = baseName[..maxStemLen];
        }

        return baseName + ext;
    }

    private static string SanitizeAltText(string? title)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return "Generated plot";
        }

        var sb = new StringBuilder(title.Length);
        foreach (var ch in title.Trim())
        {
            if (ch is '\r' or '\n' or '\t')
            {
                sb.Append(' ');
            }
            else if (ch is '[' or ']')
            {
                sb.Append(ch == '[' ? '(' : ')');
            }
            else if (!char.IsControl(ch))
            {
                sb.Append(ch);
            }
        }

        var cleaned = sb.ToString().Trim();
        if (cleaned.Length == 0)
        {
            return "Generated plot";
        }

        return cleaned.Length > 120 ? cleaned[..120].TrimEnd() : cleaned;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Plot runner sidecar HTTP request failed.")]
    private static partial void LogSidecarRequestFailed(ILogger logger, Exception exception);
}
