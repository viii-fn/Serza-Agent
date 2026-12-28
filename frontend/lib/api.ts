import type {
  AccessLevel,
  ActivityEntry,
  Device,
  StatusResponse,
  TailscaleLoginStatus,
  TestToolRequest,
  TestToolResponse,
  TunnelStatus,
} from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data?.error === "string" && data.error.length > 0) {
        message = data.error;
      }
    } catch {
      // Non-JSON body — keep default message.
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function fetchStatus(): Promise<StatusResponse> {
  return request<StatusResponse>("/api/status");
}

export function fetchDevices(): Promise<Device[]> {
  return request<Device[]>("/api/devices");
}

export function fetchActivity(): Promise<ActivityEntry[]> {
  return request<ActivityEntry[]>("/api/activity?limit=60");
}

export interface UpdateDevicePatch {
  accessLevel?: AccessLevel;
  requireKey?: boolean;
  online?: boolean;
}

export function updateDevice(id: string, patch: UpdateDevicePatch): Promise<Device> {
  return request<Device>(`/api/devices/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function rotateDeviceKey(id: string): Promise<Device> {
  return request<Device>(`/api/devices/${encodeURIComponent(id)}/rotate-key`, {
    method: "POST",
  });
}

export interface NewDemoDevice {
  name?: string;
  os?: string;
  ip?: string;
  online?: boolean;
}

export function addDemoDevice(input: NewDemoDevice): Promise<Device> {
  return request<Device>("/api/demo-devices", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteDemoDevice(id: string): Promise<void> {
  return request<void>(`/api/demo-devices/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function setMcpEnabled(enabled: boolean): Promise<{ mcpEnabled: boolean }> {
  return request<{ mcpEnabled: boolean }>("/api/control/mcp", {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export function startTunnel(provider?: string): Promise<TunnelStatus> {
  return request<TunnelStatus>("/api/control/tunnel/start", {
    method: "POST",
    body: JSON.stringify({ provider: provider ?? null }),
  });
}

export function stopTunnel(): Promise<TunnelStatus> {
  return request<TunnelStatus>("/api/control/tunnel/stop", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function startTailscaleLogin(): Promise<TailscaleLoginStatus> {
  return request<TailscaleLoginStatus>("/api/control/tailscale-login", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function runTestTool(input: TestToolRequest): Promise<TestToolResponse> {
  return request<TestToolResponse>("/api/test/tool", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
