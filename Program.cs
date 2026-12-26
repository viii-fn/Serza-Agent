using System.ComponentModel;
using ModelContextProtocol.Server;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMcpServer()
    .WithHttpTransport(o => o.Stateless = true)
    .WithTools<TestTools>();

var app = builder.Build();

app.MapMcp("/mcp");
app.Run();

[McpServerToolType]
public class TestTools
{
    [McpServerTool, Description("Check that the PC is reachable")]
    public static string Ping() => "pong";
}