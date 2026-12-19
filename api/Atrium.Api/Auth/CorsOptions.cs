namespace Atrium.Api.Auth;

public sealed class CorsOptions
{
    public const string SectionName = "Atrium:Cors";

    /// <summary>Desktop/mobile webview origins allowed to call the API with bearer tokens.</summary>
    public string[] AllowedOrigins { get; set; } = [];

    public string[] GetNormalizedOrigins() =>
        AllowedOrigins
            .Where(origin => !string.IsNullOrWhiteSpace(origin))
            .SelectMany(origin => origin.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            .Select(origin => origin.TrimEnd('/'))
            .Where(origin => origin.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
}
