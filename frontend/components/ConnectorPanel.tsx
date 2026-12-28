"use client";

import { useState } from "react";
import type { McpStatus } from "@/lib/types";
import { useCopy } from "@/lib/useCopy";
import { CheckIcon, ChevronDownIcon, CopyIcon, EyeIcon, EyeOffIcon, TerminalIcon } from "./Icons";

interface ConnectorPanelProps {
  mcp?: McpStatus;
}

const TUNNEL_CMD = "ssh -T -o StrictHostKeyChecking=accept-new -R 80:localhost:5096 nokey@localhost.run";

export function ConnectorPanel({ mcp }: ConnectorPanelProps) {
  const [revealed, setRevealed] = useState(false);
  const [openGuide, setOpenGuide] = useState(true);
  const urlCopy = useCopy();
  const keyCopy = useCopy();
  const bearerCopy = useCopy();
  const cmdCopy = useCopy();

  const mcpUrl = mcp?.localUrl ?? "http://localhost:5096/mcp";
  const apiKey = mcp?.apiKey ?? "";
  const maskedKey = apiKey ? `${apiKey.slice(0, 4)}${"•".repeat(18)}${apiKey.slice(-4)}` : "—";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/55 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <TerminalIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Claude MCP Connector</h2>
            <p className="text-xs text-slate-400">Authenticator for Claude to reach Serza at /mcp (separate from per-device keys).</p>
          </div>
        </div>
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

      <div className="mt-4 grid gap-3 md:grid-cols-2">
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
          <p className="font-semibold text-white">Test in Claude (claude.ai / Desktop)</p>
          <ol className="list-decimal space-y-2 pl-4 text-slate-300">
            <li>
              Keep the backend running, then expose <strong>only port 5096</strong> (<code className="font-mono text-sky-200">/mcp</code>) over public HTTPS. Device keys and this dashboard&apos;s API stay on loopback port 5097 and are <strong>never</strong> exposed by this tunnel:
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
              <p className="mt-1 text-[11px] text-slate-400">
                Copy the <code className="font-mono">https://&lt;id&gt;.app.lhr.life</code> URL it prints. (Avoid Cloudflare Quick Tunnels — they don&apos;t support MCP&apos;s SSE.)
              </p>
            </li>
            <li>
              In Claude go to <strong>Customize → Connectors → Add → Add custom connector</strong>:
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-400">
                <li>
                  URL: <code className="font-mono text-slate-200">https://&lt;id&gt;.app.lhr.life/mcp</code>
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
            Watch the <strong>Live Activity</strong> feed on this page to see Claude&apos;s calls get allowed or denied in real time.
          </p>
        </div>
      )}
    </section>
  );
}
