var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMcpServer()
    .WithHttpTransport(o => o.Stateless = true);

var app = builder.Build();

app.MapMcp("/mcp");
app.Run();
