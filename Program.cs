using System.ComponentModel;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.HttpOverrides;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

// Serza Agent — remote MCP server for Claude custom connectors.
// Claude connects from Anthropic's cloud (even from Claude Desktop), so testing locally requires:
//   1. Streamable HTTP transport at /mcp (stateless works cleanly through tunnels).
//   2. A public HTTPS URL on port 443 that serves /mcp directly without redirects.
//   3. API key authentication, since a tunnel exposes the server to the public internet.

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

builder.Services.AddMcpServer(options =>
{
    options.ServerInfo = new Implementation
    {
        Name = "serza-agent",
        Title = "Serza Agent",
        Version = "0.1.0"
    };
    options.ServerInstructions = "Serza Agent runs on the user's PC. Use Ping to verify the PC is reachable.";
})
    .WithHttpTransport(o => o.Stateless = true)
    .WithTools<TestTools>();

// API key auth (matches Claude custom connector's "API key" sign-in method).
// Set MCP_API_KEY (or Mcp:ApiKey in user-secrets/appsettings) for a fixed key; otherwise generate
// a session key so the public tunnel is never left unauthenticated.
var configuredApiKey = builder.Configuration["MCP_API_KEY"] ?? builder.Configuration["Mcp:ApiKey"];
var apiKey = string.IsNullOrWhiteSpace(configuredApiKey)
    ? Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant()
    : configuredApiKey.Trim();

var app = builder.Build();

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

app.MapMcp("/mcp");
app.Run();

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
    [McpServerTool, Description("Check that the PC is reachable")]
    public static string Ping() => "pong";
}
