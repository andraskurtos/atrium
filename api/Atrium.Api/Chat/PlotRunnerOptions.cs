namespace Atrium.Api.Chat;

public sealed class PlotRunnerOptions
{
    public const string SectionName = "Atrium:PlotRunner";

    public const string ModeDisabled = "disabled";
    public const string ModeSidecar = "sidecar";
    public const string ModeSubprocess = "subprocess";

    public string Mode { get; set; } = ModeDisabled;
    public string Url { get; set; } = "http://plot-runner:8090";
    public string PythonExecutable { get; set; } = "python3";
    public string? ScriptPath { get; set; }
    public int TimeoutSeconds { get; set; } = 10;
    public int MaxOutputBytes { get; set; } = 2_000_000;
}
