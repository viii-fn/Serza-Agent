"use client";

import { useState } from "react";
import type { ActivityEntry } from "@/lib/types";
import { ActivityIcon, CheckIcon } from "./Icons";

interface ActivityFeedProps {
  entries: ActivityEntry[];
}

const ACTION_LABELS: Record<string, string> = {
  ping_tailnet_device: "ping",
  run_command_on_device: "run_command",
  list_tailnet_devices: "list_devices",
  update_policy: "policy update",
  rotate_key: "key rotate",
  add_demo_device: "demo add",
  remove_demo_device: "demo remove",
  demo_seed: "demo seed",
  mcp_server: "MCP server",
  tunnel_start: "tunnel start",
  tunnel_stop: "tunnel stop",
  tailscale_login: "tailscale login",
};

function formatRelativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour12: false });
}

export function ActivityFeed({ entries }: ActivityFeedProps) {
  const [filter, setFilter] = useState<"all" | "denied">("all");

  const visible = filter === "denied" ? entries.filter((e) => e.outcome === "denied") : entries;
  const deniedCount = entries.filter((e) => e.outcome === "denied").length;

  return (
    <aside className="flex flex-col self-start border border-white/10 bg-coal lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <ActivityIcon className="h-4 w-4 text-silver" />
          <h2 className="font-display text-2xl leading-none text-pearl">Live Activity</h2>
          <span className="border border-white/15 px-1.5 py-0.5 font-mono text-[10px] text-silver">
            {entries.length}
          </span>
        </div>
        <div className="flex border border-white/15 bg-black p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setFilter("all")}
            aria-pressed={filter === "all"}
            className={`px-2.5 py-1 transition ${
              filter === "all" ? "bg-white/10 text-pearl" : "text-mist hover:text-silver"
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilter("denied")}
            aria-pressed={filter === "denied"}
            className={`px-2.5 py-1 transition ${
              filter === "denied" ? "bg-white/15 text-pearl" : "text-mist hover:text-silver"
            }`}
          >
            Denied{deniedCount > 0 ? ` (${deniedCount})` : ""}
          </button>
        </div>
      </div>

      <p className="px-5 pt-3.5 text-xs leading-relaxed text-mist">
        Allow/deny decisions from Claude MCP calls and dashboard changes.
      </p>

      <div className="mt-4 max-h-[520px] flex-1 space-y-3 overflow-y-auto px-5 pb-5 lg:min-h-[240px] lg:max-h-none">
        {visible.length === 0 ? (
          <div className="border border-dashed border-white/15 bg-black p-6 text-center text-xs leading-relaxed text-mist">
            {entries.length === 0
              ? "No activity yet. Change a device policy above or ask Claude to ping a device."
              : "No denied attempts yet — nice!"}
          </div>
        ) : (
          visible.map((entry) => {
            const allowed = entry.outcome === "allowed";
            return (
              <div
                key={entry.id}
                className={`border bg-black p-3.5 text-xs ${
                  allowed
                    ? "border-white/10"
                    : "border-white/35 border-l-2 border-l-pearl"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex h-4 w-4 items-center justify-center text-[10px] font-bold ${
                        allowed
                          ? "bg-pearl text-black"
                          : "hatch-bg border border-white/50 text-pearl"
                      }`}
                    >
                      {allowed ? <CheckIcon className="h-2.5 w-2.5" /> : "×"}
                    </span>
                    <span className="font-mono text-xs font-medium text-pearl">
                      {ACTION_LABELS[entry.action] ?? entry.action}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-mist" title={formatClock(entry.timestamp)}>
                    {formatRelativeTime(entry.timestamp)}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="font-medium text-silver">{entry.deviceName || "(unspecified)"}</span>
                  <span
                    className={`border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${
                      entry.source === "mcp"
                        ? "border-white/20 bg-coal text-silver"
                        : entry.source === "ui-test"
                          ? "border-silver/50 bg-white/10 text-pearl"
                          : "border-white/10 bg-coal text-mist"
                    }`}
                  >
                    {entry.source}
                  </span>
                </div>

                <p className={`mt-1.5 leading-relaxed break-words ${allowed ? "text-mist" : "text-silver"}`}>
                  {entry.reason}
                </p>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
