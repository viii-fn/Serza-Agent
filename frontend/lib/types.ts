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

export interface StatusResponse {
  tailscale: TailnetStatus;
  tailscaleBinary: string | null;
  mcp: McpStatus;
  adminPort: number;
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
