"use client";

import { useState } from "react";
import type { Device, TestToolName, TestToolRequest, TestToolResponse } from "@/lib/types";
import { runTestTool } from "@/lib/api";
import { PlayIcon, TerminalIcon } from "./Icons";

interface ToolTesterPanelProps {
  devices: Device[];
  mcpEnabled: boolean;
  onExecuted?: () => void;
}

const TOOLS: { value: TestToolName; label: string; hint: string }[] = [
  { value: "ping", label: "ping", hint: "Connectivity check — returns 'pong'. Always allowed (requires no device key)." },
  { value: "list_tailnet_devices", label: "list_tailnet_devices", hint: "Lists devices and their policies. Never includes device keys." },
  { value: "ping_tailnet_device", label: "ping_tailnet_device", hint: "Allowed on Restricted and Full devices. Needs deviceKey when requireKey is on." },
  { value: "run_command_on_device", label: "run_command_on_device", hint: "Allowed only on Full devices (plus deviceKey when required). Simulated on demo devices." },
];

export function ToolTesterPanel({ devices, mcpEnabled, onExecuted }: ToolTesterPanelProps) {
  const [tool, setTool] = useState<TestToolName>("list_tailnet_devices");
  const [device, setDevice] = useState("");
  const [deviceKey, setDeviceKey] = useState("");
  const [command, setCommand] = useState("whoami");
  const [sshUser, setSshUser] = useState("");
  const [useSystemSsh, setUseSystemSsh] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState("");
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState<TestToolResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const defaultDevice = devices.find((d) => d.isDemo && d.online)?.name ?? devices[0]?.name ?? "";
  const effectiveDevice = device || defaultDevice;
  const deviceInfo = devices.find((d) => d.name.toLowerCase() === effectiveDevice.toLowerCase());
  const toolHint = TOOLS.find((t) => t.value === tool)?.hint ?? "";

  const applyPreset = (nextTool: TestToolName, nextDeviceKey?: string) => {
    setTool(nextTool);
    if (nextDeviceKey !== undefined) setDeviceKey(nextDeviceKey);
    setResponse(null);
    setError(null);
  };

  const handleRun = async (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (running) return;
    setRunning(true);
    setError(null);

    const payload: TestToolRequest = { tool };
    if (tool === "ping_tailnet_device" || tool === "run_command_on_device") {
      payload.device = effectiveDevice.trim();
      if (deviceKey.trim()) payload.deviceKey = deviceKey.trim();
      const parsedTimeout = Number.parseInt(timeoutSeconds, 10);
      if (!Number.isNaN(parsedTimeout) && parsedTimeout > 0) payload.timeoutSeconds = parsedTimeout;
    }
    if (tool === "run_command_on_device") {
      payload.command = command;
      if (sshUser.trim()) payload.sshUser = sshUser.trim();
      payload.useSystemSsh = useSystemSsh;
    }

    try {
      const res = await runTestTool(payload);
      setResponse(res);
      onExecuted?.();
    } catch (err) {
      setResponse(null);
      setError(err instanceof Error ? err.message : "Tool test failed");
    } finally {
      setRunning(false);
    }
  };

  const resultObj = (response?.result ?? null) as Record<string, unknown> | null;
  const verdict = (() => {
    if (!response) return null;
    if (response.tool === "ping") {
      return { text: "Reachable (pong)", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" };
    }
    if (response.tool === "list_tailnet_devices") {
      return { text: "Listed (no keys exposed)", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" };
    }
    if (resultObj && resultObj.allowed === false) {
      return { text: "Denied by policy / key (allowed: false)", className: "border-red-500/40 bg-red-500/10 text-red-200" };
    }
    if (resultObj && resultObj.ok === false) {
      return { text: "Allowed, but device unreachable / command failed", className: "border-amber-500/40 bg-amber-500/10 text-amber-200" };
    }
    return { text: "Allowed & succeeded", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" };
  })();

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/55 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
            <PlayIcon className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Test as Claude</h2>
            <p className="text-xs text-slate-400">
              Runs the exact same MCP tool code Claude calls — same access levels and device key checks, tagged{" "}
              <code className="font-mono text-violet-300">ui-test</code> in Live Activity.
            </p>
          </div>
        </div>
        <span
          className={`rounded-full border px-2.5 py-1 text-[11px] ${
            mcpEnabled
              ? "border-slate-700 bg-slate-950/60 text-slate-400"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          {mcpEnabled ? "MCP transport: on" : "MCP transport: paused (local test still runs)"}
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <form onSubmit={(e) => void handleRun(e)} className="space-y-3">
          {/* Presets */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset("list_tailnet_devices")}
              className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:text-white"
            >
              List devices
            </button>
            <button
              type="button"
              onClick={() => applyPreset("ping_tailnet_device", "")}
              className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:text-white"
            >
              Ping (empty key)
            </button>
            <button
              type="button"
              onClick={() => applyPreset("ping_tailnet_device", deviceInfo?.key ?? "")}
              className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:text-white"
            >
              Ping with real key
            </button>
            <button
              type="button"
              onClick={() => {
                applyPreset("run_command_on_device", deviceInfo?.key ?? "");
                setCommand("whoami");
              }}
              className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:text-white"
            >
              Run whoami (with key)
            </button>
          </div>

          <label className="block text-xs text-slate-300">
            Tool
            <select
              value={tool}
              onChange={(e) => {
                setTool(e.target.value as TestToolName);
                setResponse(null);
                setError(null);
              }}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-violet-500/50 focus:outline-none"
            >
              {TOOLS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-slate-500">{toolHint}</span>
          </label>

          {(tool === "ping_tailnet_device" || tool === "run_command_on_device") && (
            <>
              <label className="block text-xs text-slate-300">
                Target device
                <select
                  value={effectiveDevice}
                  onChange={(e) => setDevice(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-violet-500/50 focus:outline-none"
                >
                  {effectiveDevice && !devices.some((d) => d.name === effectiveDevice) && (
                    <option value={effectiveDevice}>{effectiveDevice}</option>
                  )}
                  {devices.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name} ({d.accessLevel}{d.isDemo ? ", demo" : ""}{d.online ? "" : ", offline"})
                    </option>
                  ))}
                </select>
              </label>

              {deviceInfo && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-400">
                  <span>Policy for {deviceInfo.name}:</span>
                  <span className={`font-semibold ${
                    deviceInfo.accessLevel === "Full"
                      ? "text-emerald-300"
                      : deviceInfo.accessLevel === "Restricted"
                        ? "text-amber-300"
                        : "text-red-300"
                  }`}
                  >
                    {deviceInfo.accessLevel}
                  </span>
                  <span>·</span>
                  <span>{deviceInfo.requireKey ? `key required (…${deviceInfo.keyHint})` : "no key required"}</span>
                  <span>·</span>
                  <span className={deviceInfo.online ? "text-emerald-300/80" : "text-slate-500"}>
                    {deviceInfo.online ? "online" : "offline"}
                  </span>
                </div>
              )}

              <label className="block text-xs text-slate-300">
                deviceKey <span className="text-slate-500">(leave empty to test missing-key behavior)</span>
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    type="text"
                    value={deviceKey}
                    onChange={(e) => setDeviceKey(e.target.value)}
                    placeholder={deviceInfo ? `srza_… (key ending ${deviceInfo.keyHint})` : "srza_..."}
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-violet-500/50 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!deviceInfo?.key}
                    onClick={() => setDeviceKey(deviceInfo?.key ?? "")}
                    className="shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    Use key
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceKey("")}
                    className="shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    Clear
                  </button>
                </div>
              </label>
            </>
          )}

          {tool === "run_command_on_device" && (
            <label className="block text-xs text-slate-300">
              Command
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="whoami"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-violet-500/50 focus:outline-none"
              />
            </label>
          )}

          {(tool === "ping_tailnet_device" || tool === "run_command_on_device") && (
            <details className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs text-slate-400">
              <summary className="cursor-pointer select-none">Advanced options</summary>
              <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                <label className="block text-[11px] text-slate-300">
                  Timeout (seconds)
                  <input
                    type="number"
                    min={tool === "ping_tailnet_device" ? 3 : 5}
                    max={tool === "ping_tailnet_device" ? 30 : 60}
                    value={timeoutSeconds}
                    onChange={(e) => setTimeoutSeconds(e.target.value)}
                    placeholder={tool === "ping_tailnet_device" ? "10 (3-30)" : "20 (5-60)"}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
                  />
                </label>
                {tool === "run_command_on_device" && (
                  <label className="block text-[11px] text-slate-300">
                    SSH user (optional)
                    <input
                      type="text"
                      value={sshUser}
                      onChange={(e) => setSshUser(e.target.value)}
                      placeholder="default"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
                    />
                  </label>
                )}
              </div>
              {tool === "run_command_on_device" && (
                <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={useSystemSsh}
                    onChange={(e) => setUseSystemSsh(e.target.checked)}
                    className="h-3.5 w-3.5 accent-violet-500"
                  />
                  Use system ssh instead of tailscale ssh
                </label>
              )}
            </details>
          )}

          <button
            type="submit"
            disabled={running}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-400 disabled:opacity-60"
          >
            <PlayIcon className="h-3.5 w-3.5" />
            {running ? "Running tool…" : `Run ${tool}`}
          </button>
        </form>

        <div className="flex min-h-[280px] flex-col rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <TerminalIcon className="h-3.5 w-3.5 text-violet-300" />
              <span className="font-mono">{response ? response.tool : "Tool output"}</span>
            </div>
            {verdict && (
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${verdict.className}`}>
                  {verdict.text}
                </span>
                <span className="font-mono text-[11px] text-slate-500">{response?.durationMs} ms</span>
              </div>
            )}
          </div>

          <div className="mt-2.5 flex-1 overflow-auto">
            {error ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">{error}</div>
            ) : response ? (
              <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-emerald-100/90">
                {JSON.stringify(response.result, null, 2)}
              </pre>
            ) : (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center text-xs text-slate-500">
                <p className="font-medium text-slate-300">No tool run yet</p>
                <p className="mt-1.5 max-w-sm leading-relaxed">
                  Pick a preset or click <strong>Run {tool}</strong> to see the exact JSON Claude receives — then check the
                  Live Activity feed for the <code className="font-mono text-violet-300">ui-test</code> decision entry.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
