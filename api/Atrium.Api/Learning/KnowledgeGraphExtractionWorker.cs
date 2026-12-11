namespace Atrium.Api.Learning;

public sealed partial class KnowledgeGraphExtractionWorker(
    IServiceScopeFactory scopeFactory,
    IConfiguration configuration,
    KnowledgeGraphExtractionSignal signal,
    ILogger<KnowledgeGraphExtractionWorker> logger) : BackgroundService
{
    private const int MaxBatch = 2;
    private static readonly TimeSpan WaitTimeout = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!configuration.GetValue("Atrium:Learning:EnableGraphExtractionWorker", true))
        {
            return;
        }

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                var signalled = await signal.WaitAsync(WaitTimeout, stoppingToken);

                using var scope = scopeFactory.CreateScope();
                var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
                var processed = await extractor.ProcessNextPendingJobsAsync(MaxBatch, stoppingToken);

                if (!signalled && processed == 0)
                {
                    continue;
                }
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

    [LoggerMessage(Level = LogLevel.Warning, Message = "Knowledge graph extraction worker stopped with an error.")]
    private static partial void LogWorkerFailed(ILogger logger, Exception exception);
}
