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
  RotateIcon,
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
  captionActiveClass: string;
}[] = [
  {
    value: "Blocked",
    label: "Blocked",
    caption: "No access",
    activeClass: "hatch-bg border-white/60 text-pearl",
    captionActiveClass: "text-pearl/80",
  },
  {
    value: "Restricted",
    label: "Restricted",
    caption: "Ping only",
    activeClass: "border-silver/60 bg-graphite text-pearl",
    captionActiveClass: "text-silver",
  },
  {
    value: "Full",
    label: "Full",
    caption: "Ping + shell",
    activeClass: "silver-fill",
    captionActiveClass: "text-black/70",
  },
];

export function DeviceCard({ device, busy, onUpdate, onRotate, onDelete }: DeviceCardProps) {
  const [revealed, setRevealed] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const keyCopy = useCopy();

  const policySummary =
    device.accessLevel === "Blocked"
      ? "Claude cannot ping or run commands on this device."
      : device.accessLevel === "Restricted"
        ? "Claude can check status and ping only — shell commands are blocked."
        : "Claude can ping and run shell commands over SSH on this device.";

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
    <article className={`silver-edge transition-opacity ${busy ? "opacity-80" : ""}`}>
      {/* Header — Silky figcaption */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-3xl leading-none text-pearl">{device.name}</h3>
            {device.isDemo && <span className="tag-silky">Demo</span>}
            {device.isSelf && <span className="tag-silky border-white/30 text-silver">This PC</span>}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-mist">
            <span className="inline-flex items-center gap-2">
              <span
                className={`h-2 w-2 ${
                  device.online
                    ? "bg-pearl shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                    : "border border-mist/60 bg-transparent"
                }`}
              />
              <span className={device.online ? "text-silver" : "text-mist"}>
                {device.online ? "Online" : "Offline"}
              </span>
            </span>
            <span className="font-mono text-silver">{device.primaryIp || "no IP"}</span>
            {device.os && <span className="capitalize">{device.os}</span>}
          </div>
        </div>

        {busy ? (
          <span className="inline-flex items-center gap-2 font-mono text-xs text-pearl">
            <span className="h-3 w-3 animate-spin border border-mist border-t-pearl" />
            Saving
          </span>
        ) : (
          <span className="font-mono text-[11px] text-mist">
            {device.isDemo ? "simulated" : device.isSelf ? "local node" : "tailnet peer"}
          </span>
        )}
      </div>

      {/* Meta strip — Silky file/language bar */}
      <div className="flex items-center justify-between gap-4 border-b border-white/10 bg-graphite/60 px-5 py-2 font-mono text-xs text-mist sm:px-6">
        <span className="truncate" title={device.dnsName || device.primaryIp}>
          {device.dnsName || device.primaryIp || "no address"}
        </span>
        <span className="shrink-0 uppercase tracking-wider text-[10px]">
          key {device.requireKey ? "required" : "optional"}
        </span>
      </div>

      <div className="px-5 py-5 sm:px-6">
        {/* Access level */}
        <div>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-silver">Access level for Claude</span>
            <span className="font-mono text-[11px] text-mist">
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
                  className={`border px-3 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    active
                      ? option.activeClass
                      : "border-white/10 bg-black text-mist hover:border-white/30 hover:text-silver"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  <div className="text-sm font-medium">{option.label}</div>
                  <div className={`mt-0.5 text-[11px] ${active ? option.captionActiveClass : "text-mist"}`}>
                    {option.caption}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-mist">{policySummary}</p>
        </div>

        {/* Device key */}
        <div className="mt-5 border border-white/10 bg-black">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-silver">
              <ShieldIcon className="h-3.5 w-3.5 text-silver" />
              Unique device key
              <span className="font-mono text-[11px] font-normal text-mist">({device.keyHint})</span>
            </span>

            <div className="inline-flex items-center gap-2.5 text-xs text-mist select-none">
              <span>Require key</span>
              <button
                type="button"
                role="switch"
                aria-checked={device.requireKey}
                aria-label={`Require key for ${device.name}`}
                disabled={busy}
                onClick={() => void onUpdate(device.id, { requireKey: !device.requireKey })}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center border transition disabled:opacity-50 ${
                  device.requireKey
                    ? "border-pearl/60 bg-white/10"
                    : "border-white/20 bg-black"
                }`}
              >
                <span
                  className={`absolute top-[3px] h-3 w-3 transition-all ${
                    device.requireKey ? "left-[19px] bg-pearl" : "left-[3px] bg-mist"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="p-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 border border-white/10 bg-coal px-3 py-2 font-mono text-xs text-pearl">
                <span className={revealed ? "break-all select-all" : "select-none"}>
                  {revealed ? device.key : device.maskedKey}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRevealed((v) => !v)}
                  className="btn-outline"
                >
                  {revealed ? <EyeOffIcon className="h-3.5 w-3.5 text-mist" /> : <EyeIcon className="h-3.5 w-3.5 text-mist" />}
                  {revealed ? "Hide" : "Show"}
                </button>
                <button
                  type="button"
                  onClick={() => void keyCopy.copy(device.key)}
                  className="btn-outline"
                >
                  {keyCopy.copied ? (
                    <CheckIcon className="h-3.5 w-3.5 text-pearl" />
                  ) : (
                    <CopyIcon className="h-3.5 w-3.5 text-mist" />
                  )}
                  {keyCopy.copied ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRotateClick()}
                  onBlur={() => setConfirmRotate(false)}
                  title="Generate a new key and invalidate the current one"
                  className={`btn-outline ${confirmRotate ? "hatch-bg border-white/60 text-pearl" : ""}`}
                >
                  <RotateIcon className="h-3.5 w-3.5 text-mist" />
                  {confirmRotate ? "Confirm rotate?" : "Rotate"}
                </button>
              </div>
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-mist">
              {device.requireKey
                ? "Claude must pass this exact key as deviceKey to access this device. MCP list tools never reveal it."
                : "Key requirement is off — Claude only needs the access level above to reach this device."}
            </p>
          </div>
        </div>

        {/* Demo controls */}
        {device.isDemo && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onUpdate(device.id, { online: !device.online })}
              className="btn-ghost border border-white/10 px-2.5 py-1.5 hover:border-white/30"
            >
              <TerminalIcon className="h-3.5 w-3.5 text-mist" />
              Simulate: {device.online ? "online (click to take offline)" : "offline (click to bring online)"}
            </button>

            <div className="flex items-center gap-1.5">
              {confirmDelete && (
                <button type="button" onClick={() => setConfirmDelete(false)} className="btn-ghost">
                  Cancel
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteClick()}
                className={`btn-outline ${confirmDelete ? "hatch-bg border-white/60 text-pearl" : ""}`}
              >
                <TrashIcon className="h-3.5 w-3.5 text-mist" />
                {confirmDelete ? "Confirm remove" : "Remove demo"}
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
