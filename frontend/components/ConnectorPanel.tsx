"use client";

import { useState } from "react";
import type { McpStatus, TunnelStatus } from "@/lib/types";
import { useCopy } from "@/lib/useCopy";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  TerminalIcon,
} from "./Icons";

interface ConnectorPanelProps {
  mcp?: McpStatus;
  mcpEnabled?: boolean;
  tunnel?: TunnelStatus;
  mcpBusy?: boolean;
  tunnelBusy?: boolean;
  onToggleMcp?: (enabled: boolean) => void;
  onStartTunnel?: (provider: string) => void;
  onStopTunnel?: () => void;
}

const TUNNEL_CMD = "ssh -T -o StrictHostKeyChecking=accept-new -R 80:localhost:5096 nokey@localhost.run";

export function ConnectorPanel({
  mcp,
  mcpEnabled = true,
  tunnel,
  mcpBusy = false,
  tunnelBusy = false,
  onToggleMcp,
  onStartTunnel,
  onStopTunnel,
}: ConnectorPanelProps) {
  const [revealed, setRevealed] = useState(false);
  const [openGuide, setOpenGuide] = useState(true);
  const [provider, setProvider] = useState("localhost.run");
  const [showLogs, setShowLogs] = useState(false);
  const urlCopy = useCopy();
  const publicUrlCopy = useCopy();
  const keyCopy = useCopy();
  const bearerCopy = useCopy();
  const cmdCopy = useCopy();

  const mcpUrl = mcp?.localUrl ?? "http://localhost:5096/mcp";
  const apiKey = mcp?.apiKey ?? "";
  const maskedKey = apiKey ? `${apiKey.slice(0, 4)}${"•".repeat(18)}${apiKey.slice(-4)}` : "—";
  const tunnelRunning = tunnel?.running ?? false;
  const tunnelPublicBase = tunnel?.publicUrl ?? null;
  const claudeUrl = tunnelPublicBase ? `${tunnelPublicBase.replace(/\/+$/, "")}/mcp` : null;
  const recentLogs = (tunnel?.recentLogs ?? []).slice(-8);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/55 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <TerminalIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Claude MCP Connector</h2>
            <p className="text-xs text-slate-400">MCP server endpoint, public tunnel, and connector key for Claude.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={mcpEnabled}
            disabled={mcpBusy}
            onClick={() => onToggleMcp?.(!mcpEnabled)}
            title={mcpEnabled ? "Pause /mcp for Claude (returns 503 while paused)" : "Resume /mcp so Claude can connect"}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-60 ${
              mcpEnabled
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15"
                : "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15"
            }`}
          >
            <span className={`relative h-4 w-7 rounded-full transition ${mcpEnabled ? "bg-emerald-500" : "bg-slate-700"}`}>
              <span
                className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${mcpEnabled ? "left-3.5" : "left-0.5"}`}
              />
            </span>
            {mcpEnabled ? "MCP on" : "MCP paused"}
          </button>

          <button
            type="button"
            onClick={() => setOpenGuide((v) => !v)}
            aria-expanded={openGuide}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
          >
            {openGuide ? "Hide setup guide" : "Show setup guide"}
            <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${openGuide ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      {!mcpEnabled && (
        <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3.5 py-2.5 text-xs text-amber-200">
          The MCP endpoint is <strong>paused</strong> from this dashboard. Claude&apos;s calls to <code className="font-mono">/mcp</code> get{" "}
          <code className="font-mono">503 mcp_paused</code> until you switch MCP back on (the local dashboard keeps working).
        </div>
      )}

      {/* Public tunnel control */}
      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Public tunnel</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                tunnelRunning
                  ? tunnelPublicBase
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-slate-700 bg-slate-900 text-slate-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  tunnelRunning ? (tunnelPublicBase ? "bg-emerald-400" : "bg-amber-300 animate-pulse") : "bg-slate-600"
                }`}
              />
              {tunnelRunning ? (tunnelPublicBase ? `Running · ${tunnel?.provider}` : "Connecting…") : "Stopped"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={provider}
              disabled={tunnelRunning || tunnelBusy}
              onChange={(e) => setProvider(e.target.value)}
              aria-label="Tunnel provider"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500/50 focus:outline-none disabled:opacity-50"
            >
              <option value="localhost.run">localhost.run (free, no account)</option>
              <option value="pinggy">Pinggy (60-min limit)</option>
            </select>

            {tunnelRunning ? (
              <button
                type="button"
                onClick={() => onStopTunnel?.()}
                disabled={tunnelBusy}
                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-1.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/20 disabled:opacity-60"
              >
                {tunnelBusy ? "Stopping…" : "Stop tunnel"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartTunnel?.(provider)}
                disabled={tunnelBusy}
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                {tunnelBusy ? "Starting tunnel…" : "Start public tunnel"}
              </button>
            )}
          </div>
        </div>

        {tunnelBusy && !tunnelRunning && (
          <p className="mt-2.5 text-xs text-slate-400">
            Connecting SSH to {provider} — first connection can take up to ~20 seconds to print its URL…
          </p>
        )}

        {tunnelPublicBase && (
          <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3">
            <p className="text-[11px] font-medium text-emerald-200/90">Public URL for Claude custom connector</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <code className="break-all font-mono text-xs font-semibold text-emerald-200">{claudeUrl}</code>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void publicUrlCopy.copy(claudeUrl ?? "")}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                >
                  {publicUrlCopy.copied ? <CheckIcon className="h-3 w-3" /> : <CopyIcon className="h-3 w-3" />}
                  {publicUrlCopy.copied ? "Copied" : "Copy URL"}
                </button>
                <button
                  type="button"
                  disabled={!apiKey}
                  onClick={() => void keyCopy.copy(apiKey)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  {keyCopy.copied ? "Key copied" : "Copy key"}
                </button>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Paste this exact URL into Claude with <strong>API key</strong> sign-in. Free tunnel subdomains change when a tunnel restarts — re-paste if you restart it.
              {tunnel?.provider === "pinggy" && " Pinggy free tunnels expire after 60 minutes and show a browser splash page on plain HTTP GETs."}
            </p>
          </div>
        )}

        {tunnel?.lastError && !tunnelRunning && (
          <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-950/20 p-2.5 text-xs text-amber-200/90">
            {tunnel.lastError}
          </div>
        )}

        {recentLogs.length > 0 && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => setShowLogs((v) => !v)}
              className="text-[11px] text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline"
            >
              {showLogs ? "Hide tunnel logs" : `Show tunnel logs (${tunnel?.recentLogs.length ?? 0})`}
            </button>
            {showLogs && (
              <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[10px] leading-relaxed text-slate-400">
                {recentLogs.join("\n")}
              </pre>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Local MCP endpoint</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <code className="break-all font-mono text-xs text-sky-200">{mcpUrl}</code>
            <button
              type="button"
              onClick={() => void urlCopy.copy(mcpUrl)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              {urlCopy.copied ? <CheckIcon className="h-3 w-3 text-emerald-400" /> : <CopyIcon className="h-3 w-3" />}
              {urlCopy.copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Connector API key</p>
            {mcp?.isEphemeralKey && (
              <span className="text-[10px] text-amber-300/80" title="Generated for this backend session only. Set MCP_API_KEY to pin a fixed key.">
                session key
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <code className="break-all font-mono text-xs text-emerald-200">{revealed ? apiKey || "…" : maskedKey}</code>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRevealed((v) => !v)}
                className="rounded-md border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                title={revealed ? "Hide connector key" : "Show connector key"}
              >
                {revealed ? <EyeOffIcon className="h-3.5 w-3.5" /> : <EyeIcon className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void keyCopy.copy(apiKey)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                {keyCopy.copied ? <CheckIcon className="h-3 w-3 text-emerald-400" /> : <CopyIcon className="h-3 w-3" />}
                {keyCopy.copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {openGuide && (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs leading-relaxed text-slate-300">
          <p className="font-semibold text-white">Connect Claude (claude.ai / Desktop)</p>
          <ol className="list-decimal space-y-2 pl-4 text-slate-300">
            <li>
              Click <strong>Start public tunnel</strong> above to expose <strong>only port 5096</strong> (<code className="font-mono text-sky-200">/mcp</code>) over public HTTPS. Device keys and this dashboard&apos;s API stay on loopback port 5097 and are <strong>never</strong> exposed by this tunnel.
              <p className="mt-1 text-[11px] text-slate-400">
                Or run it yourself in a terminal:
              </p>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                <code className="break-all font-mono text-[11px] text-emerald-200">{TUNNEL_CMD}</code>
                <button
                  type="button"
                  onClick={() => void cmdCopy.copy(TUNNEL_CMD)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  {cmdCopy.copied ? <CheckIcon className="h-3 w-3 text-emerald-400" /> : <CopyIcon className="h-3 w-3" />}
                  {cmdCopy.copied ? "Copied" : "Copy"}
                </button>
              </div>
            </li>
            <li>
              In Claude go to <strong>Customize → Connectors → Add → Add custom connector</strong>:
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-400">
                <li>
                  Remote MCP server URL:{" "}
                  <code className="font-mono text-emerald-200">{claudeUrl ?? "https://<id>.app.lhr.life/mcp"}</code>{" "}
                  {!claudeUrl && <span className="text-slate-500">(replaced automatically once your tunnel URL is captured)</span>}
                </li>
                <li>
                  Sign-in method: <strong>API key</strong> → Send as <strong>Authorization: Bearer</strong> → paste the Connector API key above.
                </li>
                <li>
                  If API key option is hidden: choose <strong>No sign-in</strong> → Request headers → name <code className="font-mono">authorization</code>, value{" "}
                  <code className="font-mono">Bearer &lt;key&gt;</code>{" "}
                  <button
                    type="button"
                    disabled={!apiKey}
                    onClick={() => void bearerCopy.copy(`Bearer ${apiKey}`)}
                    className="ml-1 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {bearerCopy.copied ? "Copied!" : "Copy full value"}
                  </button>
                </li>
              </ul>
            </li>
            <li>
              Enable the connector in a chat (<code className="font-mono">+</code> → Connectors) and try prompts like:
              <div className="mt-1.5 space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/70 p-3 font-mono text-[11px] text-slate-200">
                <p>• &ldquo;Use list_tailnet_devices to show my devices and their access levels.&rdquo;</p>
                <p>• &ldquo;Ping demo-macbook.&rdquo; <span className="text-slate-500">(Claude will ask for its key — paste it from its card.)</span></p>
                <p>• &ldquo;Run hostname on demo-macbook with deviceKey &lt;key&gt;.&rdquo; <span className="text-slate-500">(Blocked unless Full!)</span></p>
              </div>
            </li>
          </ol>
          <p className="text-[11px] text-slate-500">
            Avoid Cloudflare Quick Tunnels (<code className="font-mono">trycloudflare.com</code>) — they drop MCP&apos;s SSE stream. Watch <strong>Live Activity</strong> to see calls get allowed or denied in real time.
          </p>
        </div>
      )}
    </section>
  );
}
