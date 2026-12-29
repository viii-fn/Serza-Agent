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
    <section className="silver-edge">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
        <div>
          <h2 className="font-display text-3xl leading-tight text-pearl">Claude MCP Connector</h2>
          <p className="mt-1 text-xs text-mist sm:text-sm">
            MCP server endpoint, public tunnel, and connector key for Claude.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={mcpEnabled}
            disabled={mcpBusy}
            onClick={() => onToggleMcp?.(!mcpEnabled)}
            title={mcpEnabled ? "Pause /mcp for Claude (returns 503 while paused)" : "Resume /mcp so Claude can connect"}
            className={`inline-flex items-center gap-2.5 border px-3.5 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60 ${
              mcpEnabled
                ? "silver-fill"
                : "hatch-bg border-white/40 bg-black text-pearl hover:border-white"
            }`}
          >
            <span className={`inline-block h-2 w-2 ${mcpEnabled ? "bg-black" : "bg-pearl"}`} />
            {mcpEnabled ? "MCP on" : "MCP paused"}
          </button>

          <button
            type="button"
            onClick={() => setOpenGuide((v) => !v)}
            aria-expanded={openGuide}
            className="btn-outline"
          >
            {openGuide ? "Hide setup guide" : "Show setup guide"}
            <ChevronDownIcon className={`h-3.5 w-3.5 text-mist transition-transform ${openGuide ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-graphite/60 px-5 py-2 font-mono text-xs text-mist sm:px-6">
        <span>Streamable HTTP · stateless · JSON-RPC + SSE</span>
        <span>Authorization: Bearer</span>
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        {!mcpEnabled && (
          <div className="border border-white/25 border-l-2 border-l-pearl bg-black px-4 py-3 text-xs leading-relaxed text-silver">
            The MCP endpoint is <strong>paused</strong> from this dashboard. Claude&apos;s calls to{" "}
            <code className="font-mono text-pearl">/mcp</code> get{" "}
            <code className="font-mono text-pearl">503 mcp_paused</code> until you switch MCP back on (the local dashboard keeps working).
          </div>
        )}

        {/* Public tunnel control */}
        <div className="border border-white/10 bg-black">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Public tunnel</span>
              <span
                className={`tag-silky ${
                  tunnelRunning
                    ? tunnelPublicBase
                      ? "border-white/35 text-pearl"
                      : "border-dashed border-white/30 text-silver"
                    : "text-mist"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 ${
                    tunnelRunning
                      ? tunnelPublicBase
                        ? "bg-pearl shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                        : "animate-pulse bg-silver"
                      : "bg-mist"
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
                className="input-silky"
              >
                <option value="localhost.run">localhost.run (free, no account)</option>
                <option value="pinggy">Pinggy (60-min limit)</option>
              </select>

              {tunnelRunning ? (
                <button
                  type="button"
                  onClick={() => onStopTunnel?.()}
                  disabled={tunnelBusy}
                  className="btn-outline border-white/40"
                >
                  {tunnelBusy ? "Stopping…" : "Stop tunnel"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartTunnel?.(provider)}
                  disabled={tunnelBusy}
                  className="btn-silver"
                >
                  {tunnelBusy ? "Starting tunnel…" : "Start public tunnel"}
                </button>
              )}
            </div>
          </div>

          {(tunnelBusy && !tunnelRunning) || tunnelPublicBase || (tunnel?.lastError && !tunnelRunning) || recentLogs.length > 0 ? (
            <div className="space-y-3 p-4">
              {tunnelBusy && !tunnelRunning && (
                <p className="font-mono text-xs text-mist">
                  Connecting SSH to {provider} — first connection can take up to ~20 seconds to print its URL…
                </p>
              )}

              {tunnelPublicBase && (
                <div className="border border-white/20 bg-coal p-4">
                  <p className="text-xs font-medium text-silver">Public URL for Claude custom connector</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <code className="break-all font-mono text-sm font-medium text-pearl">{claudeUrl}</code>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void publicUrlCopy.copy(claudeUrl ?? "")}
                        className="btn-silver px-3 py-1 text-[11px]"
                      >
                        {publicUrlCopy.copied ? <CheckIcon className="h-3 w-3" /> : <CopyIcon className="h-3 w-3" />}
                        {publicUrlCopy.copied ? "Copied" : "Copy URL"}
                      </button>
                      <button
                        type="button"
                        disabled={!apiKey}
                        onClick={() => void keyCopy.copy(apiKey)}
                        className="btn-outline px-2.5 py-1 text-[11px]"
                      >
                        {keyCopy.copied ? "Key copied" : "Copy key"}
                      </button>
                    </div>
                  </div>
                  <p className="mt-2.5 text-[11px] leading-relaxed text-mist">
                    Paste this exact URL into Claude with <strong>API key</strong> sign-in. Free tunnel subdomains change when a tunnel restarts — re-paste if you restart it.
                    {tunnel?.provider === "pinggy" && " Pinggy free tunnels expire after 60 minutes and show a browser splash page on plain HTTP GETs."}
                  </p>
                </div>
              )}

              {tunnel?.lastError && !tunnelRunning && (
                <div className="border border-white/20 bg-coal p-3 text-xs leading-relaxed text-silver">
                  {tunnel.lastError}
                </div>
              )}

              {recentLogs.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    aria-expanded={showLogs}
                    className="text-[11px] text-mist underline-offset-4 transition hover:text-pearl hover:underline"
                  >
                    {showLogs ? "Hide tunnel logs" : `Show tunnel logs (${tunnel?.recentLogs.length ?? 0})`}
                  </button>
                  {showLogs && (
                    <pre className="mt-2 max-h-40 overflow-auto border border-white/10 bg-coal p-3 font-mono text-[11px] leading-relaxed text-silver">
                      {recentLogs.join("\n")}
                    </pre>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="border border-white/10 bg-black p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-mist">Local MCP endpoint</p>
            <div className="mt-2.5 flex items-center justify-between gap-3">
              <code className="break-all font-mono text-xs text-pearl">{mcpUrl}</code>
              <button
                type="button"
                onClick={() => void urlCopy.copy(mcpUrl)}
                className="btn-outline shrink-0 px-2.5 py-1 text-[11px]"
              >
                {urlCopy.copied ? <CheckIcon className="h-3 w-3 text-pearl" /> : <CopyIcon className="h-3 w-3 text-mist" />}
                {urlCopy.copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <div className="border border-white/10 bg-black p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-mist">Connector API key</p>
              {mcp?.isEphemeralKey && (
                <span className="tag-silky" title="Generated for this backend session only. Set MCP_API_KEY to pin a fixed key.">
                  session key
                </span>
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <code className="break-all font-mono text-xs text-pearl">{revealed ? apiKey || "…" : maskedKey}</code>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRevealed((v) => !v)}
                  className="btn-outline px-2 py-1"
                  title={revealed ? "Hide connector key" : "Show connector key"}
                  aria-label={revealed ? "Hide connector key" : "Show connector key"}
                >
                  {revealed ? <EyeOffIcon className="h-3.5 w-3.5 text-silver" /> : <EyeIcon className="h-3.5 w-3.5 text-silver" />}
                </button>
                <button
                  type="button"
                  onClick={() => void keyCopy.copy(apiKey)}
                  className="btn-outline px-2.5 py-1 text-[11px]"
                >
                  {keyCopy.copied ? <CheckIcon className="h-3 w-3 text-pearl" /> : <CopyIcon className="h-3 w-3 text-mist" />}
                  {keyCopy.copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {openGuide && (
          <div className="border border-white/10 bg-black p-5 sm:p-6">
            <p className="font-display text-2xl leading-tight text-pearl">Connect Claude (claude.ai / Desktop)</p>
            <ol className="mt-6 space-y-8">
              <li className="grid gap-3 sm:grid-cols-[2.5rem_minmax(0,1fr)] sm:gap-4">
                <span className="silver-text font-display text-4xl leading-none italic" aria-hidden="true">1</span>
                <div className="text-xs leading-relaxed text-mist sm:text-sm">
                  <p>
                    Click <strong>Start public tunnel</strong> above to expose <strong>only port 5096</strong>{" "}
                    (<code className="font-mono text-silver">/mcp</code>) over public HTTPS. Device keys and this dashboard&apos;s API stay on loopback port 5097 and are <strong>never</strong> exposed by this tunnel.
                  </p>
                  <p className="mt-2 text-xs text-mist">
                    Or run it yourself in a terminal:
                  </p>
                  <div className="mt-2 border border-white/10 bg-coal">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                      <code className="break-all font-mono text-xs text-pearl">{TUNNEL_CMD}</code>
                      <button
                        type="button"
                        onClick={() => void cmdCopy.copy(TUNNEL_CMD)}
                        className="btn-outline shrink-0 px-2.5 py-1 text-[11px]"
                      >
                        {cmdCopy.copied ? <CheckIcon className="h-3 w-3 text-pearl" /> : <CopyIcon className="h-3 w-3 text-mist" />}
                        {cmdCopy.copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                </div>
              </li>
              <li className="grid gap-3 sm:grid-cols-[2.5rem_minmax(0,1fr)] sm:gap-4">
                <span className="silver-text font-display text-4xl leading-none italic" aria-hidden="true">2</span>
                <div className="text-xs leading-relaxed text-mist sm:text-sm">
                  In Claude go to <strong>Customize → Connectors → Add → Add custom connector</strong>:
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-mist marker:text-silver sm:text-[13px]">
                    <li>
                      Remote MCP server URL:{" "}
                      <code className="font-mono text-pearl">{claudeUrl ?? "https://<id>.app.lhr.life/mcp"}</code>{" "}
                      {!claudeUrl && <span className="text-mist/80">(replaced automatically once your tunnel URL is captured)</span>}
                    </li>
                    <li>
                      Sign-in method: <strong>API key</strong> → Send as <strong>Authorization: Bearer</strong> → paste the Connector API key above.
                    </li>
                    <li>
                      If API key option is hidden: choose <strong>No sign-in</strong> → Request headers → name <code className="font-mono text-silver">authorization</code>, value{" "}
                      <code className="font-mono text-silver">Bearer &lt;key&gt;</code>{" "}
                      <button
                        type="button"
                        disabled={!apiKey}
                        onClick={() => void bearerCopy.copy(`Bearer ${apiKey}`)}
                        className="btn-outline ml-1 px-2 py-0.5 text-[10px]"
                      >
                        {bearerCopy.copied ? "Copied!" : "Copy full value"}
                      </button>
                    </li>
                  </ul>
                </div>
              </li>
              <li className="grid gap-3 sm:grid-cols-[2.5rem_minmax(0,1fr)] sm:gap-4">
                <span className="silver-text font-display text-4xl leading-none italic" aria-hidden="true">3</span>
                <div className="text-xs leading-relaxed text-mist sm:text-sm">
                  Enable the connector in a chat (<code className="font-mono text-silver">+</code> → Connectors) and try prompts like:
                  <div className="mt-2 space-y-1.5 border border-white/10 bg-coal p-3 font-mono text-xs leading-relaxed text-pearl">
                    <p>• &ldquo;Use list_tailnet_devices to show my devices and their access levels.&rdquo;</p>
                    <p>• &ldquo;Ping demo-macbook.&rdquo; <span className="text-mist">(Claude will ask for its key — paste it from its card.)</span></p>
                    <p>• &ldquo;Run hostname on demo-macbook with deviceKey &lt;key&gt;.&rdquo; <span className="text-mist">(Blocked unless Full!)</span></p>
                  </div>
                </div>
              </li>
            </ol>
            <p className="mt-6 border-t border-white/10 pt-4 text-xs leading-relaxed text-mist">
              Avoid Cloudflare Quick Tunnels (<code className="font-mono text-silver">trycloudflare.com</code>) — they drop MCP&apos;s SSE stream. Watch <strong>Live Activity</strong> to see calls get allowed or denied in real time.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
