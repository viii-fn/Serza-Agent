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
    <aside className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/55 p-5 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)]">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ActivityIcon className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Live Activity</h2>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
            {entries.length}
          </span>
        </div>
        <div className="flex rounded-lg border border-slate-800 bg-slate-950/70 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-md px-2 py-1 transition ${
              filter === "all" ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilter("denied")}
            className={`rounded-md px-2 py-1 transition ${
              filter === "denied" ? "bg-red-500/20 text-red-200" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Denied{deniedCount > 0 ? ` (${deniedCount})` : ""}
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-slate-500">Allow/deny decisions from Claude MCP calls and dashboard changes.</p>

      <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto pr-1 lg:min-h-[240px] max-h-[520px] lg:max-h-none">
        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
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
                className={`rounded-xl border p-3 text-xs ${
                  allowed
                    ? "border-slate-800/90 bg-slate-950/50"
                    : "border-red-950/90 bg-red-950/15"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                        allowed ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/25 text-red-300"
                      }`}
                    >
                      {allowed ? <CheckIcon className="h-2.5 w-2.5" /> : "×"}
                    </span>
                    <span className="font-mono font-semibold text-slate-200">
                      {ACTION_LABELS[entry.action] ?? entry.action}
                    </span>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-500" title={formatClock(entry.timestamp)}>
                    {formatRelativeTime(entry.timestamp)}
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-slate-200">{entry.deviceName || "(unspecified)"}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      entry.source === "mcp"
                        ? "bg-sky-500/15 text-sky-300"
                        : entry.source === "ui-test"
                          ? "bg-violet-500/15 text-violet-300"
                          : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {entry.source}
                  </span>
                </div>

                <p className={`mt-1 leading-relaxed break-words ${allowed ? "text-slate-400" : "text-red-200/85"}`}>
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
