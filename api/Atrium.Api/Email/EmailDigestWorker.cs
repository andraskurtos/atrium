using Atrium.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Email;

/// <summary>
/// Scheduled digest runner. Respects each user's enabled/frequency/time
/// settings and only runs when <c>Atrium:Email:EnableDigestWorker</c> is true.
/// </summary>
public sealed partial class EmailDigestWorker(
    IServiceScopeFactory scopeFactory,
    IConfiguration configuration,
    ILogger<EmailDigestWorker> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(60);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!configuration.GetValue("Atrium:Email:EnableDigestWorker", true))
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
        var digestService = scope.ServiceProvider.GetRequiredService<EmailDigestService>();
        var timeProvider = scope.ServiceProvider.GetRequiredService<TimeProvider>();
        var now = timeProvider.GetUtcNow();

        var dueCandidates = await db.EmailSettings
            .AsNoTracking()
            .Where(s => s.DigestEnabled)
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
                if (!EmailScheduleCalculator.IsDue(settings, now, timeZone))
                {
                    continue;
                }

                var localDate = EmailScheduleCalculator.ResolveLocalDate(now, timeZone);
                await digestService.GenerateForDateAsync(
                    settings.UserId,
                    localDate,
                    EmailConstants.TriggerScheduled,
                    ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                LogUserDigestFailed(logger, settings.UserId, ex);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email digest worker stopped with an error.")]
    private static partial void LogWorkerFailed(ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Scheduled email digest failed for user {UserId}.")]
    private static partial void LogUserDigestFailed(ILogger logger, Guid userId, Exception exception);
}
