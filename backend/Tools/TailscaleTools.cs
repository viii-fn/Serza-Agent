using System.ComponentModel;
using ModelContextProtocol.Server;
using SerzaAgent.Models;
using SerzaAgent.Services;

namespace SerzaAgent.Tools;

[McpServerToolType]
public sealed class TailscaleTools(DeviceStore store, TailscaleService tailscale)
{
    [McpServerTool(Name = "list_tailnet_devices", Title = "List Tailnet Devices", ReadOnly = true, Idempotent = true, Destructive = false, OpenWorld = true)]
    [Description("List devices on the user's Tailscale tailnet (plus any demo devices) with their online status, Tailscale IP, access level (Blocked, Restricted, Full), allowed actions, and whether a unique device key is required. Never returns device keys — ask the user for a device's key from the Serza dashboard when needed.")]
    public async Task<object> ListTailnetDevices(CancellationToken cancellationToken = default)
    {
        var status = await store.GetStatusSummaryAsync(cancellationToken);
        var devices = await store.GetAdminDevicesAsync(cancellationToken);

        return new
        {
            tailscale = new
            {
                state = status.BackendState,
                connected = status.IsRunning,
                tailnet = status.TailnetName,
                magicDnsSuffix = status.MagicDnsSuffix,
                health = status.Health,
                error = status.Error,
                note = status.IsRunning
                    ? "Connected to Tailscale. Non-demo devices below are live tailnet nodes."
                    : $"Tailscale is not connected (BackendState: {status.BackendState}). Real tailnet peers are unavailable until the user runs 'tailscale up' and logs in. Devices with isDemo=true are simulated devices for testing keys and restrictions."
            },
            rules = new
            {
                accessLevels = new
                {
                    Blocked = "All access denied. Do not attempt to ping or run commands on this device.",
                    Restricted = "Status checks and ping_tailnet_device allowed; run_command_on_device is denied.",
                    Full = "ping_tailnet_device and run_command_on_device are allowed (subject to deviceKey)."
                },
                deviceKeys = "Each device has its own unique key. When requireKey is true you must pass that device's deviceKey. Keys are only visible to the user in the Serza web dashboard — never guess keys; ask the user for the key with the matching keyHint."
            },
            devices = devices.Select(d => new
            {
                id = d.Id,
                name = d.Name,
                dnsName = d.DnsName,
                ip = d.PrimaryIp,
                ipAddresses = d.IpAddresses,
                os = d.Os,
                online = d.Online,
                isSelf = d.IsSelf,
                isDemo = d.IsDemo,
                accessLevel = d.AccessLevel,
                requireKey = d.RequireKey,
                keyHint = d.KeyHint,
                allowedActions = d.AllowedActions
            })
        };
    }

    [McpServerTool(Name = "ping_tailnet_device", Title = "Ping Tailnet Device", ReadOnly = true, Idempotent = true, Destructive = false, OpenWorld = true)]
    [Description("Check reachability of a specific tailnet device using 'tailscale ping'. Subject to the device's access level and unique device key policy in the Serza dashboard.")]
    public async Task<object> PingTailnetDevice(
        [Description("Device name, DNS name, Tailscale IP, or device ID from list_tailnet_devices")] string device,
        [Description("Unique key for this specific device from the Serza dashboard (required unless requireKey is false)")] string? deviceKey = null,
        [Description("Ping timeout in seconds (3-30, default 10)")] int timeoutSeconds = 10,
        CancellationToken cancellationToken = default)
    {
        var check = await store.CheckAccessAsync(device, "status", deviceKey, "ping_tailnet_device", cancellationToken);
        if (!check.Allowed || check.Device is null)
        {
            return Denied(check.Reason, check.Device);
        }

        var target = check.Device;
        if (!target.Online)
        {
            store.RecordActivityEvent(McpCallContext.Source, "ping_tailnet_device", target.Id, target.Name, "denied", "Device is offline");
            return new
            {
                ok = false,
                allowed = true,
                online = false,
                device = target.Name,
                targetIp = target.PrimaryIp,
                error = $"{target.Name} is currently offline{(target.IsDemo ? " (demo online switch is off)" : " according to Tailscale")}."
            };
        }

        if (target.IsDemo)
        {
            var simulatedLatency = 3 + Math.Abs(target.Name.GetHashCode(StringComparison.Ordinal)) % 22;
            return new
            {
                ok = true,
                allowed = true,
                online = true,
                simulated = true,
                device = target.Name,
                targetIp = target.PrimaryIp,
                latencyMs = simulatedLatency,
                output = $"pong from {target.Name} ({target.PrimaryIp}) via DERP(sim) in {simulatedLatency}ms [simulated demo response]",
                policy = check.Reason
            };
        }

        var result = await tailscale.TailscalePingAsync(target.PrimaryIp, timeoutSeconds, cancellationToken);
        store.RecordActivityEvent(McpCallContext.Source, "ping_tailnet_device", target.Id, target.Name, result.Success ? "allowed" : "denied",
            result.Success ? "tailscale ping succeeded" : $"tailscale ping failed: {FirstNonEmpty(result.Error, result.StdErr, result.StdOut)}");

        return new
        {
            ok = result.Success,
            allowed = true,
            online = result.Success,
            simulated = false,
            device = target.Name,
            targetIp = target.PrimaryIp,
            exitCode = result.ExitCode,
            timedOut = result.TimedOut,
            durationMs = result.DurationMs,
            output = result.StdOut,
            error = result.Success ? null : FirstNonEmpty(result.Error, result.StdErr, "tailscale ping failed"),
            policy = check.Reason
        };
    }

    [McpServerTool(Name = "run_command_on_device", Title = "Run Command on Device", ReadOnly = false, Idempotent = false, Destructive = true, OpenWorld = true)]
    [Description("Run a shell command on a tailnet device via SSH over Tailscale. Requires the device to have 'Full' access in the Serza dashboard, to be online, and (when requireKey is true) its unique deviceKey. Only targets IPs from Tailscale's device list.")]
    public async Task<object> RunCommandOnDevice(
        [Description("Device name, DNS name, Tailscale IP, or device ID from list_tailnet_devices")] string device,
        [Description("Shell command to execute on the remote device (max 2000 chars)")] string command,
        [Description("Unique key for this specific device from the Serza dashboard")] string? deviceKey = null,
        [Description("SSH username on the remote device (defaults to SSH default user)")] string? sshUser = null,
        [Description("Command timeout in seconds (5-60, default 20)")] int timeoutSeconds = 20,
        [Description("Use system 'ssh' directly instead of the 'tailscale ssh' wrapper (useful for non-Tailscale-SSH servers)")] bool useSystemSsh = false,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(command))
        {
            return new { ok = false, allowed = true, error = "Parameter 'command' must not be empty." };
        }

        if (command.Length > 2000)
        {
            return new { ok = false, allowed = true, error = "Parameter 'command' exceeds the 2000 character limit." };
        }

        var preview = command.Length <= 160 ? command : command[..160] + "…";
        var check = await store.CheckAccessAsync(device, "exec", deviceKey, "run_command_on_device", cancellationToken, $"cmd: {preview}");
        if (!check.Allowed || check.Device is null)
        {
            return Denied(check.Reason, check.Device);
        }

        var target = check.Device;
        if (!target.Online)
        {
            store.RecordActivityEvent(McpCallContext.Source, "run_command_on_device", target.Id, target.Name, "denied", $"Device offline | cmd: {preview}");
            return new
            {
                ok = false,
                allowed = true,
                online = false,
                device = target.Name,
                error = $"{target.Name} is offline, so the command was not executed."
            };
        }

        if (target.IsDemo)
        {
            var simulatedOut = SimulateDemoCommand(target.Name, command);
            store.RecordActivityEvent(McpCallContext.Source, "run_command_on_device", target.Id, target.Name, "allowed", $"Simulated exec on demo device | cmd: {preview}");
            return new
            {
                ok = true,
                allowed = true,
                simulated = true,
                device = target.Name,
                targetIp = target.PrimaryIp,
                exitCode = 0,
                stdout = simulatedOut,
                stderr = "",
                note = "Simulated output from a demo device — nothing was executed on a real machine."
            };
        }

        var result = await tailscale.RunRemoteCommandAsync(target.PrimaryIp, sshUser, command, timeoutSeconds, useSystemSsh, cancellationToken);
        var outcome = result.Success ? "allowed" : "denied";
        store.RecordActivityEvent(McpCallContext.Source, "run_command_on_device", target.Id, target.Name, outcome,
            result.Success ? $"Command exited 0 ({result.DurationMs}ms) | cmd: {preview}" : $"Exit {result.ExitCode?.ToString() ?? "timeout"} | cmd: {preview}");

        return new
        {
            ok = result.Success,
            allowed = true,
            simulated = false,
            device = target.Name,
            targetIp = target.PrimaryIp,
            exitCode = result.ExitCode,
            timedOut = result.TimedOut,
            truncated = result.Truncated,
            durationMs = result.DurationMs,
            stdout = result.StdOut,
            stderr = result.StdErr,
            error = result.Error,
            hint = result.Success
                ? null
                : "SSH runs non-interactively (BatchMode=yes, no password prompts). If connection was refused or timed out, enable Tailscale SSH on the target ('sudo tailscale up --ssh') or a standard sshd reachable on port 22 (then retry with useSystemSsh=true), and ensure SSH keys/agent auth are set up."
        };
    }

    private static object Denied(string reason, TailnetDeviceInfo? device) => new
    {
        ok = false,
        allowed = false,
        device = device?.Name,
        error = reason
    };

    private static string FirstNonEmpty(params string?[] values)
        => values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))?.Trim() ?? "";

    private static string SimulateDemoCommand(string deviceName, string command)
    {
        var trimmed = command.Trim();
        var spaceIndex = trimmed.IndexOfAny([' ', '\t']);
        var verb = (spaceIndex < 0 ? trimmed : trimmed[..spaceIndex]).ToLowerInvariant();
        var rest = spaceIndex < 0 ? "" : trimmed[(spaceIndex + 1)..].Trim();

        return verb switch
        {
            "whoami" => "demo-user",
            "hostname" => deviceName,
            "pwd" => "/home/demo-user",
            "uname" when rest.Contains('a') => $"Linux {deviceName} 6.6.0-demo #1 SMP PREEMPT_DYNAMIC x86_64 GNU/Linux",
            "uname" => "Linux",
            "uptime" => " 12:34:56 up 4 days,  3:21,  1 user,  load average: 0.08, 0.04, 0.01",
            "echo" => rest,
            "date" => DateTimeOffset.UtcNow.ToString("R"),
            _ => $"[simulated on demo device '{deviceName}'] No real host exists for this demo device, so `{trimmed}` was not executed."
        };
    }
}
