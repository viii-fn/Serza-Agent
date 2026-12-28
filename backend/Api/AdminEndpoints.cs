using SerzaAgent.Models;
using SerzaAgent.Services;

namespace SerzaAgent.Api;

public sealed record UpdateDeviceRequest(string? AccessLevel, bool? RequireKey, bool? Online);
public sealed record AddDemoDeviceRequest(string? Name, string? Os, string? Ip, bool? Online);
public sealed record SetMcpStateRequest(bool Enabled);
public sealed record StartTunnelRequest(string? Provider);

public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this WebApplication app)
    {
        // Only serve the admin API on the loopback-only admin listener, so public tunnels
        // pointing at /mcp (port 5096) can never reach device keys or policy settings.
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                var adminPort = context.RequestServices.GetRequiredService<IConfiguration>().GetValue("Serza:AdminPort", 5097);
                if (context.Connection.LocalPort != adminPort)
                {
                    context.Response.StatusCode = StatusCodes.Status404NotFound;
                    await context.Response.WriteAsJsonAsync(new { error = "Admin API is only served on the local dashboard port." });
                    return;
                }
            }

            await next(context);
        });

        app.MapGet("/api/status", async (IConfiguration config, DeviceStore store, TailscaleService tailscale, ServerControlService control, CancellationToken ct) =>
        {
            var status = await store.GetStatusSummaryAsync(ct);
            var adminPort = config.GetValue("Serza:AdminPort", 5097);
            var apiKey = config["MCP_API_KEY"] ?? config["Mcp:ApiKey"];
            var effectiveKey = string.IsNullOrWhiteSpace(apiKey) ? ApiKeyHolder.Current : apiKey.Trim();
            var configuredUrl = (config["ASPNETCORE_URLS"] ?? config["urls"] ?? "http://localhost:5096")
                .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .FirstOrDefault() ?? "http://localhost:5096";
            configuredUrl = configuredUrl.Replace("0.0.0.0", "localhost").Replace("[::]", "localhost").TrimEnd('/');

            return Results.Ok(new
            {
                tailscale = status,
                tailscaleBinary = tailscale.ResolveTailscaleBinary(),
                mcpEnabled = control.IsMcpEnabled,
                tunnel = control.GetTunnelStatus(),
                tailscaleLogin = control.GetTailscaleLoginStatus(),
                dataDirectory = store.DataDirectoryPath,
                mcp = new
                {
                    endpoint = "/mcp",
                    localUrl = $"{configuredUrl}/mcp",
                    healthUrl = $"{configuredUrl}/health",
                    apiKey = effectiveKey,
                    isEphemeralKey = string.IsNullOrWhiteSpace(config["MCP_API_KEY"]) && string.IsNullOrWhiteSpace(config["Mcp:ApiKey"])
                },
                adminPort,
                dashboardUrl = $"http://127.0.0.1:{adminPort}/"
            });
        });

        app.MapPost("/api/control/mcp", (SetMcpStateRequest request, ServerControlService control) =>
        {
            control.SetMcpEnabled(request.Enabled);
            return Results.Ok(new { mcpEnabled = control.IsMcpEnabled });
        });

        app.MapPost("/api/control/tunnel/start", async (StartTunnelRequest request, ServerControlService control, IConfiguration config, CancellationToken ct) =>
        {
            try
            {
                var mcpUrl = (config["ASPNETCORE_URLS"] ?? config["urls"] ?? "http://localhost:5096")
                    .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .FirstOrDefault() ?? "http://localhost:5096";
                var mcpPort = Uri.TryCreate(mcpUrl, UriKind.Absolute, out var uri) && uri.Port > 0 ? uri.Port : 5096;
                var status = await control.StartTunnelAsync(request.Provider, mcpPort, ct);
                return Results.Ok(status);
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return Results.Json(new { error = ex.Message }, statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        });

        app.MapPost("/api/control/tunnel/stop", (ServerControlService control) =>
            Results.Ok(control.StopTunnel()));

        app.MapPost("/api/control/tailscale-login", async (ServerControlService control, TailscaleService tailscale, CancellationToken ct) =>
        {
            try
            {
                var login = await control.StartTailscaleLoginAsync(ct);
                // Force-refresh Tailscale cache in the background without the request's CancellationToken,
                // since the response completes immediately and would cancel the refresh otherwise.
                _ = Task.Run(async () =>
                {
                    try { await tailscale.GetStatusAsync(forceRefresh: true, CancellationToken.None); } catch { }
                });
                return Results.Ok(login);
            }
            catch (InvalidOperationException ex)
            {
                return Results.Json(new { error = ex.Message }, statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        });

        app.MapGet("/api/devices", async (DeviceStore store, CancellationToken ct) =>
            Results.Ok(await store.GetAdminDevicesAsync(ct)));

        app.MapGet("/api/devices/{id}", async (string id, DeviceStore store, CancellationToken ct) =>
        {
            var device = await store.GetAdminDeviceAsync(id, ct);
            return device is null ? Results.NotFound(new { error = $"Device '{id}' not found." }) : Results.Ok(device);
        });

        app.MapPatch("/api/devices/{id}", async (string id, UpdateDeviceRequest request, DeviceStore store, CancellationToken ct) =>
        {
            AccessLevel? accessLevel = null;
            if (!string.IsNullOrWhiteSpace(request.AccessLevel))
            {
                if (!Enum.TryParse<AccessLevel>(request.AccessLevel.Trim(), ignoreCase: true, out var parsed)
                    || !Enum.IsDefined(parsed))
                {
                    return Results.BadRequest(new { error = "accessLevel must be one of: Blocked, Restricted, Full." });
                }
                accessLevel = parsed;
            }

            var (device, error) = await store.UpdatePolicyAsync(id, accessLevel, request.RequireKey, request.Online, ct);
            if (device is null)
            {
                var status = error != null && error.Contains("was not found", StringComparison.Ordinal) ? StatusCodes.Status404NotFound : StatusCodes.Status400BadRequest;
                return Results.Json(new { error }, statusCode: status);
            }

            return Results.Ok(device);
        });

        app.MapPost("/api/devices/{id}/rotate-key", async (string id, DeviceStore store, CancellationToken ct) =>
        {
            var (device, error) = await store.RotateKeyAsync(id, ct);
            return device is null ? Results.NotFound(new { error }) : Results.Ok(device);
        });

        app.MapPost("/api/demo-devices", async (AddDemoDeviceRequest request, DeviceStore store, CancellationToken ct) =>
        {
            if (request.Ip is not null && request.Ip.Trim().Length > 0)
            {
                if (!System.Net.IPAddress.TryParse(request.Ip.Trim(), out _))
                {
                    return Results.BadRequest(new { error = "Invalid IP address." });
                }
            }

            var device = await store.AddDemoDeviceAsync(request.Name, request.Os, request.Ip, request.Online ?? true, ct);
            return Results.Created($"/api/devices/{device.Id}", device);
        });

        app.MapDelete("/api/demo-devices/{id}", async (string id, DeviceStore store, CancellationToken ct) =>
        {
            var removed = await store.RemoveDemoDeviceAsync(id, ct);
            return removed ? Results.NoContent() : Results.NotFound(new { error = "Demo device not found (only demo devices can be deleted)." });
        });

        app.MapGet("/api/activity", (int? limit, DeviceStore store) =>
            Results.Ok(store.GetActivity(limit ?? 50)));
    }

    /// <summary>
    /// Shares the effective MCP connector API key (including auto-generated session keys) with the local admin API.
    /// </summary>
    public static class ApiKeyHolder
    {
        public static string Current { get; set; } = "";
    }
}
