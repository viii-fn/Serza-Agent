namespace SerzaAgent.Services;

/// <summary>
/// Serves the Next.js static export embedded in the Serza assembly (built from frontend/out).
/// Strictly restricted to the loopback admin port so public tunnels forwarding the MCP port
/// can never serve the dashboard UI or SPA routes.
/// </summary>
public static class EmbeddedDashboard
{
    private const string ResourcePrefix = "SerzaWeb/";
    private static readonly Dictionary<string, string> ResourceMap = BuildResourceMap();

    public static bool IsAvailable => ResourceMap.ContainsKey("index.html");

    public static void MapEmbeddedDashboard(this WebApplication app, int adminPort)
    {
        app.Use(async (context, next) =>
        {
            if (context.Connection.LocalPort != adminPort ||
                (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method)))
            {
                await next(context);
                return;
            }

            var path = context.Request.Path.Value ?? "/";
            if (path.StartsWith("/api", StringComparison.OrdinalIgnoreCase) ||
                path.StartsWith("/mcp", StringComparison.OrdinalIgnoreCase))
            {
                await next(context);
                return;
            }

            if (!TryResolve(path, out var resolvedKey, out var resourceName))
            {
                await next(context);
                return;
            }

            await using var stream = typeof(EmbeddedDashboard).Assembly.GetManifestResourceStream(resourceName);
            if (stream is null)
            {
                await next(context);
                return;
            }

            var ext = Path.GetExtension(resolvedKey);
            context.Response.StatusCode = StatusCodes.Status200OK;
            context.Response.ContentType = GetContentType(ext);
            context.Response.Headers.CacheControl = resolvedKey.StartsWith("_next/static/", StringComparison.OrdinalIgnoreCase)
                ? "public, max-age=31536000, immutable"
                : ext.Equals(".html", StringComparison.OrdinalIgnoreCase)
                    ? "no-cache"
                    : "public, max-age=3600";

            if (stream.CanSeek)
            {
                context.Response.ContentLength = stream.Length;
            }

            if (!HttpMethods.IsHead(context.Request.Method))
            {
                await stream.CopyToAsync(context.Response.Body, context.RequestAborted);
            }
        });
    }

    private static bool TryResolve(string rawPath, out string key, out string resourceName)
    {
        key = rawPath.TrimStart('/');
        if (key.Length == 0) key = "index.html";

        if (key.Split('/').Contains("..", StringComparer.Ordinal))
        {
            resourceName = "";
            return false;
        }

        if (ResourceMap.TryGetValue(key, out resourceName!))
        {
            return true;
        }

        // SPA fallback for client-side routes without file extensions; never mask missing bundles.
        var lastSegment = key[(key.LastIndexOf('/') + 1)..];
        if (!lastSegment.Contains('.') &&
            !key.StartsWith("_next/", StringComparison.OrdinalIgnoreCase) &&
            ResourceMap.TryGetValue("index.html", out resourceName!))
        {
            key = "index.html";
            return true;
        }

        resourceName = "";
        return false;
    }

    private static Dictionary<string, string> BuildResourceMap()
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in typeof(EmbeddedDashboard).Assembly.GetManifestResourceNames())
        {
            var normalized = name.Replace('\\', '/');
            if (normalized.StartsWith(ResourcePrefix, StringComparison.OrdinalIgnoreCase))
            {
                map[normalized[ResourcePrefix.Length..]] = name;
            }
        }
        return map;
    }

    private static string GetContentType(string? extension) => extension?.ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" or ".map" => "application/json; charset=utf-8",
        ".txt" => "text/plain; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".ico" => "image/x-icon",
        ".woff" => "font/woff",
        ".woff2" => "font/woff2",
        ".ttf" => "font/ttf",
        _ => "application/octet-stream"
    };
}
