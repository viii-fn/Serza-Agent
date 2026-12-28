"use client";

import { useState } from "react";
import type { AccessLevel, Device } from "@/lib/types";
import type { UpdateDevicePatch } from "@/lib/api";
import { useCopy } from "@/lib/useCopy";
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  LaptopIcon,
  MonitorIcon,
  PhoneIcon,
  RotateIcon,
  ServerIcon,
  ShieldIcon,
  TerminalIcon,
  TrashIcon,
} from "./Icons";

interface DeviceCardProps {
  device: Device;
  busy: boolean;
  onUpdate: (id: string, patch: UpdateDevicePatch) => Promise<boolean>;
  onRotate: (id: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}

const ACCESS_OPTIONS: {
  value: AccessLevel;
  label: string;
  caption: string;
  activeClass: string;
}[] = [
  {
    value: "Blocked",
    label: "Blocked",
    caption: "No access",
    activeClass: "border-red-500/60 bg-red-500/15 text-red-200 shadow-[0_0_20px_-8px_rgba(239,68,68,0.6)]",
  },
  {
    value: "Restricted",
    label: "Restricted",
    caption: "Ping only",
    activeClass: "border-amber-500/60 bg-amber-500/15 text-amber-200 shadow-[0_0_20px_-8px_rgba(245,158,11,0.6)]",
  },
  {
    value: "Full",
    label: "Full",
    caption: "Ping + shell",
    activeClass: "border-emerald-500/60 bg-emerald-500/15 text-emerald-200 shadow-[0_0_20px_-8px_rgba(16,185,129,0.6)]",
  },
];

export function DeviceCard({ device, busy, onUpdate, onRotate, onDelete }: DeviceCardProps) {
  const [revealed, setRevealed] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const keyCopy = useCopy();

  const osLower = device.os.toLowerCase();
  const DeviceIcon =
    osLower.includes("android") || osLower.includes("ios")
      ? PhoneIcon
      : osLower.includes("windows")
        ? MonitorIcon
        : device.name.toLowerCase().includes("pi") ||
            device.name.toLowerCase().includes("nas") ||
            device.name.toLowerCase().includes("server")
          ? ServerIcon
          : LaptopIcon;

  const policySummary =
    device.accessLevel === "Blocked"
      ? "Claude cannot ping or run commands on this device."
      : device.accessLevel === "Restricted"
        ? "Claude can check status and ping only — shell commands are blocked."
        : "Claude can ping and run shell commands over SSH on this device.";

  const policyColor =
    device.accessLevel === "Blocked"
      ? "text-red-300/90"
      : device.accessLevel === "Restricted"
        ? "text-amber-300/90"
        : "text-emerald-300/90";

  const handleRotateClick = async () => {
    if (!confirmRotate) {
      setConfirmRotate(true);
      return;
    }
    setConfirmRotate(false);
    const ok = await onRotate(device.id);
    if (ok) {
      setRevealed(true);
    }
  };

  const handleDeleteClick = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const ok = await onDelete(device.id);
    if (!ok) {
      setConfirmDelete(false);
    }
  };

  return (
    <article
      className={`rounded-2xl border bg-slate-900/55 p-5 transition-colors ${
        device.accessLevel === "Blocked"
          ? "border-red-950/80"
          : device.accessLevel === "Full"
            ? "border-slate-700/80"
            : "border-slate-800"
      } ${busy ? "opacity-80" : ""}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-800/70 text-slate-200">
            <DeviceIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-semibold text-white">{device.name}</h3>
              {device.isDemo && (
                <span className="rounded-md border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-300">
                  Demo
                </span>
              )}
              {device.isSelf && (
                <span className="rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                  This PC
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    device.online ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-slate-600"
                  }`}
                />
                <span className={device.online ? "text-emerald-300" : "text-slate-400"}>
                  {device.online ? "Online" : "Offline"}
                </span>
              </span>
              <span className="font-mono text-slate-300">{device.primaryIp || "no IP"}</span>
              {device.os && <span className="capitalize">{device.os}</span>}
            </div>
            {device.dnsName && (
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500" title={device.dnsName}>
                {device.dnsName}
              </p>
            )}
          </div>
        </div>

        {busy && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-600 border-t-emerald-400" />
            Saving
          </span>
        )}
      </div>

      {/* Access level */}
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-medium text-slate-300">Access level for Claude</span>
          <span className="font-mono text-[11px] text-slate-500">
            allowed: {device.allowedActions.length ? device.allowedActions.join(", ") : "none"}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Access level for ${device.name}`}>
          {ACCESS_OPTIONS.map((option) => {
            const active = device.accessLevel === option.value;
            return (
              <button
                key={option.value}
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!active) void onUpdate(device.id, { accessLevel: option.value });
                }}
                aria-pressed={active}
                className={`rounded-xl border px-2.5 py-2.5 text-left transition ${
                  active
                    ? option.activeClass
                    : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                } disabled:cursor-not-allowed`}
              >
                <div className="text-sm font-semibold">{option.label}</div>
                <div className={`text-[11px] ${active ? "opacity-80" : "text-slate-500"}`}>{option.caption}</div>
              </button>
            );
          })}
        </div>
        <p className={`mt-2 text-xs ${policyColor}`}>{policySummary}</p>
      </div>

      {/* Device key */}
      <div className="mt-4 rounded-xl border border-slate-800/90 bg-slate-950/50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
            <ShieldIcon className="h-3.5 w-3.5 text-emerald-400" />
            Unique device key
            <span className="font-mono text-[11px] text-slate-500">({device.keyHint})</span>
          </span>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300 select-none">
            <span className="text-slate-400">Require key</span>
            <button
              type="button"
              role="switch"
              aria-checked={device.requireKey}
              aria-label={`Require key for ${device.name}`}
              disabled={busy}
              onClick={() => void onUpdate(device.id, { requireKey: !device.requireKey })}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
                device.requireKey
                  ? "border-emerald-500/60 bg-emerald-500/80"
                  : "border-slate-700 bg-slate-800"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                  device.requireKey ? "translate-x-5" : "translate-x-0.5"
                }`}
              />
            </button>
          </label>
        </div>

        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 font-mono text-xs text-emerald-200">
            <span className={revealed ? "break-all select-all" : "select-none"}>
              {revealed ? device.key : device.maskedKey}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRevealed((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
            >
              {revealed ? <EyeOffIcon className="h-3.5 w-3.5" /> : <EyeIcon className="h-3.5 w-3.5" />}
              {revealed ? "Hide" : "Show"}
            </button>
            <button
              type="button"
              onClick={() => void keyCopy.copy(device.key)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
            >
              {keyCopy.copied ? (
                <CheckIcon className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <CopyIcon className="h-3.5 w-3.5" />
              )}
              {keyCopy.copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRotateClick()}
              onBlur={() => setConfirmRotate(false)}
              title="Generate a new key and invalidate the current one"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition disabled:opacity-50 ${
                confirmRotate
                  ? "border-amber-500/70 bg-amber-500/20 text-amber-200"
                  : "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600 hover:bg-slate-800"
              }`}
            >
              <RotateIcon className="h-3.5 w-3.5" />
              {confirmRotate ? "Confirm rotate?" : "Rotate"}
            </button>
          </div>
        </div>

        <p className="mt-2 text-[11px] text-slate-500">
          {device.requireKey
            ? "Claude must pass this exact key as deviceKey to access this device. MCP list tools never reveal it."
            : "Key requirement is off — Claude only needs the access level above to reach this device."}
        </p>
      </div>

      {/* Demo controls */}
      {device.isDemo && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onUpdate(device.id, { online: !device.online })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 hover:text-white disabled:opacity-50"
          >
            <TerminalIcon className="h-3.5 w-3.5 text-slate-400" />
            Simulate: {device.online ? "online (click to take offline)" : "offline (click to bring online)"}
          </button>

          <div className="flex items-center gap-1.5">
            {confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg px-2 py-1.5 text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDeleteClick()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                confirmDelete
                  ? "border-red-500/70 bg-red-500/20 text-red-200"
                  : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-red-900 hover:text-red-300"
              }`}
            >
              <TrashIcon className="h-3.5 w-3.5" />
              {confirmDelete ? "Confirm remove" : "Remove demo"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
