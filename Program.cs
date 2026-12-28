using System.ComponentModel;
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

app.MapMcp("/mcp");
app.Run();

[McpServerToolType]
public class TestTools
{
    [McpServerTool, Description("Check that the PC is reachable")]
    public static string Ping() => "pong";
}
