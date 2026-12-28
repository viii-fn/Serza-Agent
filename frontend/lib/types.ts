export type AccessLevel = "Blocked" | "Restricted" | "Full";

export interface Device {
  id: string;
  name: string;
  dnsName: string;
  ipAddresses: string[];
  primaryIp: string;
  os: string;
  online: boolean;
  isSelf: boolean;
  isDemo: boolean;
  accessLevel: AccessLevel;
  requireKey: boolean;
  key: string;
  maskedKey: string;
  keyHint: string;
  allowedActions: string[];
  keyRotatedAt: string | null;
  updatedAt: string;
}

export interface TailnetStatus {
  cliAvailable: boolean;
  backendState: string;
  isRunning: boolean;
  magicDnsSuffix: string;
  tailnetName: string;
  health: string[];
  error: string | null;
  authUrl: string;
  selfName: string | null;
  selfIps: string[];
}

export interface McpStatus {
  endpoint: string;
  localUrl: string;
  healthUrl: string;
  apiKey: string;
  isEphemeralKey: boolean;
}

export interface TunnelStatus {
  running: boolean;
  provider: string;
  publicUrl: string | null;
  localTarget: string;
  startedAt: string | null;
  lastError: string | null;
  recentLogs: string[];
}

export interface TailscaleLoginStatus {
  inProgress: boolean;
  authUrl: string | null;
  lastError: string | null;
  suggestedCommand: string | null;
  startedAt: string | null;
}

export interface StatusResponse {
  tailscale: TailnetStatus;
  tailscaleBinary: string | null;
  mcpEnabled: boolean;
  tunnel: TunnelStatus;
  tailscaleLogin: TailscaleLoginStatus;
  dataDirectory: string;
  mcp: McpStatus;
  adminPort: number;
  dashboardUrl: string;
}

export type TestToolName = "ping" | "list_tailnet_devices" | "ping_tailnet_device" | "run_command_on_device";

export interface TestToolRequest {
  tool: TestToolName;
  device?: string;
  deviceKey?: string;
  command?: string;
  sshUser?: string;
  timeoutSeconds?: number;
  useSystemSsh?: boolean;
}

export interface TestToolResponse {
  tool: string;
  durationMs: number;
  result: unknown;
}

export interface ActivityEntry {
  id: number;
  timestamp: string;
  source: string;
  action: string;
  deviceId: string;
  deviceName: string;
  outcome: string;
  reason: string;
}
