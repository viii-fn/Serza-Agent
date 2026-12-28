using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace SerzaAgent.Services;

public sealed record TunnelStatusDto(
    bool Running,
    string Provider,
    string? PublicUrl,
    string LocalTarget,
    DateTimeOffset? StartedAt,
    string? LastError,
    List<string> RecentLogs);

public sealed record TailscaleLoginStatusDto(
    bool InProgress,
    string? AuthUrl,
    string? LastError,
    string? SuggestedCommand,
    DateTimeOffset? StartedAt);

internal sealed class ServerSettingsFile
{
    public bool McpEnabled { get; set; } = true;
}

/// <summary>
/// Controls runtime services from the local dashboard: MCP endpoint enabled/paused state,
/// a managed public SSH tunnel to the MCP port, and an interactive Tailscale login flow.
/// Runs in the same process as the MCP server and admin API so one binary owns everything.
/// </summary>
public sealed class ServerControlService : IHostedService, IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = true };
    private static readonly Regex LocalhostRunUrlRegex = new(@"https://[a-z0-9-]+\.(?:app\.)?lhr\.life", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex PinggyUrlRegex = new(@"https://[a-z0-9-]+\.a\.pinggy\.link", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex TailscaleAuthUrlRegex = new(@"https://login\.tailscale\.com/a/[A-Za-z0-9_-]+", RegexOptions.Compiled);

    private readonly object _gate = new();
    private readonly string _dataDirectory;
    private readonly string _settingsFile;
    private readonly TailscaleService _tailscale;
    private readonly DeviceStore _store;
    private readonly ILogger<ServerControlService> _logger;
    private readonly Queue<string> _tunnelLogs = new();

    private bool _mcpEnabled = true;
    private Process? _tunnelProcess;
    private bool _tunnelIntentionalStop;
    private string _tunnelProvider = "localhost.run";
    private string _tunnelLocalTarget = "http://localhost:5096";
    private string? _tunnelPublicUrl;
    private DateTimeOffset? _tunnelStartedAt;
    private string? _tunnelLastError;

    private Process? _loginProcess;
    private string? _loginAuthUrl;
    private string? _loginLastError;
    private string? _loginSuggestedCommand;
    private DateTimeOffset? _loginStartedAt;
    private bool _loginRetriedWithSudo;

    public ServerControlService(
        IConfiguration configuration,
        IHostEnvironment environment,
        TailscaleService tailscale,
        DeviceStore store,
        ILogger<ServerControlService> logger)
    {
        _tailscale = tailscale;
        _store = store;
        _logger = logger;
        _dataDirectory = DeviceStore.ResolveDataDirectory(configuration, environment);
        _settingsFile = Path.Combine(_dataDirectory, "settings.json");
        _mcpEnabled = LoadMcpEnabled();
    }

    public bool IsMcpEnabled
    {
        get { lock (_gate) return _mcpEnabled; }
    }

    public string DataDirectory => _dataDirectory;

    private bool LoadMcpEnabled()
    {
        try
        {
            if (File.Exists(_settingsFile))
            {
                var loaded = JsonSerializer.Deserialize<ServerSettingsFile>(File.ReadAllText(_settingsFile), JsonOptions);
                if (loaded is not null) return loaded.McpEnabled;
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not read settings file {Path}; defaulting MCP to enabled", _settingsFile);
        }
        return true;
    }

    public void SetMcpEnabled(bool enabled)
    {
        lock (_gate)
        {
            _mcpEnabled = enabled;
            try
            {
                Directory.CreateDirectory(_dataDirectory);
                var tmp = _settingsFile + ".tmp";
                File.WriteAllText(tmp, JsonSerializer.Serialize(new ServerSettingsFile { McpEnabled = enabled }, JsonOptions));
                File.Move(tmp, _settingsFile, overwrite: true);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to persist settings to {Path}", _settingsFile);
            }
        }

        _store.RecordActivityEvent("ui", "mcp_server", "", "MCP server", "allowed",
            enabled ? "Enabled MCP endpoint (/mcp)" : "Paused MCP endpoint (/mcp) from dashboard");
    }

    public TunnelStatusDto GetTunnelStatus()
    {
        lock (_gate) return BuildTunnelStatusLocked();
    }

    public async Task<TunnelStatusDto> StartTunnelAsync(string? provider, int mcpPort, CancellationToken ct = default)
    {
        provider = string.IsNullOrWhiteSpace(provider) ? "localhost.run" : provider.Trim().ToLowerInvariant();
        if (provider is not ("localhost.run" or "pinggy"))
        {
            throw new ArgumentException("Supported tunnel providers: 'localhost.run' (recommended) or 'pinggy' (60-minute sessions).");
        }

        var sshBinary = TailscaleService.ResolveSystemSsh();
        if (sshBinary is null)
        {
            throw new InvalidOperationException("OpenSSH client ('ssh') was not found on this machine. Install openssh-client to use managed tunnels.");
        }

        lock (_gate)
        {
            if (_tunnelProcess is not null)
            {
                if (string.Equals(_tunnelProvider, provider, StringComparison.Ordinal))
                {
                    return BuildTunnelStatusLocked();
                }
            }

            KillTunnelProcessLocked(intentional: true);
            _tunnelLogs.Clear();
            _tunnelProvider = provider;
            _tunnelLocalTarget = $"http://localhost:{mcpPort}";
            _tunnelPublicUrl = null;
            _tunnelLastError = null;
            _tunnelStartedAt = DateTimeOffset.UtcNow;
            _tunnelIntentionalStop = false;

            var targetPort = mcpPort.ToString();
            List<string> args = provider == "localhost.run"
                ?
                [
                    "-T",
                    "-o", "StrictHostKeyChecking=accept-new",
                    "-o", "PasswordAuthentication=no",
                    "-o", "KbdInteractiveAuthentication=no",
                    "-o", "NumberOfPasswordPrompts=0",
                    "-o", "ServerAliveInterval=30",
                    "-o", "ServerAliveCountMax=3",
                    "-o", "ExitOnForwardFailure=yes",
                    "-R", $"80:localhost:{targetPort}",
                    "nokey@localhost.run"
                ]
                :
                [
                    "-T",
                    "-p", "443",
                    "-o", "StrictHostKeyChecking=accept-new",
                    "-o", "PasswordAuthentication=no",
                    "-o", "KbdInteractiveAuthentication=no",
                    "-o", "NumberOfPasswordPrompts=0",
                    "-o", "ServerAliveInterval=30",
                    "-o", "ServerAliveCountMax=3",
                    "-o", "ExitOnForwardFailure=yes",
                    "-R", $"0:localhost:{targetPort}",
                    "a.pinggy.io"
                ];

            var psi = new ProcessStartInfo
            {
                FileName = sshBinary,
                UseShellExecute = false,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };
            foreach (var arg in args) psi.ArgumentList.Add(arg);

            try
            {
                var process = new Process { StartInfo = psi, EnableRaisingEvents = true };
                process.OutputDataReceived += (_, e) => { if (e.Data is not null) OnTunnelOutputLine(e.Data, process); };
                process.ErrorDataReceived += (_, e) => { if (e.Data is not null) OnTunnelOutputLine(e.Data, process); };
                process.Start();
                process.StandardInput.Close();
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                _tunnelProcess = process;
                _ = MonitorTunnelExitAsync(process);
            }
            catch (Exception ex)
            {
                _tunnelLastError = $"Failed to start SSH tunnel: {ex.Message}";
                throw new InvalidOperationException(_tunnelLastError, ex);
            }
        }

        _store.RecordActivityEvent("ui", "tunnel_start", "", _tunnelProvider, "allowed", $"Started {_tunnelProvider} tunnel to {_tunnelLocalTarget}");

        // Give the tunnel a head start so the public URL is usually populated on the first response.
        for (var i = 0; i < 134; i++)
        {
            ct.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (_tunnelPublicUrl is not null || _tunnelProcess is null)
                {
                    return BuildTunnelStatusLocked();
                }
            }
            await Task.Delay(150, ct);
        }

        return GetTunnelStatus();
    }

    public TunnelStatusDto StopTunnel()
    {
        string provider;
        lock (_gate)
        {
            provider = _tunnelProvider;
            KillTunnelProcessLocked(intentional: true);
        }
        _store.RecordActivityEvent("ui", "tunnel_stop", "", provider, "allowed", "Stopped public tunnel from dashboard");
        return GetTunnelStatus();
    }

    private void OnTunnelOutputLine(string line, Process process)
    {
        var trimmed = line.Trim();
        if (trimmed.Length == 0) return;

        lock (_gate)
        {
            if (!ReferenceEquals(_tunnelProcess, process)) return;

            if (_tunnelLogs.Count >= 80) _tunnelLogs.Dequeue();
            _tunnelLogs.Enqueue(trimmed.Length <= 300 ? trimmed : trimmed[..300] + "…");

            if (_tunnelPublicUrl is null)
            {
                var regex = _tunnelProvider == "pinggy" ? PinggyUrlRegex : LocalhostRunUrlRegex;
                var match = regex.Match(trimmed);
                if (match.Success) _tunnelPublicUrl = match.Value;
            }
        }
    }

    private async Task MonitorTunnelExitAsync(Process process)
    {
        try
        {
            await process.WaitForExitAsync();
        }
        catch
        {
            // Ignore process disposal races.
        }

        lock (_gate)
        {
            if (!ReferenceEquals(_tunnelProcess, process)) return;
            var exitCode = process.HasExited ? process.ExitCode : -1;
            var intentional = _tunnelIntentionalStop;
            _tunnelProcess = null;
            _tunnelPublicUrl = null;
            _tunnelStartedAt = null;
            if (!intentional)
            {
                _tunnelLastError = exitCode == 0
                    ? "Tunnel session closed."
                    : $"Tunnel exited (code {exitCode}). Click Start tunnel to try again, or check RecentLogs — outbound SSH may be slow or blocked.";
            }
            try { process.Dispose(); } catch { }
        }
    }

    private void KillTunnelProcessLocked(bool intentional)
    {
        _tunnelIntentionalStop = intentional;
        _tunnelPublicUrl = null;
        _tunnelStartedAt = null;
        var process = _tunnelProcess;
        _tunnelProcess = null;
        if (process is null) return;

        try
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
        }
        catch
        {
            // Already exited.
        }
        try { process.Dispose(); } catch { }
    }

    private TunnelStatusDto BuildTunnelStatusLocked()
    {
        // _tunnelProcess is nulled under _gate by the exit monitor or explicit stop, so keeping
        // reads inside the lock avoids torn states between HasExited and exit bookkeeping.
        var running = _tunnelProcess is not null;
        return new TunnelStatusDto(
            running,
            _tunnelProvider,
            running ? _tunnelPublicUrl : null,
            _tunnelLocalTarget,
            _tunnelStartedAt,
            _tunnelLastError,
            _tunnelLogs.ToList());
    }

    public TailscaleLoginStatusDto GetTailscaleLoginStatus()
    {
        lock (_gate) return BuildLoginStatusLocked();
    }

    public async Task<TailscaleLoginStatusDto> StartTailscaleLoginAsync(CancellationToken ct = default)
    {
        var binary = _tailscale.ResolveTailscaleBinary();
        if (binary is null)
        {
            throw new InvalidOperationException("Tailscale CLI was not found. Install Tailscale first, then click Connect Tailscale again.");
        }

        lock (_gate)
        {
            if (_loginProcess is not null)
            {
                return BuildLoginStatusLocked();
            }

            _loginAuthUrl = null;
            _loginLastError = null;
            _loginSuggestedCommand = null;
            _loginRetriedWithSudo = false;
            _loginStartedAt = DateTimeOffset.UtcNow;

            LaunchTailscaleLoginProcessLocked(binary, useSudo: false);
        }

        // Wait briefly so we usually return the login URL in the initial response.
        for (var i = 0; i < 100; i++)
        {
            ct.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (!string.IsNullOrEmpty(_loginAuthUrl) || _loginProcess is null)
                {
                    return BuildLoginStatusLocked();
                }
            }
            await Task.Delay(150, ct);
        }

        return GetTailscaleLoginStatus();
    }

    private void LaunchTailscaleLoginProcessLocked(string tailscaleBinary, bool useSudo)
    {
        var psi = new ProcessStartInfo
        {
            FileName = useSudo ? (ResolveSudoBinary() ?? "sudo") : tailscaleBinary,
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true
        };
        if (useSudo)
        {
            // -n = never prompt for a password; fails immediately if passwordless sudo is not configured.
            psi.ArgumentList.Add("-n");
            psi.ArgumentList.Add(tailscaleBinary);
        }
        psi.ArgumentList.Add("login");
        psi.ArgumentList.Add("--timeout=10m");

        try
        {
            var process = new Process { StartInfo = psi, EnableRaisingEvents = true };
            process.OutputDataReceived += (_, e) => { if (e.Data is not null) OnLoginOutputLine(e.Data, process); };
            process.ErrorDataReceived += (_, e) => { if (e.Data is not null) OnLoginOutputLine(e.Data, process); };
            process.Start();
            process.StandardInput.Close();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            _loginProcess = process;
            _ = MonitorLoginExitAsync(process, tailscaleBinary);
        }
        catch (Exception ex)
        {
            _loginLastError = $"Failed to start 'tailscale login': {ex.Message}";
            _loginProcess = null;
            throw new InvalidOperationException(_loginLastError, ex);
        }
    }

    private static string? ResolveSudoBinary()
    {
        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = Path.Combine(dir.Trim(), "sudo");
            if (File.Exists(candidate)) return candidate;
        }
        string[] fallbacks = ["/usr/bin/sudo", "/bin/sudo", "/run/current-system/sw/bin/sudo"];
        return fallbacks.FirstOrDefault(File.Exists);
    }

    private void OnLoginOutputLine(string line, Process process)
    {
        var trimmed = line.Trim();
        if (trimmed.Length == 0) return;

        lock (_gate)
        {
            if (!ReferenceEquals(_loginProcess, process)) return;
            var match = TailscaleAuthUrlRegex.Match(trimmed);
            if (match.Success) _loginAuthUrl = match.Value;
            else if (trimmed.Contains("failed", StringComparison.OrdinalIgnoreCase) ||
                     trimmed.Contains("error", StringComparison.OrdinalIgnoreCase) ||
                     trimmed.Contains("denied", StringComparison.OrdinalIgnoreCase) ||
                     trimmed.Contains("password", StringComparison.OrdinalIgnoreCase))
            {
                _loginLastError = trimmed.Length <= 240 ? trimmed : trimmed[..240];
            }
        }
    }

    private async Task MonitorLoginExitAsync(Process process, string tailscaleBinary)
    {
        try { await process.WaitForExitAsync(); } catch { }

        bool success;
        lock (_gate)
        {
            if (!ReferenceEquals(_loginProcess, process))
            {
                try { process.Dispose(); } catch { }
                return;
            }

            var exitCode = -1;
            try { exitCode = process.ExitCode; } catch { }
            success = exitCode == 0;
            var combined = _loginLastError ?? "";

            // Tailscale CLI requires root for 'profiles' operations unless an operator is configured.
            // Retry once with non-interactive sudo (-n never prompts for a password).
            if (!success && !_loginRetriedWithSudo &&
                (combined.Contains("denied", StringComparison.OrdinalIgnoreCase) ||
                 combined.Contains("password", StringComparison.OrdinalIgnoreCase)))
            {
                _loginRetriedWithSudo = true;
                _loginLastError = null;
                try
                {
                    LaunchTailscaleLoginProcessLocked(tailscaleBinary, useSudo: true);
                }
                catch (Exception ex)
                {
                    _loginProcess = null;
                    _loginLastError = ex.Message;
                    _loginSuggestedCommand = $"sudo tailscale set --operator={Environment.UserName}";
                }
                try { process.Dispose(); } catch { }
                return;
            }

            _loginProcess = null;
            if (success)
            {
                _loginAuthUrl = null;
                _loginLastError = null;
                _loginSuggestedCommand = null;
            }
            else
            {
                var passwordRequired = combined.Contains("password is required", StringComparison.OrdinalIgnoreCase)
                    || combined.Contains("no password was provided", StringComparison.OrdinalIgnoreCase)
                    || combined.Contains("terminal is required", StringComparison.OrdinalIgnoreCase)
                    || combined.Contains("denied", StringComparison.OrdinalIgnoreCase)
                    || combined.Contains("password", StringComparison.OrdinalIgnoreCase);

                if (passwordRequired)
                {
                    _loginLastError = "Tailscale requires root privileges on this machine to start login. For one-time setup so the dashboard can connect Tailscale without root, run this in a terminal (then click Connect Tailscale again):";
                    _loginSuggestedCommand = $"sudo tailscale set --operator={Environment.UserName}";
                }
                else
                {
                    _loginLastError = string.IsNullOrWhiteSpace(combined)
                        ? $"tailscale login exited with code {exitCode}. You can also run 'sudo tailscale up' in a terminal."
                        : combined;
                    _loginSuggestedCommand = "sudo tailscale up";
                }
            }
            try { process.Dispose(); } catch { }
        }

        // Refresh cached Tailscale status off the request path without a cancelled request token.
        _ = Task.Run(async () =>
        {
            try { await _tailscale.GetStatusAsync(forceRefresh: true, CancellationToken.None); } catch { }
        });

        if (success)
        {
            _store.RecordActivityEvent("ui", "tailscale_login", "", "Tailscale", "allowed", "Completed Tailscale login from dashboard");
        }
    }

    private TailscaleLoginStatusDto BuildLoginStatusLocked()
    {
        var inProgress = _loginProcess is not null;
        return new TailscaleLoginStatusDto(inProgress, _loginAuthUrl, _loginLastError, _loginSuggestedCommand, _loginStartedAt);
    }

    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public Task StopAsync(CancellationToken cancellationToken)
    {
        lock (_gate)
        {
            KillTunnelProcessLocked(intentional: true);
            var login = _loginProcess;
            _loginProcess = null;
            if (login is not null)
            {
                try { if (!login.HasExited) login.Kill(entireProcessTree: true); } catch { }
                try { login.Dispose(); } catch { }
            }
        }
        return Task.CompletedTask;
    }

    public void Dispose() => _ = StopAsync(CancellationToken.None);
}
