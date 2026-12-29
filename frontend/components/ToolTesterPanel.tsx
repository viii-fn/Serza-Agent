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
      return { text: "Reachable (pong)", className: "border-white/35 bg-coal text-pearl" };
    }
    if (response.tool === "list_tailnet_devices") {
      return { text: "Listed (no keys exposed)", className: "border-white/35 bg-coal text-pearl" };
    }
    if (resultObj && resultObj.allowed === false) {
      return { text: "Denied by policy / key (allowed: false)", className: "hatch-bg border-white/50 bg-black text-pearl" };
    }
    if (resultObj && resultObj.ok === false) {
      return { text: "Allowed, but device unreachable / command failed", className: "border-dashed border-white/35 bg-black text-silver" };
    }
    return { text: "Allowed & succeeded", className: "silver-fill" };
  })();

  return (
    <section className="silver-edge">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
        <div>
          <h2 className="font-display text-3xl leading-tight text-pearl">Test as Claude</h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-mist sm:text-sm">
            Runs the exact same MCP tool code Claude calls — same access levels and device key checks, tagged{" "}
            <code className="font-mono text-silver">ui-test</code> in Live Activity.
          </p>
        </div>
        <span
          className={`tag-silky ${
            mcpEnabled
              ? "text-mist"
              : "border-dashed border-white/30 text-silver"
          }`}
        >
          {mcpEnabled ? "MCP transport: on" : "MCP transport: paused (local test still runs)"}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-graphite/60 px-5 py-2 font-mono text-xs text-mist sm:px-6">
        <span>POST /api/test/tool</span>
        <span>source: ui-test</span>
      </div>

      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <form onSubmit={(e) => void handleRun(e)} className="space-y-4">
          {/* Presets */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset("list_tailnet_devices")}
              className="btn-outline px-2.5 py-1 text-[11px]"
            >
              List devices
            </button>
            <button
              type="button"
              onClick={() => applyPreset("ping_tailnet_device", "")}
              className="btn-outline px-2.5 py-1 text-[11px]"
            >
              Ping (empty key)
            </button>
            <button
              type="button"
              onClick={() => applyPreset("ping_tailnet_device", deviceInfo?.key ?? "")}
              className="btn-outline px-2.5 py-1 text-[11px]"
            >
              Ping with real key
            </button>
            <button
              type="button"
              onClick={() => {
                applyPreset("run_command_on_device", deviceInfo?.key ?? "");
                setCommand("whoami");
              }}
              className="btn-outline px-2.5 py-1 text-[11px]"
            >
              Run whoami (with key)
            </button>
          </div>

          <label className="block text-xs text-silver">
            Tool
            <select
              value={tool}
              onChange={(e) => {
                setTool(e.target.value as TestToolName);
                setResponse(null);
                setError(null);
              }}
              className="input-silky mt-2 w-full font-mono"
            >
              {TOOLS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="mt-2 block text-[11px] leading-relaxed text-mist">{toolHint}</span>
          </label>

          {(tool === "ping_tailnet_device" || tool === "run_command_on_device") && (
            <>
              <label className="block text-xs text-silver">
                Target device
                <select
                  value={effectiveDevice}
                  onChange={(e) => setDevice(e.target.value)}
                  className="input-silky mt-2 w-full"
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
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border border-white/10 bg-black px-3 py-2 font-mono text-[11px] text-mist">
                  <span>Policy for {deviceInfo.name}:</span>
                  <span className="font-semibold text-pearl">
                    {deviceInfo.accessLevel}
                  </span>
                  <span>·</span>
                  <span>{deviceInfo.requireKey ? `key required (…${deviceInfo.keyHint})` : "no key required"}</span>
                  <span>·</span>
                  <span className={deviceInfo.online ? "text-silver" : "text-mist"}>
                    {deviceInfo.online ? "online" : "offline"}
                  </span>
                </div>
              )}

              <label className="block text-xs text-silver">
                deviceKey <span className="text-mist">(leave empty to test missing-key behavior)</span>
                <div className="mt-2 flex gap-1.5">
                  <input
                    type="text"
                    value={deviceKey}
                    onChange={(e) => setDeviceKey(e.target.value)}
                    placeholder={deviceInfo ? `srza_… (key ending ${deviceInfo.keyHint})` : "srza_..."}
                    className="input-silky min-w-0 flex-1 font-mono"
                  />
                  <button
                    type="button"
                    disabled={!deviceInfo?.key}
                    onClick={() => setDeviceKey(deviceInfo?.key ?? "")}
                    className="btn-outline shrink-0 px-2.5 text-[11px]"
                  >
                    Use key
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceKey("")}
                    className="btn-outline shrink-0 px-2.5 text-[11px]"
                  >
                    Clear
                  </button>
                </div>
              </label>
            </>
          )}

          {tool === "run_command_on_device" && (
            <label className="block text-xs text-silver">
              Command
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="whoami"
                className="input-silky mt-2 w-full font-mono"
              />
            </label>
          )}

          {(tool === "ping_tailnet_device" || tool === "run_command_on_device") && (
            <details className="border border-white/10 bg-black px-3.5 py-2.5 text-xs text-mist">
              <summary className="cursor-pointer select-none text-silver">Advanced options</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-[11px] text-silver">
                  Timeout (seconds)
                  <input
                    type="number"
                    min={tool === "ping_tailnet_device" ? 3 : 5}
                    max={tool === "ping_tailnet_device" ? 30 : 60}
                    value={timeoutSeconds}
                    onChange={(e) => setTimeoutSeconds(e.target.value)}
                    placeholder={tool === "ping_tailnet_device" ? "10 (3-30)" : "20 (5-60)"}
                    className="input-silky mt-1.5 w-full font-mono"
                  />
                </label>
                {tool === "run_command_on_device" && (
                  <label className="block text-[11px] text-silver">
                    SSH user (optional)
                    <input
                      type="text"
                      value={sshUser}
                      onChange={(e) => setSshUser(e.target.value)}
                      placeholder="default"
                      className="input-silky mt-1.5 w-full font-mono"
                    />
                  </label>
                )}
              </div>
              {tool === "run_command_on_device" && (
                <label className="mt-3 flex items-center gap-2.5 text-[11px] text-silver">
                  <input
                    type="checkbox"
                    checked={useSystemSsh}
                    onChange={(e) => setUseSystemSsh(e.target.checked)}
                    className="h-3.5 w-3.5 accent-white"
                  />
                  Use system ssh instead of tailscale ssh
                </label>
              )}
            </details>
          )}

          <button type="submit" disabled={running} className="btn-silver w-full py-3 text-sm">
            <PlayIcon className="h-3.5 w-3.5" />
            {running ? "Running tool…" : `Run ${tool}`}
          </button>
        </form>

        <div className="flex min-h-[300px] flex-col border border-white/15 bg-black">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-graphite/60 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-mist">
              <TerminalIcon className="h-3.5 w-3.5 text-silver" />
              <span className="font-mono">{response ? response.tool : "Tool output"}</span>
            </div>
            {verdict && (
              <div className="flex flex-wrap items-center gap-3">
                <span className={`border px-2.5 py-1 font-sans text-[11px] font-medium ${verdict.className}`}>
                  {verdict.text}
                </span>
                <span className="font-mono text-[11px] text-mist">{response?.durationMs} ms</span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-auto p-5">
            {error ? (
              <div className="border border-white/40 border-l-2 border-l-pearl bg-coal p-4 text-xs leading-relaxed text-pearl">
                {error}
              </div>
            ) : response ? (
              <pre className="font-mono text-[13px] leading-6 whitespace-pre-wrap break-words text-pearl/90">
                {JSON.stringify(response.result, null, 2)}
              </pre>
            ) : (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                <p className="font-display text-2xl text-silver">No tool run yet</p>
                <p className="mt-2 max-w-sm text-xs leading-relaxed text-mist">
                  Pick a preset or click <strong>Run {tool}</strong> to see the exact JSON Claude receives — then check the
                  Live Activity feed for the <code className="font-mono text-silver">ui-test</code> decision entry.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
