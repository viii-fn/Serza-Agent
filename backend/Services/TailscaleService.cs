using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using SerzaAgent.Models;

namespace SerzaAgent.Services;

public sealed class CommandResult
{
    public bool Success { get; set; }
    public int? ExitCode { get; set; }
    public bool TimedOut { get; set; }
    public bool Truncated { get; set; }
    public string StdOut { get; set; } = "";
    public string StdErr { get; set; } = "";
    public long DurationMs { get; set; }
    public string? Error { get; set; }
}

public sealed class TailscaleStatusSnapshot
{
    public TailnetStatusSummary Summary { get; set; } = new();
    public List<TailnetDeviceInfo> Devices { get; set; } = new();
}

public sealed class TailscaleService
{
    private readonly ILogger<TailscaleService> _logger;
    private readonly string? _configuredBinary;
    private readonly SemaphoreSlim _statusLock = new(1, 1);
    private TailscaleStatusSnapshot? _cachedStatus;
    private DateTimeOffset _cachedAt = DateTimeOffset.MinValue;
    private static readonly TimeSpan StatusCacheTtl = TimeSpan.FromSeconds(3);

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public TailscaleService(IConfiguration configuration, ILogger<TailscaleService> logger)
    {
        _logger = logger;
        _configuredBinary = configuration["Tailscale:BinaryPath"] ?? Environment.GetEnvironmentVariable("TAILSCALE_BIN");
    }

    public string? ResolveTailscaleBinary()
    {
        if (!string.IsNullOrWhiteSpace(_configuredBinary) && File.Exists(_configuredBinary))
        {
            return _configuredBinary;
        }

        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = Path.Combine(dir.Trim(), OperatingSystem.IsWindows() ? "tailscale.exe" : "tailscale");
            if (File.Exists(candidate))
            {
                return candidate;
            }
        }

        string[] fallbacks =
        [
            "/run/current-system/sw/bin/tailscale", // NixOS
            "/usr/local/bin/tailscale",
            "/usr/bin/tailscale",
            "/opt/homebrew/bin/tailscale"
        ];

        return fallbacks.FirstOrDefault(File.Exists);
    }

    public async Task<TailscaleStatusSnapshot> GetStatusAsync(bool forceRefresh = false, CancellationToken ct = default)
    {
        if (!forceRefresh && _cachedStatus is not null && DateTimeOffset.UtcNow - _cachedAt < StatusCacheTtl)
        {
            return _cachedStatus;
        }

        await _statusLock.WaitAsync(ct);
        try
        {
            if (!forceRefresh && _cachedStatus is not null && DateTimeOffset.UtcNow - _cachedAt < StatusCacheTtl)
            {
                return _cachedStatus;
            }

            var snapshot = await ReadStatusFromCliAsync(ct);
            _cachedStatus = snapshot;
            _cachedAt = DateTimeOffset.UtcNow;
            return snapshot;
        }
        finally
        {
            _statusLock.Release();
        }
    }

    private async Task<TailscaleStatusSnapshot> ReadStatusFromCliAsync(CancellationToken ct)
    {
        var snapshot = new TailscaleStatusSnapshot();
        var binary = ResolveTailscaleBinary();
        if (binary is null)
        {
            snapshot.Summary.BackendState = "CliNotFound";
            snapshot.Summary.Error = "The 'tailscale' CLI was not found on this machine. Install Tailscale or set Tailscale:BinaryPath / TAILSCALE_BIN.";
            return snapshot;
        }

        snapshot.Summary.CliAvailable = true;
        var result = await RunProcessAsync(binary, ["status", "--json"], TimeSpan.FromSeconds(8), 4_000_000, ct);

        if (string.IsNullOrWhiteSpace(result.StdOut))
        {
            snapshot.Summary.BackendState = "Error";
            snapshot.Summary.Error = result.Error ?? result.StdErr.Trim();
            if (string.IsNullOrWhiteSpace(snapshot.Summary.Error))
            {
                snapshot.Summary.Error = "Failed to read 'tailscale status --json'.";
            }
            return snapshot;
        }

        try
        {
            var raw = JsonSerializer.Deserialize<TailscaleStatusJson>(result.StdOut, JsonOptions);
            if (raw is null)
            {
                snapshot.Summary.BackendState = "Error";
                snapshot.Summary.Error = "Empty response from 'tailscale status --json'.";
                return snapshot;
            }

            snapshot.Summary.BackendState = raw.BackendState ?? "Unknown";
            snapshot.Summary.IsRunning = string.Equals(raw.BackendState, "Running", StringComparison.OrdinalIgnoreCase);
            snapshot.Summary.MagicDnsSuffix = raw.MagicDNSSuffix?.TrimEnd('.') ?? "";
            snapshot.Summary.TailnetName = raw.CurrentTailnet?.Name ?? "";
            snapshot.Summary.Health = raw.Health ?? new List<string>();
            snapshot.Summary.AuthUrl = string.IsNullOrWhiteSpace(raw.AuthURL) ? "" : raw.AuthURL.Trim();

            if (raw.Self is not null)
            {
                snapshot.Summary.SelfName = raw.Self.HostName;
                snapshot.Summary.SelfIps = raw.Self.TailscaleIPs ?? new List<string>();
            }

            // Only expose tailnet members as tailnet devices when this node is actually connected.
            if (!snapshot.Summary.IsRunning)
            {
                if (snapshot.Summary.Health.Count == 0 && !string.IsNullOrWhiteSpace(result.StdErr))
                {
                    snapshot.Summary.Health = new List<string> { result.StdErr.Trim() };
                }
                return snapshot;
            }

            if (raw.Self is not null)
            {
                var self = raw.Self;
                var selfId = string.IsNullOrWhiteSpace(self.ID) ? "self-local" : self.ID!;
                snapshot.Devices.Add(new TailnetDeviceInfo(
                    Id: selfId,
                    Name: string.IsNullOrWhiteSpace(self.HostName) ? "this-pc" : self.HostName!,
                    DnsName: CleanDnsName(self.DNSName),
                    IpAddresses: self.TailscaleIPs ?? new List<string>(),
                    Os: self.OS ?? "",
                    Online: true,
                    Active: self.Active,
                    LastSeen: self.LastSeen,
                    IsSelf: true,
                    IsDemo: false));
            }

            if (raw.Peer is not null)
            {
                foreach (var (peerKey, peer) in raw.Peer)
                {
                    var id = !string.IsNullOrWhiteSpace(peer.ID) ? peer.ID! : peerKey;
                    snapshot.Devices.Add(new TailnetDeviceInfo(
                        Id: id,
                        Name: string.IsNullOrWhiteSpace(peer.HostName) ? id : peer.HostName!,
                        DnsName: CleanDnsName(peer.DNSName),
                        IpAddresses: peer.TailscaleIPs ?? new List<string>(),
                        Os: peer.OS ?? "",
                        Online: peer.Online,
                        Active: peer.Active,
                        LastSeen: peer.LastSeen,
                        IsSelf: false,
                        IsDemo: false));
                }
            }

            return snapshot;
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "Failed to parse tailscale status JSON");
            snapshot.Summary.BackendState = "Error";
            snapshot.Summary.Error = $"Could not parse 'tailscale status --json': {ex.Message}";
            return snapshot;
        }
    }

    public async Task<CommandResult> TailscalePingAsync(string targetIp, int timeoutSeconds, CancellationToken ct)
    {
        var binary = ResolveTailscaleBinary();
        if (binary is null)
        {
            return new CommandResult { Error = "tailscale CLI not found." };
        }

        timeoutSeconds = Math.Clamp(timeoutSeconds, 3, 30);
        var cliTimeout = TimeSpan.FromSeconds(timeoutSeconds);
        return await RunProcessAsync(
            binary,
            ["ping", "--c", "1", "--until-direct=false", "--timeout", $"{timeoutSeconds}s", targetIp],
            cliTimeout + TimeSpan.FromSeconds(3),
            16_000,
            ct);
    }

    public async Task<CommandResult> RunRemoteCommandAsync(string targetIp, string? sshUser, string command, int timeoutSeconds, bool preferSystemSsh, CancellationToken ct)
    {
        timeoutSeconds = Math.Clamp(timeoutSeconds, 5, 60);
        var sshOptions = new List<string>
        {
            "-o", "BatchMode=yes",
            "-o", $"ConnectTimeout={Math.Min(timeoutSeconds, 15)}",
            "-o", "StrictHostKeyChecking=accept-new",
            "-o", "NumberOfPasswordPrompts=0"
        };

        string fileName;
        List<string> args;
        var destination = string.IsNullOrWhiteSpace(sshUser) ? targetIp : $"{sshUser.Trim()}@{targetIp}";

        if (preferSystemSsh)
        {
            fileName = ResolveSystemSsh() ?? "ssh";
            args = new List<string>(sshOptions) { destination, "--", command };
        }
        else
        {
            var tsBinary = ResolveTailscaleBinary();
            if (tsBinary is not null)
            {
                fileName = tsBinary;
                args = new List<string> { "ssh" };
                args.AddRange(sshOptions);
                args.Add(destination);
                args.Add("--");
                args.Add(command);
            }
            else
            {
                fileName = ResolveSystemSsh() ?? "ssh";
                args = new List<string>(sshOptions) { destination, "--", command };
            }
        }

        return await RunProcessAsync(fileName, args, TimeSpan.FromSeconds(timeoutSeconds + 5), 64_000, ct);
    }

    public static string? ResolveSystemSsh()
    {
        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = Path.Combine(dir.Trim(), "ssh");
            if (File.Exists(candidate))
            {
                return candidate;
            }
        }

        string[] fallbacks = ["/run/current-system/sw/bin/ssh", "/usr/bin/ssh", "/usr/local/bin/ssh", "/bin/ssh"];
        return fallbacks.FirstOrDefault(File.Exists);
    }

    public static async Task<CommandResult> RunProcessAsync(
        string fileName,
        IEnumerable<string> arguments,
        TimeSpan timeout,
        int maxOutputChars,
        CancellationToken ct)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = fileName,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        foreach (var arg in arguments)
        {
            startInfo.ArgumentList.Add(arg);
        }

        using var process = new Process { StartInfo = startInfo };
        var stopwatch = Stopwatch.StartNew();

        try
        {
            process.Start();
            // Close stdin immediately so remote commands never block waiting for input.
            process.StandardInput.Close();

            using var timeoutCts = new CancellationTokenSource(timeout);
            using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct, timeoutCts.Token);

            var stdoutTask = ReadCappedAsync(process.StandardOutput, maxOutputChars, linkedCts.Token);
            var stderrTask = ReadCappedAsync(process.StandardError, maxOutputChars, linkedCts.Token);

            try
            {
                await process.WaitForExitAsync(linkedCts.Token);
                var (stdOut, outTrunc) = await stdoutTask;
                var (stdErr, errTrunc) = await stderrTask;
                stopwatch.Stop();

                return new CommandResult
                {
                    Success = process.ExitCode == 0,
                    ExitCode = process.ExitCode,
                    TimedOut = false,
                    Truncated = outTrunc || errTrunc,
                    StdOut = stdOut,
                    StdErr = stdErr,
                    DurationMs = stopwatch.ElapsedMilliseconds
                };
            }
            catch (OperationCanceledException)
            {
                TryKillTree(process);
                stopwatch.Stop();
                var cancelledByCaller = ct.IsCancellationRequested;
                return new CommandResult
                {
                    Success = false,
                    TimedOut = !cancelledByCaller,
                    Error = cancelledByCaller ? "Operation cancelled." : $"Timed out after {timeout.TotalSeconds:0}s.",
                    DurationMs = stopwatch.ElapsedMilliseconds
                };
            }
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            stopwatch.Stop();
            return new CommandResult
            {
                Success = false,
                Error = $"Failed to start '{fileName}': {ex.Message}",
                DurationMs = stopwatch.ElapsedMilliseconds
            };
        }
    }

    private static async Task<(string Text, bool Truncated)> ReadCappedAsync(StreamReader reader, int maxChars, CancellationToken ct)
    {
        var sb = new StringBuilder();
        var buffer = new char[4096];
        var truncated = false;

        try
        {
            while (true)
            {
                var read = await reader.ReadAsync(buffer.AsMemory(0, buffer.Length), ct);
                if (read == 0)
                {
                    break;
                }

                if (sb.Length < maxChars)
                {
                    var keep = Math.Min(read, maxChars - sb.Length);
                    sb.Append(buffer, 0, keep);
                    if (keep < read)
                    {
                        truncated = true;
                    }
                }
                else
                {
                    truncated = true;
                }
            }
        }
        catch (OperationCanceledException)
        {
            truncated = true;
        }

        return (sb.ToString(), truncated);
    }

    private static void TryKillTree(Process process)
    {
        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
            }
        }
        catch
        {
            // Process may have exited between check and kill.
        }
    }

    private static string CleanDnsName(string? dnsName) => (dnsName ?? "").TrimEnd('.');

    private sealed class TailscaleStatusJson
    {
        [JsonPropertyName("BackendState")]
        public string? BackendState { get; set; }

        [JsonPropertyName("MagicDNSSuffix")]
        public string? MagicDNSSuffix { get; set; }

        [JsonPropertyName("Health")]
        public List<string>? Health { get; set; }

        [JsonPropertyName("AuthURL")]
        public string? AuthURL { get; set; }

        [JsonPropertyName("Self")]
        public TailscaleNodeJson? Self { get; set; }

        [JsonPropertyName("Peer")]
        public Dictionary<string, TailscaleNodeJson>? Peer { get; set; }

        [JsonPropertyName("CurrentTailnet")]
        public TailscaleNetJson? CurrentTailnet { get; set; }
    }

    private sealed class TailscaleNetJson
    {
        [JsonPropertyName("Name")]
        public string? Name { get; set; }
    }

    private sealed class TailscaleNodeJson
    {
        [JsonPropertyName("ID")]
        public string? ID { get; set; }

        [JsonPropertyName("HostName")]
        public string? HostName { get; set; }

        [JsonPropertyName("DNSName")]
        public string? DNSName { get; set; }

        [JsonPropertyName("OS")]
        public string? OS { get; set; }

        [JsonPropertyName("TailscaleIPs")]
        public List<string>? TailscaleIPs { get; set; }

        [JsonPropertyName("Online")]
        public bool Online { get; set; }

        [JsonPropertyName("Active")]
        public bool Active { get; set; }

        [JsonPropertyName("LastSeen")]
        public DateTimeOffset? LastSeen { get; set; }
    }
}
