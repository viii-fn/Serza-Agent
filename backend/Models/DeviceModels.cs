using System.Text.Json.Serialization;

namespace SerzaAgent.Models;

/// <summary>
/// Controls what Claude is allowed to do on a tailnet device through MCP tools.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter))]
public enum AccessLevel
{
    /// <summary>No MCP access at all (ping and commands denied).</summary>
    Blocked = 0,

    /// <summary>Read-only status and Tailscale ping only; shell commands denied.</summary>
    Restricted = 1,

    /// <summary>Status/ping and remote command execution (subject to key policy).</summary>
    Full = 2
}

public sealed class DevicePolicy
{
    public string DeviceId { get; set; } = "";
    public string Key { get; set; } = "";
    public AccessLevel AccessLevel { get; set; } = AccessLevel.Restricted;
    public bool RequireKey { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? KeyRotatedAt { get; set; }
}

public sealed class DemoDeviceRecord
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string DnsName { get; set; } = "";
    public string Ip { get; set; } = "";
    public string Os { get; set; } = "linux";
    public bool Online { get; set; } = true;
}

public sealed class PersistedDeviceData
{
    public Dictionary<string, DevicePolicy> Policies { get; set; } = new(StringComparer.Ordinal);
    public List<DemoDeviceRecord> DemoDevices { get; set; } = new();
}

/// <summary>
/// Normalized view of a device from Tailscale (or a demo device) before policy merging.
/// </summary>
public sealed record TailnetDeviceInfo(
    string Id,
    string Name,
    string DnsName,
    IReadOnlyList<string> IpAddresses,
    string Os,
    bool Online,
    bool Active,
    DateTimeOffset? LastSeen,
    bool IsSelf,
    bool IsDemo)
{
    public string PrimaryIp => IpAddresses.FirstOrDefault() ?? (IsSelf ? "127.0.0.1" : "");
}

public sealed class AdminDeviceDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string DnsName { get; set; } = "";
    public List<string> IpAddresses { get; set; } = new();
    public string PrimaryIp { get; set; } = "";
    public string Os { get; set; } = "";
    public bool Online { get; set; }
    public bool IsSelf { get; set; }
    public bool IsDemo { get; set; }
    public string AccessLevel { get; set; } = "Restricted";
    public bool RequireKey { get; set; } = true;
    public string Key { get; set; } = "";
    public string MaskedKey { get; set; } = "";
    public string KeyHint { get; set; } = "";
    public List<string> AllowedActions { get; set; } = new();
    public DateTimeOffset? KeyRotatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class TailnetStatusSummary
{
    public bool CliAvailable { get; set; }
    public string BackendState { get; set; } = "Unknown";
    public bool IsRunning { get; set; }
    public string MagicDnsSuffix { get; set; } = "";
    public string TailnetName { get; set; } = "";
    public List<string> Health { get; set; } = new();
    public string? Error { get; set; }
    public string AuthUrl { get; set; } = "";
    public string? SelfName { get; set; }
    public List<string> SelfIps { get; set; } = new();
}

public sealed class ActivityEntry
{
    public long Id { get; set; }
    public DateTimeOffset Timestamp { get; set; } = DateTimeOffset.UtcNow;
    public string Source { get; set; } = "mcp"; // "mcp" or "ui"
    public string Action { get; set; } = ""; // e.g. "ping_tailnet_device", "update_policy", "rotate_key"
    public string DeviceId { get; set; } = "";
    public string DeviceName { get; set; } = "";
    public string Outcome { get; set; } = "allowed"; // "allowed" or "denied"
    public string Reason { get; set; } = "";
}

public sealed record PolicyCheckResult(
    bool Allowed,
    string Reason,
    TailnetDeviceInfo? Device,
    DevicePolicy? Policy)
{
    public static PolicyCheckResult Allow(TailnetDeviceInfo device, DevicePolicy policy, string reason)
        => new(true, reason, device, policy);

    public static PolicyCheckResult Deny(string reason, TailnetDeviceInfo? device = null, DevicePolicy? policy = null)
        => new(false, reason, device, policy);
}
