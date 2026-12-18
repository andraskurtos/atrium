using Atrium.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Email;

/// <summary>
/// Scheduled change-extraction runner. Respects each user's extraction
/// enabled/frequency/time settings and only starts when
/// <c>Atrium:Email:EnableExtractionWorker</c> is true.
/// </summary>
public sealed partial class EmailChangeExtractionWorker(
    IServiceScopeFactory scopeFactory,
    IConfiguration configuration,
    ILogger<EmailChangeExtractionWorker> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(60);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!configuration.GetValue("Atrium:Email:EnableExtractionWorker", true))
        {
            return;
        }

        try
        {
            using var timer = new PeriodicTimer(PollInterval);
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                await RunTickAsync(stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown.
        }
        catch (Exception ex)
        {
            LogWorkerFailed(logger, ex);
        }
    }

    public async Task RunTickAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var extractionService = scope.ServiceProvider.GetRequiredService<EmailChangeExtractionService>();
        var timeProvider = scope.ServiceProvider.GetRequiredService<TimeProvider>();
        var now = timeProvider.GetUtcNow();

        var dueCandidates = await db.EmailSettings
            .AsNoTracking()
            .Where(s => s.ExtractionEnabled)
            .ToListAsync(ct);

        foreach (var settings in dueCandidates)
        {
            try
            {
                var timezoneId = await db.Users
                    .AsNoTracking()
                    .Where(u => u.Id == settings.UserId)
                    .Select(u => u.Timezone)
                    .FirstOrDefaultAsync(ct);
                var timeZone = EmailScheduleCalculator.ResolveTimeZone(timezoneId);
                if (!EmailScheduleCalculator.IsExtractionDue(settings, now, timeZone))
                {
                    continue;
                }

                await extractionService.RunAsync(settings.UserId, null, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                LogUserExtractionFailed(logger, settings.UserId, ex);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email change-extraction worker stopped with an error.")]
    private static partial void LogWorkerFailed(ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Scheduled email change extraction failed for user {UserId}.")]
    private static partial void LogUserExtractionFailed(ILogger logger, Guid userId, Exception exception);
}
