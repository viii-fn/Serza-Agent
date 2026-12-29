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
import { SilkBackdrop } from "./SilkBackdrop";
import { PlusIcon, RefreshIcon } from "./Icons";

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
    <div className="flex min-h-screen flex-col bg-ink text-pearl">
      {/* Top navigation — Silky header pattern */}
      <header className="relative z-30 border-b border-white/10">
        <nav
          aria-label="Dashboard controls"
          className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-6 py-5 sm:px-8"
        >
          <a
            href="#top"
            aria-label="Serza Agent — back to top"
            className="inline-flex flex-col leading-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          >
            <span className="silver-text font-display text-3xl italic">serza</span>
            <span className="mt-1 font-sans text-[11px] tracking-wide text-mist">tailnet control</span>
          </a>

          <div className="hidden items-center gap-8 text-sm lg:flex">
            <a href="#tailnet" className="text-mist transition hover:text-pearl">
              Tailnet
            </a>
            <a href="#devices" className="text-mist transition hover:text-pearl">
              Devices
            </a>
            <a href="#test-bench" className="text-mist transition hover:text-pearl">
              Test as Claude
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <span
              className={`inline-flex items-center gap-2 border px-3 py-1.5 text-xs ${
                backendError
                  ? "border-white/40 bg-coal text-pearl"
                  : status
                    ? "border-white/20 bg-coal text-silver"
                    : "border-white/15 bg-coal text-mist"
              }`}
            >
              <span
                className={`h-2 w-2 ${
                  backendError
                    ? "hatch-bg border border-white/60"
                    : status
                      ? "bg-pearl shadow-[0_0_10px_rgba(255,255,255,0.8)]"
                      : "animate-pulse bg-silver/60"
                }`}
              />
              {backendError ? "Backend offline" : status ? "Backend connected" : "Connecting…"}
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={autoRefresh}
              onClick={() => setAutoRefresh((v) => !v)}
              className="inline-flex items-center gap-2.5 border border-white/15 bg-black px-3 py-1.5 text-xs text-silver transition hover:border-white/40"
            >
              <span
                className={`relative inline-block h-4 w-7 border ${
                  autoRefresh ? "border-pearl/60 bg-white/10" : "border-white/20 bg-black"
                }`}
              >
                <span
                  className={`absolute top-[2px] left-[3px] h-2.5 w-2.5 transition-all ${
                    autoRefresh ? "translate-x-[10px] bg-pearl" : "translate-x-0 bg-mist"
                  }`}
                />
              </span>
              Auto-refresh
            </button>

            <button type="button" onClick={handleManualRefresh} disabled={refreshing} className="btn-outline">
              <RefreshIcon className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </nav>
      </header>

      {/* Hero — Silky beam + silk ribbons */}
      <section id="top" className="relative isolate overflow-hidden">
        <SilkBackdrop />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-t from-black to-transparent" />

        <div className="relative z-10 mx-auto grid max-w-7xl gap-12 px-6 pt-16 pb-24 sm:px-8 sm:pt-24 sm:pb-28 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-4">
              <span className="border border-white/20 bg-coal px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.25em] text-silver">
                Local control
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-mist">
                Loopback :5097 · MCP :5096/mcp
              </span>
            </div>

            <h1 className="mt-7 font-display text-6xl leading-[0.95] text-pearl sm:text-8xl">
              <span className="silver-text hero-title italic">Serza</span> Tailnet Control
            </h1>

            <p className="mt-6 max-w-xl text-base leading-7 text-silver/90 sm:text-lg sm:leading-8">
              Per-device keys and access restrictions for Claude over Tailscale MCP. One key per device, enforced locally on every call.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-4">
              <a
                href="#devices"
                className="btn-silver px-6 py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                Manage device access
              </a>
              <a
                href="#tailnet"
                className="border border-white/30 px-6 py-3 text-sm text-pearl transition hover:border-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                Connector &amp; tunnel
              </a>
            </div>
          </div>

          {/* Editorial ledger of live state */}
          <dl className="border-t border-white/15 bg-black/40 backdrop-blur-[2px]">
            <div className="flex items-baseline justify-between gap-4 border-b border-white/10 py-3.5">
              <dt className="font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Tailscale</dt>
              <dd className="font-mono text-xs text-pearl">{tailscale?.backendState ?? "Checking…"}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-white/10 py-3.5">
              <dt className="font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Devices</dt>
              <dd className="font-mono text-xs text-pearl">
                {counts.all} <span className="text-mist">({counts.tailnet} tailnet · {counts.demo} demo)</span>
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-white/10 py-3.5">
              <dt className="font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Transport</dt>
              <dd className="font-mono text-xs text-pearl">
                {status ? ((status.mcpEnabled ?? true) ? "Active" : "Paused") : "—"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-white/10 py-3.5">
              <dt className="font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Tunnel</dt>
              <dd className="font-mono text-xs text-pearl">
                {status?.tunnel?.running ? "Running" : "Stopped"}
              </dd>
            </div>
          </dl>
        </div>
        <div className="silver-line relative z-10 opacity-60" />
      </section>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 sm:px-8">
        {/* Backend unreachable banner */}
        {backendError && (
          <div className="mt-10 border border-white/40 bg-coal">
            <div className="hatch-bg flex items-center gap-3 border-b border-white/20 px-5 py-2.5 font-mono text-xs uppercase tracking-[0.2em] text-pearl">
              <span className="inline-block bg-black px-1.5 py-0.5">Connection error</span>
            </div>
            <div className="px-5 py-5 text-sm text-silver sm:px-6">
              <p className="font-display text-2xl text-pearl">Can&apos;t reach the Serza backend API</p>
              <p className="mt-2 font-mono text-xs text-silver">{backendError}</p>
              <p className="mt-3 text-xs leading-relaxed text-mist">
                If using the single binary, open <code className="font-mono text-silver">http://127.0.0.1:5097/</code> directly. From a source checkout, run{" "}
                <code className="font-mono text-silver">dotnet run --project backend</code> (or <code className="font-mono text-silver">pnpm dev</code> in <code className="font-mono text-silver">frontend/</code> for port 3000).
              </p>
            </div>
          </div>
        )}

        {/* Section 1 — Tailnet & connector */}
        <section id="tailnet" className="scroll-mt-8 pt-16 sm:pt-24">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.25em] text-mist">01 — Connection</p>
              <h2 className="mt-3 font-display text-4xl leading-[1.05] text-pearl sm:text-5xl">
                Tailnet &amp; connector
              </h2>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-mist">
                Join your tailnet, open a supervised public tunnel for <code className="font-mono text-silver">:5096/mcp</code>, and copy the connector details into Claude.
              </p>
            </div>
            <span className="font-mono text-xs text-mist">UI + /api stay on 127.0.0.1:5097</span>
          </div>
          <div className="silver-line mt-8" />

          <div className="mt-10 space-y-10">
            {/* Tailscale status card — Silky figure chrome */}
            <section className="border border-white/10 bg-coal">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
                <div>
                  <h3 className="font-display text-2xl leading-tight text-pearl sm:text-3xl">Tailscale Tailnet</h3>
                  <p className="mt-1 text-xs text-mist">
                    {tailscale?.tailnetName ? (
                      <>
                        Tailnet: <span className="text-silver">{tailscale.tailnetName}</span>
                        {tailscale.magicDnsSuffix && <span className="ml-2 font-mono text-mist">· {tailscale.magicDnsSuffix}</span>}
                      </>
                    ) : (
                      "Tailscale daemon state on this machine"
                    )}
                  </p>
                </div>
                <span
                  className={`tag-silky ${
                    isTailscaleRunning
                      ? "border-white/35 text-pearl"
                      : tailscale?.backendState === "NeedsLogin"
                        ? "border-dashed border-white/35 text-silver"
                        : "text-mist"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 ${
                      isTailscaleRunning ? "bg-pearl shadow-[0_0_8px_rgba(255,255,255,0.8)]" : "bg-mist"
                    }`}
                  />
                  {tailscale?.backendState ?? "Checking…"}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-graphite/60 px-5 py-2 font-mono text-xs text-mist sm:px-6">
                <span>
                  Local node:{" "}
                  <span className="text-silver">
                    {isTailscaleRunning && tailscale?.selfName ? tailscale.selfName : "not connected"}
                  </span>
                  {isTailscaleRunning && tailscale?.selfIps && tailscale.selfIps.length > 0 && (
                    <span className="text-pearl"> ({tailscale.selfIps[0]})</span>
                  )}
                </span>
                <span>CLI · tailscaled</span>
              </div>

              <div className="px-5 py-5 sm:px-6 sm:py-6">
                {!isTailscaleRunning && !backendError && (
                  <div className="border-l-2 border-silver/60 pl-5">
                    <p className="font-display text-xl text-pearl sm:text-2xl">
                      {tailscale?.backendState === "NeedsLogin"
                        ? "Tailscale is not logged in yet — demo devices are enabled so you can try everything now."
                        : tailscale?.backendState === "CliNotFound"
                          ? "Tailscale CLI was not found — demo devices are enabled for testing."
                          : "Tailscale tailnet is not connected — demo devices are available for testing."}
                    </p>
                    <p className="mt-2 max-w-3xl text-sm leading-relaxed text-mist">
                      Real devices appear here automatically once this PC joins the tailnet. Until then, the demo devices below have real persisted keys and follow the exact same key + restriction rules.
                    </p>

                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleTailscaleLogin()}
                        disabled={loginControlBusy || (loginStatus?.inProgress ?? false)}
                        className="btn-silver px-5 py-2.5"
                      >
                        {loginControlBusy
                          ? "Starting login…"
                          : loginStatus?.inProgress
                            ? "Waiting for browser sign-in…"
                            : "Connect Tailscale"}
                      </button>
                      {loginStatus?.inProgress && (
                        <span className="text-xs text-mist">
                          Keep this tab open — this page updates automatically once sign-in completes.
                        </span>
                      )}
                    </div>

                    {tailscaleAuthUrl && (
                      <div className="mt-5 border border-white/20 bg-black p-4">
                        <p className="text-xs font-medium text-pearl">
                          Your Tailscale login link is ready — open it in your browser to sign this machine into your tailnet:
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-2.5">
                          <a
                            href={tailscaleAuthUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-silver"
                          >
                            Open Tailscale sign-in page ↗
                          </a>
                          <button
                            type="button"
                            onClick={() => void authUrlCopy.copy(tailscaleAuthUrl)}
                            className="btn-outline"
                          >
                            {authUrlCopy.copied ? "Copied link" : "Copy link"}
                          </button>
                        </div>
                        <code className="mt-3 block break-all font-mono text-xs text-silver">{tailscaleAuthUrl}</code>
                      </div>
                    )}

                    {loginStatus?.lastError && !isTailscaleRunning && (
                      <p className="mt-4 border-l border-white/30 pl-3 text-xs leading-relaxed text-silver">
                        {loginStatus.lastError}
                      </p>
                    )}

                    {loginStatus?.suggestedCommand && !isTailscaleRunning && (
                      <div className="mt-5 flex flex-wrap items-center gap-3">
                        <code className="border border-white/15 bg-black px-3 py-2 font-mono text-xs text-pearl">
                          {loginStatus.suggestedCommand}
                        </code>
                        <button
                          type="button"
                          onClick={() => void sudoCmdCopy.copy(loginStatus.suggestedCommand ?? "")}
                          className="btn-outline"
                        >
                          {sudoCmdCopy.copied ? "Copied" : "Copy command"}
                        </button>
                        <span className="max-w-md text-xs text-mist">
                          Run it once in your own terminal (browsers can&apos;t prompt for sudo passwords), then click Connect Tailscale above.
                        </span>
                      </div>
                    )}

                    <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-4 text-xs text-mist">
                      <span>Or use a terminal directly:</span>
                      <code className="border border-white/15 bg-black px-2.5 py-1.5 font-mono text-xs text-pearl">
                        {LOGIN_CMD}
                      </code>
                      <button
                        type="button"
                        onClick={() => void loginCopy.copy(LOGIN_CMD)}
                        className="btn-outline"
                      >
                        {loginCopy.copied ? "Copied" : "Copy"}
                      </button>
                      <span>Open the login URL it prints to finish sign-in.</span>
                    </div>
                  </div>
                )}

                {isTailscaleRunning && (
                  <p className="text-sm text-mist">
                    Connected to your tailnet. Real devices and their current access levels are listed in{" "}
                    <a href="#devices" className="text-pearl underline decoration-white/30 underline-offset-4 hover:decoration-white">
                      Devices &amp; keys
                    </a>{" "}
                    below.
                  </p>
                )}

                {tailscale?.error && (
                  <p className="mt-3 text-xs text-silver">Tailscale status note: {tailscale.error}</p>
                )}
              </div>
            </section>

            <div id="connector" className="scroll-mt-8">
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
            </div>
          </div>
        </section>

        {/* Section 2 — Devices & activity */}
        <section id="devices" className="scroll-mt-8 pt-20 sm:pt-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.25em] text-mist">02 — Policy</p>
              <h2 className="mt-3 font-display text-4xl leading-[1.05] text-pearl sm:text-5xl">
                Devices &amp; keys
              </h2>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-mist">
                Choose what Claude may do on each machine and whether its unique key is required. Changes apply immediately.
              </p>
            </div>
          </div>
          <div className="silver-line mt-8" />

          <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
            <div>
              {/* Devices toolbar */}
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center border border-white/15 bg-black p-0.5" role="group" aria-label="Filter devices">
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
                      aria-pressed={filter === tab.key}
                      className={`px-3.5 py-1.5 text-xs transition ${
                        filter === tab.key
                          ? "bg-white/10 font-medium text-pearl shadow-[inset_0_0_0_1px_rgba(255,255,255,0.2)]"
                          : "text-mist hover:text-pearl"
                      }`}
                    >
                      {tab.label}{" "}
                      <span className={`ml-1 font-mono text-[11px] ${filter === tab.key ? "text-pearl" : "text-mist/70"}`}>
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, IP, OS…"
                    aria-label="Search devices"
                    className="input-silky w-44 sm:w-56"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddDemo((v) => !v)}
                    aria-expanded={showAddDemo}
                    className="btn-outline"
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
                  className="silver-edge mb-6"
                >
                  <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                    <h3 className="font-display text-2xl leading-tight text-pearl">Add a simulated tailnet device</h3>
                    <button type="button" onClick={() => setShowAddDemo(false)} className="btn-ghost">
                      Cancel
                    </button>
                  </div>
                  <div className="p-5">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <label className="block text-xs text-silver">
                        Name <span className="text-mist">(optional)</span>
                        <input
                          type="text"
                          value={demoName}
                          onChange={(e) => setDemoName(e.target.value)}
                          placeholder="e.g. office-pc"
                          className="input-silky mt-2 w-full"
                        />
                      </label>
                      <label className="block text-xs text-silver">
                        OS
                        <select
                          value={demoOs}
                          onChange={(e) => setDemoOs(e.target.value)}
                          className="input-silky mt-2 w-full"
                        >
                          <option value="linux">linux</option>
                          <option value="macOS">macOS</option>
                          <option value="windows">windows</option>
                          <option value="android">android</option>
                          <option value="ios">ios</option>
                        </select>
                      </label>
                      <label className="flex items-end pb-2 text-xs text-silver">
                        <span className="inline-flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={demoOnline}
                            onChange={(e) => setDemoOnline(e.target.checked)}
                            className="h-3.5 w-3.5 accent-white"
                          />
                          Online initially
                        </span>
                      </label>
                    </div>
                    <div className="mt-5 flex justify-end">
                      <button type="submit" disabled={addingDemo} className="btn-silver px-5">
                        {addingDemo ? "Adding…" : "Create demo device"}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Device list */}
              {initialLoading ? (
                <div className="space-y-4">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-64 animate-pulse border border-white/10 bg-coal" />
                  ))}
                </div>
              ) : filteredDevices.length === 0 ? (
                <div className="border border-dashed border-white/20 bg-coal px-6 py-14 text-center">
                  <p className="font-display text-3xl text-pearl">
                    {devices.length === 0 ? "No devices to show yet" : "No devices match this filter"}
                  </p>
                  <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-mist">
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
                      className="btn-silver mt-6 px-5 py-2.5"
                    >
                      Add demo device
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-8">
                  {filteredDevices.map((device, index) => (
                    <div key={device.id} className="grid gap-3 sm:grid-cols-[2.25rem_minmax(0,1fr)] sm:gap-4">
                      <span className="silver-text hidden font-display text-3xl italic sm:block" aria-hidden="true">
                        {index + 1}
                      </span>
                      <DeviceCard
                        device={device}
                        busy={!!busyMap[device.id]}
                        onUpdate={handleUpdate}
                        onRotate={handleRotate}
                        onDelete={handleDelete}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <ActivityFeed entries={activity} />
          </div>
        </section>

        {/* Section 3 — Test as Claude */}
        <section id="test-bench" className="scroll-mt-8 pt-20 sm:pt-28">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-mist">03 — Verify</p>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-mist">
              Invoke the real MCP tool pipeline from this browser and inspect the exact JSON Claude receives.
            </p>
          </div>
          <div className="mt-10">
            <ToolTesterPanel
              devices={devices}
              mcpEnabled={status?.mcpEnabled ?? true}
              onExecuted={() => void refreshActivityOnly()}
            />
          </div>
        </section>
      </main>

      {/* Footer — exact Silky footer structure */}
      <footer className="mt-28">
        <div className="silver-line" />
        <div className="mx-auto grid max-w-7xl gap-10 px-6 py-14 sm:grid-cols-[1fr_auto] sm:items-end sm:px-8">
          <div>
            <span className="inline-flex flex-col leading-none">
              <span className="silver-text font-display text-6xl italic">serza</span>
              <span className="mt-2 font-sans text-base tracking-wide text-mist">tailnet control</span>
            </span>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-mist">
              Per-device keys and access restrictions for Claude over Tailscale MCP. One self-contained local binary.
            </p>
          </div>
          <ul className="flex flex-wrap gap-8 text-sm text-mist">
            <li>
              <a href="#tailnet" className="transition hover:text-pearl">Tailnet</a>
            </li>
            <li>
              <a href="#devices" className="transition hover:text-pearl">Devices</a>
            </li>
            <li>
              <a href="#test-bench" className="transition hover:text-pearl">Test bench</a>
            </li>
          </ul>
        </div>
        <div className="border-t border-white/10">
          <p className="mx-auto max-w-7xl px-6 py-6 text-xs leading-relaxed text-mist sm:px-8">
            Serza Agent · MCP on :5096/mcp (connector API key required) · Dashboard &amp; admin API on 127.0.0.1:5097 (loopback only, never exposed by tunnels)
            <br />
            <span className="mt-1 inline-block">
              Keys &amp; settings stored locally in <code className="font-mono text-silver">{status?.dataDirectory ?? "~/.config/SerzaAgent (or backend/data in repo)"}</code>
            </span>
          </p>
        </div>
      </footer>

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 bottom-5 z-50 max-w-md border bg-coal p-4 text-xs leading-relaxed shadow-[0_20px_60px_rgba(0,0,0,0.85)] ${
            toast.type === "success"
              ? "border-white/35 text-pearl"
              : "border-white/60 text-pearl"
          }`}
        >
          <div className="silver-line mb-3" />
          <div className="flex items-start gap-2.5">
            <span className="font-mono text-[10px] tracking-widest text-mist uppercase">
              {toast.type === "success" ? "OK" : "ERR"}
            </span>
            <span>{toast.text}</span>
          </div>
        </div>
      )}
    </div>
  );
}
