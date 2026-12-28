using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using SerzaAgent.Models;

namespace SerzaAgent.Services;

public sealed class DeviceStore
{
    private readonly TailscaleService _tailscale;
    private readonly ILogger<DeviceStore> _logger;
    private readonly string _dataDirectory;
    private readonly string _dataFile;
    private readonly object _gate = new();
    private PersistedDeviceData _data;
    private readonly LinkedList<ActivityEntry> _activity = new();
    private long _activitySequence;
    private readonly bool _storeFileExistedAtStartup;
    private bool _autoSeedChecked;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private static readonly string[] DemoNames =
        ["demo-laptop", "demo-desktop", "demo-phone", "demo-raspberrypi", "demo-nas", "demo-vm", "demo-workstation", "demo-tablet"];

    public DeviceStore(TailscaleService tailscale, IConfiguration configuration, IHostEnvironment environment, ILogger<DeviceStore> logger)
    {
        _tailscale = tailscale;
        _logger = logger;
        _dataDirectory = ResolveDataDirectory(configuration, environment);
        _dataFile = Path.Combine(_dataDirectory, "devices.json");
        _storeFileExistedAtStartup = File.Exists(_dataFile);
        _data = LoadFromDisk();
    }

    private PersistedDeviceData LoadFromDisk()
    {
        try
        {
            Directory.CreateDirectory(_dataDirectory);
            if (File.Exists(_dataFile))
            {
                var json = File.ReadAllText(_dataFile);
                var loaded = JsonSerializer.Deserialize<PersistedDeviceData>(json, JsonOptions);
                if (loaded is not null)
                {
                    loaded.Policies ??= new Dictionary<string, DevicePolicy>(StringComparer.Ordinal);
                    loaded.DemoDevices ??= new List<DemoDeviceRecord>();
                    return loaded;
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to load device store from {Path}; starting fresh in memory", _dataFile);
        }

        return new PersistedDeviceData();
    }

    private void SaveLocked()
    {
        try
        {
            Directory.CreateDirectory(_dataDirectory);
            var tmpPath = _dataFile + ".tmp";
            File.WriteAllText(tmpPath, JsonSerializer.Serialize(_data, JsonOptions));
            File.Move(tmpPath, _dataFile, overwrite: true);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to persist device store to {Path}", _dataFile);
        }
    }

    public static string ResolveDataDirectory(IConfiguration configuration, IHostEnvironment environment)
        => configuration["Serza:DataDirectory"]
            ?? Environment.GetEnvironmentVariable("SERZA_DATA_DIR")
            ?? ResolveDefaultDataDirectory(environment.ContentRootPath);

    private static string ResolveDefaultDataDirectory(string contentRootPath)
    {
        // Source checkouts keep state under backend/data (gitignored) whether launched from
        // the repo root or from backend/.
        if (File.Exists(Path.Combine(contentRootPath, "SerzaAgent.csproj")))
        {
            return Path.Combine(contentRootPath, "data");
        }

        var nestedBackend = Path.Combine(contentRootPath, "backend");
        if (File.Exists(Path.Combine(nestedBackend, "SerzaAgent.csproj")))
        {
            return Path.Combine(nestedBackend, "data");
        }

        // Published binary launched outside a source checkout: store per-user settings and keys
        // in the OS application-data folder (~/.config/SerzaAgent on Linux, %AppData%\SerzaAgent
        // on Windows, ~/Library/Application Support/SerzaAgent on macOS) instead of CWD.
        // DoNotVerify: on Unix GetFolderPath returns "" when ~/.config does not exist on disk yet
        // (e.g. first launch on a fresh user account); we create the directory ourselves.
        var appData = Environment.GetFolderPath(
            Environment.SpecialFolder.ApplicationData,
            Environment.SpecialFolderOption.DoNotVerify);
        if (!string.IsNullOrWhiteSpace(appData))
        {
            return Path.Combine(appData, "SerzaAgent");
        }

        return Path.Combine(AppContext.BaseDirectory, "data");
    }

    public static string GenerateKey()
        => "srza_" + Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

    public static bool FixedTimeKeyEquals(string? candidate, string expected)
    {
        if (string.IsNullOrEmpty(candidate) || string.IsNullOrEmpty(expected))
        {
            return false;
        }

        var candidateHash = SHA256.HashData(Encoding.UTF8.GetBytes(candidate.Trim()));
        var expectedHash = SHA256.HashData(Encoding.UTF8.GetBytes(expected));
        return CryptographicOperations.FixedTimeEquals(candidateHash, expectedHash);
    }

    private DevicePolicy GetOrCreatePolicyLocked(string deviceId)
    {
        if (_data.Policies.TryGetValue(deviceId, out var existing))
        {
            return existing;
        }

        var now = DateTimeOffset.UtcNow;
        var policy = new DevicePolicy
        {
            DeviceId = deviceId,
            Key = GenerateKey(),
            AccessLevel = AccessLevel.Restricted,
            RequireKey = true,
            CreatedAt = now,
            UpdatedAt = now
        };
        _data.Policies[deviceId] = policy;
        return policy;
    }

    private async Task<List<TailnetDeviceInfo>> GetAllDeviceInfoAsync(CancellationToken ct)
    {
        var snapshot = await _tailscale.GetStatusAsync(ct: ct);
        EnsureFirstRunDemoSeed(snapshot.Summary.IsRunning);
        List<DemoDeviceRecord> demoDevices;
        lock (_gate)
        {
            demoDevices = _data.DemoDevices.Select(CloneDemo).ToList();
        }

        var result = new List<TailnetDeviceInfo>(snapshot.Devices);
        foreach (var demo in demoDevices)
        {
            result.Add(new TailnetDeviceInfo(
                Id: demo.Id,
                Name: demo.Name,
                DnsName: demo.DnsName,
                IpAddresses: new List<string> { demo.Ip },
                Os: demo.Os,
                Online: demo.Online,
                Active: demo.Online,
                LastSeen: null,
                IsSelf: false,
                IsDemo: true));
        }

        return result
            .OrderByDescending(d => d.Online)
            .ThenBy(d => d.IsDemo)
            .ThenBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public async Task<List<AdminDeviceDto>> GetAdminDevicesAsync(CancellationToken ct = default)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        List<AdminDeviceDto> list;
        lock (_gate)
        {
            list = infos.Select(info => ToAdminDto(info, GetOrCreatePolicyLocked(info.Id))).ToList();
            SaveLocked();
        }
        return list;
    }

    public async Task<AdminDeviceDto?> GetAdminDeviceAsync(string deviceId, CancellationToken ct = default)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        var info = infos.FirstOrDefault(d => d.Id == deviceId);
        if (info is null)
        {
            return null;
        }

        lock (_gate)
        {
            var dto = ToAdminDto(info, GetOrCreatePolicyLocked(info.Id));
            SaveLocked();
            return dto;
        }
    }

    public async Task<(AdminDeviceDto? Device, string? Error)> UpdatePolicyAsync(
        string deviceId,
        AccessLevel? accessLevel,
        bool? requireKey,
        bool? online,
        CancellationToken ct = default)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        var info = infos.FirstOrDefault(d => d.Id == deviceId);
        if (info is null)
        {
            return (null, $"Device '{deviceId}' was not found.");
        }

        lock (_gate)
        {
            var policy = GetOrCreatePolicyLocked(deviceId);
            var changes = new List<string>();

            if (accessLevel.HasValue && policy.AccessLevel != accessLevel.Value)
            {
                changes.Add($"access: {policy.AccessLevel} -> {accessLevel.Value}");
                policy.AccessLevel = accessLevel.Value;
            }

            if (requireKey.HasValue && policy.RequireKey != requireKey.Value)
            {
                changes.Add($"requireKey: {policy.RequireKey} -> {requireKey.Value}");
                policy.RequireKey = requireKey.Value;
            }

            if (online.HasValue)
            {
                var demo = _data.DemoDevices.FirstOrDefault(d => d.Id == deviceId);
                if (demo is null)
                {
                    return (null, "Online/offline simulation can only be changed on demo devices.");
                }
                if (demo.Online != online.Value)
                {
                    demo.Online = online.Value;
                    info = info with { Online = online.Value, Active = online.Value };
                    changes.Add($"online: {demo.Online}");
                }
            }

            policy.UpdatedAt = DateTimeOffset.UtcNow;
            SaveLocked();

            RecordActivityLocked("ui", "update_policy", info, "allowed",
                changes.Count > 0 ? string.Join(", ", changes) : "No policy changes");

            return (ToAdminDto(info, policy), null);
        }
    }

    public async Task<(AdminDeviceDto? Device, string? Error)> RotateKeyAsync(string deviceId, CancellationToken ct = default)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        var info = infos.FirstOrDefault(d => d.Id == deviceId);
        if (info is null)
        {
            return (null, $"Device '{deviceId}' was not found.");
        }

        lock (_gate)
        {
            var policy = GetOrCreatePolicyLocked(deviceId);
            policy.Key = GenerateKey();
            policy.KeyRotatedAt = DateTimeOffset.UtcNow;
            policy.UpdatedAt = DateTimeOffset.UtcNow;
            SaveLocked();
            RecordActivityLocked("ui", "rotate_key", info, "allowed", "Generated a new unique device key");
            return (ToAdminDto(info, policy), null);
        }
    }

    public async Task<AdminDeviceDto> AddDemoDeviceAsync(string? name, string? os, string? ip, bool online, CancellationToken ct = default)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        var usedIps = new HashSet<string>(infos.SelectMany(i => i.IpAddresses), StringComparer.OrdinalIgnoreCase);
        var usedNames = new HashSet<string>(infos.Select(i => i.Name), StringComparer.OrdinalIgnoreCase);

        string chosenName;
        lock (_gate)
        {
            if (!string.IsNullOrWhiteSpace(name))
            {
                var cleaned = SanitizeName(name);
                if (usedNames.Contains(cleaned))
                {
                    var suffix = 2;
                    while (usedNames.Contains($"{cleaned}-{suffix}"))
                    {
                        suffix++;
                    }
                    chosenName = $"{cleaned}-{suffix}";
                }
                else
                {
                    chosenName = cleaned;
                }
            }
            else
            {
                chosenName = DemoNames.FirstOrDefault(n => !usedNames.Contains(n)) ?? $"demo-device-{RandomNumberGenerator.GetInt32(100, 999)}";
            }
        }

        var chosenIp = !string.IsNullOrWhiteSpace(ip) && IPAddress.TryParse(ip.Trim(), out _) && !usedIps.Contains(ip.Trim())
            ? ip.Trim()
            : AllocateDemoIp(usedIps);

        var chosenOs = string.IsNullOrWhiteSpace(os) ? "linux" : os.Trim();
        var record = new DemoDeviceRecord
        {
            Id = $"demo-{Guid.NewGuid():N}"[..18],
            Name = chosenName,
            DnsName = $"{chosenName}.demo.tailnet.local",
            Ip = chosenIp,
            Os = chosenOs,
            Online = online
        };

        AdminDeviceDto dto;
        lock (_gate)
        {
            _data.DemoDevices.Add(record);
            var info = new TailnetDeviceInfo(record.Id, record.Name, record.DnsName, new List<string> { record.Ip }, record.Os, record.Online, record.Online, null, false, true);
            var policy = GetOrCreatePolicyLocked(record.Id);
            dto = ToAdminDto(info, policy);
            SaveLocked();
            RecordActivityLocked("ui", "add_demo_device", info, "allowed", $"Added demo device {record.Name} ({record.Ip})");
        }

        return dto;
    }

    public async Task<bool> RemoveDemoDeviceAsync(string deviceId, CancellationToken ct = default)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        var info = infos.FirstOrDefault(d => d.Id == deviceId && d.IsDemo);
        if (info is null)
        {
            return false;
        }

        lock (_gate)
        {
            _data.DemoDevices.RemoveAll(d => d.Id == deviceId);
            _data.Policies.Remove(deviceId);
            SaveLocked();
            RecordActivityLocked("ui", "remove_demo_device", info, "allowed", $"Removed demo device {info.Name}");
            return true;
        }
    }

    public async Task<List<TailnetDeviceInfo>> GetVisibleDevicesForMcpAsync(CancellationToken ct)
    {
        var infos = await GetAllDeviceInfoAsync(ct);
        lock (_gate)
        {
            foreach (var info in infos)
            {
                GetOrCreatePolicyLocked(info.Id);
            }
            SaveLocked();
        }
        return infos;
    }

    public async Task<PolicyCheckResult> CheckAccessAsync(
        string deviceIdentifier,
        string operation, // "status" or "exec"
        string? deviceKey,
        string toolName,
        CancellationToken ct = default,
        string? detail = null)
    {
        var source = McpCallContext.Source;

        if (string.IsNullOrWhiteSpace(deviceIdentifier))
        {
            RecordActivity(source, toolName, "", "(unspecified)", "denied", "Missing device name or ID");
            return PolicyCheckResult.Deny("Provide 'device' as a device name, DNS name, Tailscale IP, or device ID from list_tailnet_devices.");
        }

        var infos = await GetAllDeviceInfoAsync(ct);
        var query = deviceIdentifier.Trim();

        var matches = infos.Where(d =>
            string.Equals(d.Id, query, StringComparison.Ordinal) ||
            string.Equals(d.Name, query, StringComparison.OrdinalIgnoreCase) ||
            (!string.IsNullOrEmpty(d.DnsName) && string.Equals(d.DnsName, query.TrimEnd('.'), StringComparison.OrdinalIgnoreCase)) ||
            d.IpAddresses.Contains(query, StringComparer.OrdinalIgnoreCase)).ToList();

        // Allow partial unique prefix match on device name for convenience.
        if (matches.Count == 0)
        {
            matches = infos.Where(d => d.Name.StartsWith(query, StringComparison.OrdinalIgnoreCase)).ToList();
        }

        if (matches.Count == 0)
        {
            RecordActivity(source, toolName, "", query, "denied", "Device not found in tailnet or demo device list");
            return PolicyCheckResult.Deny($"No device matching '{query}' was found. Call list_tailnet_devices to see available devices.");
        }

        if (matches.Count > 1)
        {
            RecordActivity(source, toolName, "", query, "denied", "Ambiguous device identifier");
            return PolicyCheckResult.Deny($"Multiple devices match '{query}' ({string.Join(", ", matches.Select(m => m.Name))}). Specify the exact name or device ID.");
        }

        var device = matches[0];
        DevicePolicy policy;
        string reason;
        bool allowed;

        lock (_gate)
        {
            policy = GetOrCreatePolicyLocked(device.Id);
            SaveLocked();

            if (policy.AccessLevel == AccessLevel.Blocked)
            {
                allowed = false;
                reason = $"Access to '{device.Name}' is blocked by policy in the Serza dashboard.";
            }
            else if (operation == "exec" && policy.AccessLevel != AccessLevel.Full)
            {
                allowed = false;
                reason = $"'{device.Name}' is set to {policy.AccessLevel} access. Remote command execution requires 'Full' access — the user can change this in the Serza dashboard.";
            }
            else if (policy.RequireKey)
            {
                if (string.IsNullOrWhiteSpace(deviceKey))
                {
                    allowed = false;
                    reason = $"'{device.Name}' requires its unique device key (ending in {KeyHint(policy.Key)}). Ask the user for the key shown in the Serza dashboard and pass it in 'deviceKey'.";
                }
                else if (!FixedTimeKeyEquals(deviceKey, policy.Key))
                {
                    allowed = false;
                    reason = $"Invalid device key for '{device.Name}' (expected the key ending in {KeyHint(policy.Key)}).";
                }
                else
                {
                    allowed = true;
                    reason = $"Access granted ({policy.AccessLevel}, key verified).";
                }
            }
            else
            {
                allowed = true;
                reason = $"Access granted ({policy.AccessLevel}, key check disabled for this device).";
            }

            var logReason = string.IsNullOrWhiteSpace(detail) ? reason : $"{reason} | {detail}";
            RecordActivityLocked(source, toolName, device, allowed ? "allowed" : "denied", logReason);
        }

        return allowed
            ? PolicyCheckResult.Allow(device, policy!, reason)
            : PolicyCheckResult.Deny(reason, device, policy);
    }

    public List<ActivityEntry> GetActivity(int limit = 50)
    {
        limit = Math.Clamp(limit, 1, 200);
        lock (_gate)
        {
            return _activity.Reverse().Take(limit).ToList();
        }
    }

    public string DataDirectoryPath => _dataDirectory;

    public async Task<TailnetStatusSummary> GetStatusSummaryAsync(CancellationToken ct = default)
        => (await _tailscale.GetStatusAsync(ct: ct)).Summary;

    public void RecordActivityEvent(string source, string action, string deviceId, string deviceName, string outcome, string reason)
    {
        lock (_gate)
        {
            RecordActivityLocked(source, action, deviceId, deviceName, outcome, reason);
        }
    }

    private void EnsureFirstRunDemoSeed(bool tailscaleRunning)
    {
        lock (_gate)
        {
            if (_autoSeedChecked)
            {
                return;
            }
            _autoSeedChecked = true;

            // Fresh checkout with Tailscale not logged in yet: seed a few clearly-labeled demo devices
            // so keys and access restrictions can be tried immediately from the dashboard and Claude.
            if (_storeFileExistedAtStartup || tailscaleRunning || _data.DemoDevices.Count > 0)
            {
                return;
            }

            var seeds = new[]
            {
                new DemoDeviceRecord { Name = "demo-macbook", DnsName = "demo-macbook.demo.tailnet.local", Ip = "100.64.0.11", Os = "macOS", Online = true },
                new DemoDeviceRecord { Name = "demo-raspberrypi", DnsName = "demo-raspberrypi.demo.tailnet.local", Ip = "100.64.0.12", Os = "linux", Online = true },
                new DemoDeviceRecord { Name = "demo-android", DnsName = "demo-android.demo.tailnet.local", Ip = "100.64.0.13", Os = "android", Online = false }
            };

            foreach (var seed in seeds)
            {
                seed.Id = $"demo-{Convert.ToHexString(RandomNumberGenerator.GetBytes(6)).ToLowerInvariant()}";
                _data.DemoDevices.Add(seed);
                GetOrCreatePolicyLocked(seed.Id);
                var info = new TailnetDeviceInfo(seed.Id, seed.Name, seed.DnsName, new List<string> { seed.Ip }, seed.Os, seed.Online, seed.Online, null, false, true);
                RecordActivityLocked("ui", "demo_seed", info, "allowed", "Seeded demo device for first-run testing");
            }

            SaveLocked();
        }
    }

    private void RecordActivity(string source, string action, string deviceId, string deviceName, string outcome, string reason)
    {
        lock (_gate)
        {
            RecordActivityLocked(source, action, deviceId, deviceName, outcome, reason);
        }
    }

    private void RecordActivityLocked(string source, string action, TailnetDeviceInfo device, string outcome, string reason)
        => RecordActivityLocked(source, action, device.Id, device.Name, outcome, reason);

    private void RecordActivityLocked(string source, string action, string deviceId, string deviceName, string outcome, string reason)
    {
        _activitySequence++;
        _activity.AddLast(new ActivityEntry
        {
            Id = _activitySequence,
            Timestamp = DateTimeOffset.UtcNow,
            Source = source,
            Action = action,
            DeviceId = deviceId,
            DeviceName = deviceName,
            Outcome = outcome,
            Reason = reason
        });

        while (_activity.Count > 200)
        {
            _activity.RemoveFirst();
        }
    }

    private static AdminDeviceDto ToAdminDto(TailnetDeviceInfo info, DevicePolicy policy)
    {
        var allowedActions = new List<string>();
        if (policy.AccessLevel != AccessLevel.Blocked)
        {
            allowedActions.Add("ping");
        }
        if (policy.AccessLevel == AccessLevel.Full)
        {
            allowedActions.Add("exec");
        }

        return new AdminDeviceDto
        {
            Id = info.Id,
            Name = info.Name,
            DnsName = info.DnsName,
            IpAddresses = info.IpAddresses.ToList(),
            PrimaryIp = info.PrimaryIp,
            Os = info.Os,
            Online = info.Online,
            IsSelf = info.IsSelf,
            IsDemo = info.IsDemo,
            AccessLevel = policy.AccessLevel.ToString(),
            RequireKey = policy.RequireKey,
            Key = policy.Key,
            MaskedKey = $"srza_{new string('•', 10)}{policy.Key[^4..]}",
            KeyHint = KeyHint(policy.Key),
            AllowedActions = allowedActions,
            KeyRotatedAt = policy.KeyRotatedAt,
            UpdatedAt = policy.UpdatedAt
        };
    }

    private static string KeyHint(string key) => "…" + key[^4..];

    private static DemoDeviceRecord CloneDemo(DemoDeviceRecord d) => new()
    {
        Id = d.Id,
        Name = d.Name,
        DnsName = d.DnsName,
        Ip = d.Ip,
        Os = d.Os,
        Online = d.Online
    };

    private static string SanitizeName(string raw)
    {
        var cleaned = new string(raw.Trim().ToLowerInvariant().Select(ch => char.IsLetterOrDigit(ch) || ch == '-' ? ch : '-').ToArray()).Trim('-');
        return string.IsNullOrEmpty(cleaned) ? "demo-device" : cleaned[..Math.Min(cleaned.Length, 40)];
    }

    private static string AllocateDemoIp(HashSet<string> usedIps)
    {
        for (var host = 20; host < 250; host++)
        {
            var candidate = $"100.64.0.{host}";
            if (!usedIps.Contains(candidate))
            {
                return candidate;
            }
        }
        return $"100.64.1.{RandomNumberGenerator.GetInt32(1, 254)}";
    }
}
