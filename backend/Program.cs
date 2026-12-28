using System.ComponentModel;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.HttpOverrides;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using SerzaAgent.Api;
using SerzaAgent.Services;
using SerzaAgent.Tools;

// Serza Agent — remote MCP server for Claude custom connectors.
// Claude connects from Anthropic's cloud (even from Claude Desktop), so testing locally requires:
//   1. Streamable HTTP at /mcp (stateless works cleanly through tunnels, mapped below).
//   2. API key auth on /mcp + an open /health check for reachability.
//   3. A public HTTPS URL on port 443 pointing at http://localhost:5096 (via an SSH tunnel to
//      localhost.run or a named Cloudflare tunnel / ngrok), entered in Claude as
//      https://<tunnel-host>/mcp with Sign-in method "API key".
//      Note: avoid Cloudflare Quick Tunnels (trycloudflare.com) — they do not support SSE.
// Exact commands and Claude dialog values are printed to the console on startup.

var builder = WebApplication.CreateBuilder(args);

// Preserve the original scheme/host supplied by a local tunnel or reverse proxy (e.g. cloudflared).
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor
        | ForwardedHeaders.XForwardedProto
        | ForwardedHeaders.XForwardedHost;
});

// Allow browser-based MCP clients such as MCP Inspector (Claude itself connects server-to-server).
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy => policy
        .AllowAnyOrigin()
        .AllowAnyMethod()
        .AllowAnyHeader()
        .WithExposedHeaders("Mcp-Session-Id"));
});

builder.Services.AddSingleton<TailscaleService>();
builder.Services.AddSingleton<DeviceStore>();
builder.Services.AddSingleton<ServerControlService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ServerControlService>());
builder.Services.AddSingleton<TailscaleTools>();

builder.Services.AddMcpServer(options =>
{
    options.ServerInfo = new Implementation
    {
        Name = "serza-agent",
        Title = "Serza Agent",
        Version = "0.2.0"
    };
    options.ServerInstructions =
        "Serza Agent runs on the user's PC and bridges Claude to the user's Tailscale tailnet. " +
        "Use ping to verify the connector works, and list_tailnet_devices to see tailnet devices, their online status, " +
        "their access level (Blocked, Restricted, Full) and whether they require a device key. " +
        "Use ping_tailnet_device to ping a device and run_command_on_device to run a shell command over SSH on devices with Full access. " +
        "Devices with requireKey=true need their unique deviceKey, which only the user can see in the Serza Next.js dashboard — ask the user for it, never guess keys.";
})
    .WithHttpTransport(o => o.Stateless = true)
    .WithTools<TestTools>()
    .WithTools<TailscaleTools>();

// API key auth (matches Claude custom connector's "API key" sign-in method).
// Set MCP_API_KEY (or Mcp:ApiKey in user-secrets/appsettings) for a fixed key; otherwise generate
// a session key so the public tunnel is never left unauthenticated.
var configuredApiKey = builder.Configuration["MCP_API_KEY"] ?? builder.Configuration["Mcp:ApiKey"];
var apiKey = string.IsNullOrWhiteSpace(configuredApiKey)
    ? Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant()
    : configuredApiKey.Trim();

var adminPort = builder.Configuration.GetValue("Serza:AdminPort", 5097);
AdminEndpoints.ApiKeyHolder.Current = apiKey;

// Explicitly preserve the configured MCP URLs alongside the loopback-only admin URL:
// once any address is added to app.Urls, Kestrel stops falling back to ASPNETCORE_URLS.
var configuredUrls = (builder.Configuration["ASPNETCORE_URLS"] ?? builder.Configuration["urls"] ?? "http://localhost:5096")
    .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

var app = builder.Build();

// Serve the admin API (device keys + policies for the Next.js dashboard) on a separate
// loopback-only port so a public tunnel to 5096 (/mcp) can never expose it.
app.Urls.Clear();
foreach (var url in configuredUrls)
{
    app.Urls.Add(url);
}
app.Urls.Add($"http://127.0.0.1:{adminPort}");

app.UseForwardedHeaders();
app.UseCors();

// Note: do not add UseHttpsRedirection(). Tunnels terminate TLS and forward plain HTTP,
// and Claude drops the Authorization header on redirects.

// Unauthenticated endpoint to verify the local server and tunnel are reachable.
app.MapGet("/health", () => Results.Ok(new
{
    status = "ok",
    server = "serza-agent",
    mcpEndpoint = "/mcp"
}));

// Protect /mcp with the API key while leaving /health open for reachability checks.
app.Use(async (context, next) =>
{
    if (!context.Request.Path.StartsWithSegments("/mcp") || HttpMethods.IsOptions(context.Request.Method))
    {
        await next(context);
        return;
    }

    var control = context.RequestServices.GetRequiredService<ServerControlService>();
    if (!control.IsMcpEnabled)
    {
        context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
        await context.Response.WriteAsJsonAsync(new
        {
            error = "mcp_paused",
            message = "The MCP server is currently paused from the Serza dashboard. Turn it back on in the local dashboard to let Claude connect."
        });
        return;
    }

    if (!IsAuthorized(context.Request, apiKey))
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        // Omit WWW-Authenticate so Claude doesn't mistake this for OAuth and start discovery.
        await context.Response.WriteAsJsonAsync(new
        {
            error = "unauthorized",
            message = "Provide a valid API key via 'Authorization: Bearer <key>' or 'X-API-Key: <key>'."
        });
        return;
    }

    await next(context);
});

app.MapAdminEndpoints();
app.MapEmbeddedDashboard(adminPort);
app.MapMcp("/mcp");

// Print ready-to-copy tunnel, API key, and Claude custom connector instructions once listening.
app.Lifetime.ApplicationStarted.Register(() =>
{
    var boundUrl = app.Services.GetRequiredService<IServer>()
        .Features.Get<IServerAddressesFeature>()?
        .Addresses
        .FirstOrDefault(a => !a.TrimEnd('/').EndsWith($":{adminPort}", StringComparison.Ordinal))
        ?? "http://localhost:5096";

    // Wildcard binds (0.0.0.0, [::], *) aren't valid tunnel targets, so loop back to localhost.
    var localUrl = boundUrl
        .Replace("0.0.0.0", "localhost")
        .Replace("[::]", "localhost")
        .Replace("*", "localhost");
    var tunnelTarget = localUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
        ? localUrl
        : "http://localhost:5096";
    var tunnelHostPort = tunnelTarget["http://".Length..];
    var dashboardUrl = $"http://127.0.0.1:{adminPort}/";
    var dashboardLine = EmbeddedDashboard.IsAvailable
        ? $"Dashboard (local)  : {dashboardUrl} (built-in UI, loopback only)"
        : $"Dashboard (dev)    : run 'npm run dev' in frontend/ -> http://localhost:3000 (or 'npm run build:export' to embed UI)";

    Console.WriteLine($$"""
        ================================================================
         Serza Agent is ready for Claude custom connector testing

         {{dashboardLine}}
         Local MCP endpoint : {{localUrl}}/mcp
         Health check       : {{localUrl}}/health
         Connector API key  : {{apiKey}}
         Admin API (local)  : http://127.0.0.1:{{adminPort}}/api (loopback only, not exposed via tunnel)

         Steps to test in Claude:
         1. Start a public HTTPS tunnel to {{tunnelTarget}} — click "Start tunnel" in the
            local dashboard, or run in another terminal:
              ssh -T -o StrictHostKeyChecking=accept-new -R 80:{{tunnelHostPort}} nokey@localhost.run
            Copy the https://<id>.app.lhr.life URL it prints (no account needed).
            Alternative: ssh -T -p 443 -R0:{{tunnelHostPort}} a.pinggy.io (60-min limit).
         2. In Claude go to Customize -> Connectors -> Add -> Add custom connector:
              Remote MCP server URL : https://<id>.app.lhr.life/mcp
              Sign-in method        : API key
              Send as               : Authorization: Bearer  (paste API key above, without "Bearer ")
            (Alternative if API key is hidden: No sign-in -> Request headers ->
             header "x-api-key" with value = API key above.)
         3. In a chat enable the connector (+ -> Connectors), then ask:
              "Use ping to check if my PC is reachable."
         4. Stop the tunnel from the dashboard (or Ctrl+C manual ssh) when done testing.

         Quick local protocol check:
         curl -X POST {{localUrl}}/mcp -H "Authorization: Bearer {{apiKey}}" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
        ================================================================
        """);

    // When a person runs the downloaded binary interactively in a terminal, open the local
    // dashboard for them. Skipped in services/redirected output, or with SERZA_NO_BROWSER=1.
    if (EmbeddedDashboard.IsAvailable &&
        !Console.IsOutputRedirected &&
        !string.Equals(Environment.GetEnvironmentVariable("SERZA_NO_BROWSER"), "1", StringComparison.OrdinalIgnoreCase) &&
        !string.Equals(Environment.GetEnvironmentVariable("SERZA_NO_BROWSER"), "true", StringComparison.OrdinalIgnoreCase))
    {
        TryOpenBrowser(dashboardUrl);
    }
});

app.Run();

static void TryOpenBrowser(string url)
{
    try
    {
        if (OperatingSystem.IsLinux() && !OperatingSystem.IsAndroid())
        {
            foreach (var opener in new[] { "xdg-open", "gio" })
            {
                try
                {
                    var psi = opener == "gio"
                        ? new System.Diagnostics.ProcessStartInfo("gio", $"open \"{url}\"") { UseShellExecute = false, CreateNoWindow = true }
                        : new System.Diagnostics.ProcessStartInfo(opener, $"\"{url}\"") { UseShellExecute = false, CreateNoWindow = true };
                    using var p = System.Diagnostics.Process.Start(psi);
                    if (p is not null) return;
                }
                catch
                {
                    // Try the next opener or shell fallback.
                }
            }
        }

        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });
    }
    catch
    {
        // Opening a browser is best-effort; the URL is printed above.
    }
}

static bool IsAuthorized(HttpRequest request, string expectedKey)
{
    var authorization = request.Headers.Authorization.ToString();
    if (!string.IsNullOrEmpty(authorization))
    {
        if (MatchesKey(authorization, expectedKey))
        {
            return true;
        }

        if (authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
            && MatchesKey(authorization["Bearer ".Length..], expectedKey))
        {
            return true;
        }
    }

    var apiKeyHeader = request.Headers["X-API-Key"].ToString();
    return MatchesKey(apiKeyHeader, expectedKey);
}

static bool MatchesKey(string candidate, string expectedKey)
{
    if (string.IsNullOrWhiteSpace(candidate))
    {
        return false;
    }

    return CryptographicOperations.FixedTimeEquals(
        Encoding.UTF8.GetBytes(candidate.Trim()),
        Encoding.UTF8.GetBytes(expectedKey));
}

[McpServerToolType]
public class TestTools
{
    [McpServerTool(Title = "Ping", ReadOnly = true, Idempotent = true, Destructive = false, OpenWorld = false)]
    [Description("Check that the PC is reachable")]
    public static string Ping() => "pong";
}
