"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActivityEntry, Device, StatusResponse } from "@/lib/types";
import {
  addDemoDevice,
  deleteDemoDevice,
  fetchActivity,
  fetchDevices,
  fetchStatus,
  rotateDeviceKey,
  setMcpEnabled,
  startTailscaleLogin,
  startTunnel,
  stopTunnel,
  updateDevice,
  type NewDemoDevice,
  type UpdateDevicePatch,
} from "@/lib/api";
import { useCopy } from "@/lib/useCopy";
import { ActivityFeed } from "./ActivityFeed";
import { ConnectorPanel } from "./ConnectorPanel";
import { DeviceCard } from "./DeviceCard";
import { ToolTesterPanel } from "./ToolTesterPanel";
import { PlusIcon, RefreshIcon, ShieldIcon } from "./Icons";

type ToastState = { type: "success" | "error"; text: string } | null;
type DeviceFilter = "all" | "tailnet" | "demo";

export function Dashboard() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [busyMap, setBusyMap] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<ToastState>(null);

  const [filter, setFilter] = useState<DeviceFilter>("all");
  const [search, setSearch] = useState("");
  const [showAddDemo, setShowAddDemo] = useState(false);
  const [demoName, setDemoName] = useState("");
  const [demoOs, setDemoOs] = useState("linux");
  const [demoOnline, setDemoOnline] = useState(true);
  const [addingDemo, setAddingDemo] = useState(false);
  const [mcpControlBusy, setMcpControlBusy] = useState(false);
  const [tunnelControlBusy, setTunnelControlBusy] = useState(false);
  const [loginControlBusy, setLoginControlBusy] = useState(false);

  const loginCopy = useCopy();
  const sudoCmdCopy = useCopy();
  const authUrlCopy = useCopy();
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollInFlight = useRef(false);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const loadAll = useCallback(async () => {
    if (pollInFlight.current) return;
    pollInFlight.current = true;

    try {
      const [statusRes, devicesRes, activityRes] = await Promise.all([
        fetchStatus(),
        fetchDevices(),
        fetchActivity(),
      ]);
      setStatus(statusRes);
      setDevices(devicesRes);
      setActivity(activityRes);
      setBackendError(null);
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : "Failed to reach backend");
    } finally {
      pollInFlight.current = false;
      setInitialLoading(false);
    }
  }, []);

  const handleManualRefresh = useCallback(() => {
    setRefreshing(true);
    void loadAll().finally(() => setRefreshing(false));
  }, [loadAll]);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      void loadAll();
    }, 0);

    if (!autoRefresh) {
      return () => clearTimeout(initialTimer);
    }

    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadAll();
    }, 3500);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(id);
    };
  }, [autoRefresh, loadAll]);

  const refreshActivityOnly = useCallback(async () => {
    try {
      const fresh = await fetchActivity();
      setActivity(fresh);
    } catch {
      // Ignore activity-only refresh failures.
    }
  }, []);

  const handleUpdate = useCallback(
    async (id: string, patch: UpdateDevicePatch): Promise<boolean> => {
      setBusyMap((prev) => ({ ...prev, [id]: true }));
      try {
        const updated = await updateDevice(id, patch);
        setDevices((prev) => prev.map((d) => (d.id === id ? updated : d)));
        void refreshActivityOnly();
        return true;
      } catch (error) {
        showToast("error", error instanceof Error ? error.message : "Update failed");
        void loadAll();
        return false;
      } finally {
        setBusyMap((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    },
    [loadAll, refreshActivityOnly, showToast],
  );

  const handleRotate = useCallback(
    async (id: string): Promise<boolean> => {
      setBusyMap((prev) => ({ ...prev, [id]: true }));
      try {
        const updated = await rotateDeviceKey(id);
        setDevices((prev) => prev.map((d) => (d.id === id ? updated : d)));
        void refreshActivityOnly();
        showToast("success", `New key generated for ${updated.name} — old key is now invalid.`);
        return true;
      } catch (error) {
        showToast("error", error instanceof Error ? error.message : "Key rotation failed");
        return false;
      } finally {
        setBusyMap((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    },
    [refreshActivityOnly, showToast],
  );

  const handleDelete = useCallback(
    async (id: string): Promise<boolean> => {
      setBusyMap((prev) => ({ ...prev, [id]: true }));
      try {
        await deleteDemoDevice(id);
        setDevices((prev) => prev.filter((d) => d.id !== id));
        void refreshActivityOnly();
        showToast("success", "Demo device removed.");
        return true;
      } catch (error) {
        showToast("error", error instanceof Error ? error.message : "Failed to remove demo device");
        return false;
      } finally {
        setBusyMap((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    },
    [refreshActivityOnly, showToast],
  );

  const handleAddDemoSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAddingDemo(true);
    const payload: NewDemoDevice = {
      name: demoName.trim() || undefined,
      os: demoOs,
      online: demoOnline,
    };
    try {
      const created = await addDemoDevice(payload);
      setDevices((prev) => [created, ...prev]);
      setDemoName("");
      setShowAddDemo(false);
      void refreshActivityOnly();
      showToast("success", `Demo device "${created.name}" added — its unique key is ready.`);
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Failed to add demo device");
    } finally {
      setAddingDemo(false);
    }
  };

  const handleToggleMcp = useCallback(
    async (enabled: boolean) => {
      setMcpControlBusy(true);
      try {
        await setMcpEnabled(enabled);
        await loadAll();
        void refreshActivityOnly();
        showToast(
          "success",
          enabled
            ? "MCP endpoint enabled — Claude can connect to /mcp again."
            : "MCP endpoint paused — Claude requests to /mcp will get HTTP 503 until resumed.",
        );
      } catch (error) {
        showToast("error", error instanceof Error ? error.message : "Failed to change MCP state");
      } finally {
        setMcpControlBusy(false);
      }
    },
    [loadAll, refreshActivityOnly, showToast],
  );

  const handleStartTunnel = useCallback(
    async (provider: string) => {
      setTunnelControlBusy(true);
      try {
        const result = await startTunnel(provider);
        await loadAll();
        void refreshActivityOnly();
        if (result.publicUrl) {
          showToast("success", `Public tunnel is live: ${result.publicUrl}`);
        } else if (result.lastError) {
          showToast("error", result.lastError);
        } else {
          showToast("success", "Tunnel SSH session is starting — waiting for its public URL…");
        }
      } catch (error) {
        showToast("error", error instanceof Error ? error.message : "Failed to start tunnel");
      } finally {
        setTunnelControlBusy(false);
      }
    },
    [loadAll, refreshActivityOnly, showToast],
  );

  const handleStopTunnel = useCallback(async () => {
    setTunnelControlBusy(true);
    try {
      await stopTunnel();
      await loadAll();
      void refreshActivityOnly();
      showToast("success", "Public tunnel stopped.");
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Failed to stop tunnel");
    } finally {
      setTunnelControlBusy(false);
    }
  }, [loadAll, refreshActivityOnly, showToast]);

  const handleTailscaleLogin = useCallback(async () => {
    setLoginControlBusy(true);
    try {
      const result = await startTailscaleLogin();
      await loadAll();
      if (result.authUrl) {
        showToast("success", "Tailscale sign-in link is ready — click it below to log in.");
      }
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Failed to start Tailscale login");
    } finally {
      setLoginControlBusy(false);
    }
  }, [loadAll, showToast]);

  const tailscale = status?.tailscale;
  const isTailscaleRunning = tailscale?.isRunning ?? false;
  const loginStatus = status?.tailscaleLogin;
  const tailscaleAuthUrl = loginStatus?.authUrl || tailscale?.authUrl || "";

  const counts = useMemo(
    () => ({
      all: devices.length,
      tailnet: devices.filter((d) => !d.isDemo).length,
      demo: devices.filter((d) => d.isDemo).length,
    }),
    [devices],
  );

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (filter === "tailnet" && d.isDemo) return false;
      if (filter === "demo" && !d.isDemo) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.primaryIp.toLowerCase().includes(q) ||
        d.dnsName.toLowerCase().includes(q) ||
        d.os.toLowerCase().includes(q)
      );
    });
  }, [devices, filter, search]);

  const LOGIN_CMD = "sudo tailscale up";

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.08),_transparent_55%),radial-gradient(ellipse_at_top_right,_rgba(56,189,248,0.06),_transparent_45%)]">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Top header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 shadow-[0_0_30px_-10px_rgba(16,185,129,0.6)]">
              <ShieldIcon className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Serza Tailnet Control</h1>
                <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Local control
                </span>
              </div>
              <p className="text-xs text-slate-400 sm:text-sm">
                Per-device keys and access restrictions for Claude over Tailscale MCP
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                backendError
                  ? "border-red-500/40 bg-red-500/10 text-red-300"
                  : status
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-slate-700 bg-slate-900 text-slate-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  backendError
                    ? "bg-red-400"
                    : status
                      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                      : "bg-amber-300 animate-pulse"
                }`}
              />
              {backendError ? "Backend offline" : status ? "Backend connected" : "Connecting…"}
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={autoRefresh}
              onClick={() => setAutoRefresh((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-700"
            >
              <span
                className={`h-2 w-2 rounded-full ${autoRefresh ? "bg-emerald-400" : "bg-slate-600"}`}
              />
              Auto-refresh
            </button>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60"
            >
              <RefreshIcon className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </header>

        {/* Backend unreachable banner */}
        {backendError && (
          <div className="mt-5 rounded-2xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200">
            <p className="font-semibold">Can&apos;t reach the Serza backend API</p>
            <p className="mt-1 text-xs text-red-200/85">{backendError}</p>
            <p className="mt-2 text-xs text-red-100/90">
              If using the single binary, open <code className="font-mono">http://127.0.0.1:5097/</code> directly. From a source checkout, run{" "}
              <code className="font-mono">dotnet run --project backend</code> (or <code className="font-mono">npm run dev</code> in <code className="font-mono">frontend/</code> for port 3000).
            </p>
          </div>
        )}

        {/* Status + Connector grid */}
        <div className="mt-5 space-y-4">
          {/* Tailscale status card */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/55 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-semibold text-white">Tailscale Tailnet</h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    isTailscaleRunning
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : tailscale?.backendState === "NeedsLogin"
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                        : "border-slate-600 bg-slate-800 text-slate-300"
                  }`}
                >
                  {tailscale?.backendState ?? "Checking…"}
                </span>
                {tailscale?.tailnetName && (
                  <span className="text-xs text-slate-400">
                    Tailnet: <span className="font-medium text-slate-200">{tailscale.tailnetName}</span>
                  </span>
                )}
                {tailscale?.magicDnsSuffix && (
                  <span className="font-mono text-xs text-slate-500">{tailscale.magicDnsSuffix}</span>
                )}
              </div>
              {isTailscaleRunning && tailscale?.selfName && (
                <span className="text-xs text-slate-400">
                  Local node: <span className="font-medium text-slate-200">{tailscale.selfName}</span>{" "}
                  {tailscale.selfIps.length > 0 && (
                    <code className="ml-1 font-mono text-emerald-200">({tailscale.selfIps[0]})</code>
                  )}
                </span>
              )}
            </div>

            {!isTailscaleRunning && !backendError && (
              <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4 text-xs leading-relaxed text-amber-100/90">
                <p className="font-semibold text-amber-200">
                  {tailscale?.backendState === "NeedsLogin"
                    ? "Tailscale is not logged in yet — demo devices are enabled so you can try everything now."
                    : tailscale?.backendState === "CliNotFound"
                      ? "Tailscale CLI was not found — demo devices are enabled for testing."
                      : "Tailscale tailnet is not connected — demo devices are available for testing."}
                </p>
                <p className="mt-1 text-slate-300">
                  Real devices appear here automatically once this PC joins the tailnet. Until then, the demo devices below have real persisted keys and follow the exact same key + restriction rules.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleTailscaleLogin()}
                    disabled={loginControlBusy || (loginStatus?.inProgress ?? false)}
                    className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {loginControlBusy
                      ? "Starting login…"
                      : loginStatus?.inProgress
                        ? "Waiting for browser sign-in…"
                        : "Connect Tailscale"}
                  </button>
                  {loginStatus?.inProgress && (
                    <span className="text-[11px] text-slate-300">
                      Keep this tab open — this page updates automatically once sign-in completes.
                    </span>
                  )}
                </div>

                {tailscaleAuthUrl && (
                  <div className="mt-3 rounded-xl border border-emerald-500/35 bg-emerald-950/25 p-3">
                    <p className="font-semibold text-emerald-200">
                      Your Tailscale login link is ready — open it in your browser to sign this machine into your tailnet:
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <a
                        href={tailscaleAuthUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        Open Tailscale sign-in page ↗
                      </a>
                      <button
                        type="button"
                        onClick={() => void authUrlCopy.copy(tailscaleAuthUrl)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                      >
                        {authUrlCopy.copied ? "Copied link" : "Copy link"}
                      </button>
                    </div>
                    <code className="mt-2 block break-all font-mono text-[11px] text-emerald-200/90">{tailscaleAuthUrl}</code>
                  </div>
                )}

                {loginStatus?.lastError && !isTailscaleRunning && (
                  <p className="mt-3 text-xs leading-relaxed text-amber-100">{loginStatus.lastError}</p>
                )}

                {loginStatus?.suggestedCommand && !isTailscaleRunning && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="rounded-lg border border-slate-700/80 bg-slate-950 px-3 py-1.5 font-mono text-xs text-emerald-200">
                      {loginStatus.suggestedCommand}
                    </code>
                    <button
                      type="button"
                      onClick={() => void sudoCmdCopy.copy(loginStatus.suggestedCommand ?? "")}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                    >
                      {sudoCmdCopy.copied ? "Copied" : "Copy command"}
                    </button>
                    <span className="text-[11px] text-slate-400">
                      Run it once in your own terminal (browsers can&apos;t prompt for sudo passwords), then click Connect Tailscale above.
                    </span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/70 pt-3 text-[11px] text-slate-400">
                  <span>Or use a terminal directly:</span>
                  <code className="rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1 font-mono text-xs text-emerald-200">
                    {LOGIN_CMD}
                  </code>
                  <button
                    type="button"
                    onClick={() => void loginCopy.copy(LOGIN_CMD)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    {loginCopy.copied ? "Copied" : "Copy"}
                  </button>
                  <span>Open the login URL it prints to finish sign-in.</span>
                </div>
              </div>
            )}

            {tailscale?.error && (
              <p className="mt-2 text-xs text-red-300/90">Tailscale status note: {tailscale.error}</p>
            )}
          </section>

          <ConnectorPanel
            mcp={status?.mcp}
            mcpEnabled={status?.mcpEnabled ?? true}
            tunnel={status?.tunnel}
            mcpBusy={mcpControlBusy}
            tunnelBusy={tunnelControlBusy}
            onToggleMcp={(enabled) => void handleToggleMcp(enabled)}
            onStartTunnel={(provider) => void handleStartTunnel(provider)}
            onStopTunnel={() => void handleStopTunnel()}
          />

          <ToolTesterPanel
            devices={devices}
            mcpEnabled={status?.mcpEnabled ?? true}
            onExecuted={() => void refreshActivityOnly()}
          />
        </div>

        {/* Main content */}
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <div>
            {/* Devices toolbar */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-1">
                {(
                  [
                    { key: "all", label: "All", count: counts.all },
                    { key: "tailnet", label: "Tailnet", count: counts.tailnet },
                    { key: "demo", label: "Demo", count: counts.demo },
                  ] as { key: DeviceFilter; label: string; count: number }[]
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilter(tab.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      filter === tab.key
                        ? "bg-slate-800 text-white shadow-sm"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {tab.label}{" "}
                    <span className={`ml-1 font-mono text-[11px] ${filter === tab.key ? "text-emerald-300" : "text-slate-500"}`}>
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, IP, OS…"
                  aria-label="Search devices"
                  className="w-44 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none sm:w-52"
                />
                <button
                  type="button"
                  onClick={() => setShowAddDemo((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Add demo device
                </button>
              </div>
            </div>

            {/* Add demo device form */}
            {showAddDemo && (
              <form
                onSubmit={(e) => void handleAddDemoSubmit(e)}
                className="mb-4 rounded-2xl border border-emerald-500/25 bg-emerald-950/10 p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Add a simulated tailnet device</h3>
                  <button
                    type="button"
                    onClick={() => setShowAddDemo(false)}
                    className="text-xs text-slate-400 hover:text-slate-200"
                  >
                    Cancel
                  </button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="block text-xs text-slate-300">
                    Name <span className="text-slate-500">(optional)</span>
                    <input
                      type="text"
                      value={demoName}
                      onChange={(e) => setDemoName(e.target.value)}
                      placeholder="e.g. office-pc"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/50 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs text-slate-300">
                    OS
                    <select
                      value={demoOs}
                      onChange={(e) => setDemoOs(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                    >
                      <option value="linux">linux</option>
                      <option value="macOS">macOS</option>
                      <option value="windows">windows</option>
                      <option value="android">android</option>
                      <option value="ios">ios</option>
                    </select>
                  </label>
                  <label className="flex items-end pb-2 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={demoOnline}
                        onChange={(e) => setDemoOnline(e.target.checked)}
                        className="h-3.5 w-3.5 accent-emerald-500"
                      />
                      Online initially
                    </span>
                  </label>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={addingDemo}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {addingDemo ? "Adding…" : "Create demo device"}
                  </button>
                </div>
              </form>
            )}

            {/* Device list */}
            {initialLoading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-56 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/40" />
                ))}
              </div>
            ) : filteredDevices.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-700/80 bg-slate-900/30 p-10 text-center">
                <p className="text-sm font-medium text-slate-200">
                  {devices.length === 0 ? "No devices to show yet" : "No devices match this filter"}
                </p>
                <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-400">
                  {devices.length === 0
                    ? "Log in to Tailscale to list real tailnet devices, or add a demo device to test keys and restrictions right away."
                    : "Try clearing your search or switching tabs."}
                </p>
                {devices.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter("all");
                      setShowAddDemo(true);
                    }}
                    className="mt-4 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    Add demo device
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredDevices.map((device) => (
                  <DeviceCard
                    key={device.id}
                    device={device}
                    busy={!!busyMap[device.id]}
                    onUpdate={handleUpdate}
                    onRotate={handleRotate}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            )}
          </div>

          <ActivityFeed entries={activity} />
        </div>

        <footer className="mt-8 border-t border-slate-800/70 pt-4 text-center text-[11px] leading-relaxed text-slate-500">
          Serza Agent · MCP on :5096/mcp (connector API key required) · Dashboard &amp; admin API on 127.0.0.1:5097 (loopback only, never exposed by tunnels)
          <br />
          Keys &amp; settings stored locally in <code className="font-mono">{status?.dataDirectory ?? "~/.config/SerzaAgent (or backend/data in repo)"}</code>
        </footer>
      </div>

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-md rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur ${
            toast.type === "success"
              ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
              : "border-red-500/50 bg-red-950/95 text-red-100"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
