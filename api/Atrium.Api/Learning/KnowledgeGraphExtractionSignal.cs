namespace Atrium.Api.Learning;

/// <summary>
/// Wakes the background extraction worker the instant a job is enqueued,
/// so it never has to poll on a fixed interval.
/// </summary>
public sealed class KnowledgeGraphExtractionSignal : IDisposable
{
    private readonly SemaphoreSlim _signal = new(0, 1);

    public void Signal()
    {
        if (_signal.CurrentCount == 0)
        {
            _signal.Release();
        }
    }

    public Task<bool> WaitAsync(TimeSpan timeout, CancellationToken ct) =>
        _signal.WaitAsync(timeout, ct);

    public void Dispose() => _signal.Dispose();
}
