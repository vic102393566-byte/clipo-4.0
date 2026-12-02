"use client";

import { useEffect, useState } from "react";

export type Usage = {
  plan: "criador" | "pro" | "agencia";
  planName: string;
  unlimited: boolean;
  usedSeconds: number;
  limitSeconds: number | null;
  remainingSeconds: number | null;
  periodEnd: string;
  /** set while the member is on the free trial */
  trial?: { endsAt: string; expired: boolean; remainingMs: number; exhausted: boolean } | null;
};

let cache: { at: number; data: Usage } | null = null;
const subs = new Set<(u: Usage) => void>();

export async function refreshUsage() {
  const r = await fetch("/api/usage", { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  const data = (await r.json()) as Usage;
  cache = { at: Date.now(), data };
  subs.forEach((fn) => fn(data));
  return data;
}

/** The plan and the hours used this month, shared by every screen. */
export function useUsage() {
  const [usage, setUsage] = useState<Usage | null>(cache?.data ?? null);
  useEffect(() => {
    subs.add(setUsage);
    if (!cache || Date.now() - cache.at > 30_000) void refreshUsage();
    return () => {
      subs.delete(setUsage);
    };
  }, []);
  return usage;
}

/** "18 h 20 min" / "45 min" until the given instant (never negative). */
export function timeLeft(endsAt: string, now = Date.now()) {
  const ms = Math.max(0, Date.parse(endsAt) - now);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

/** "1 h 35 min" / "40 min" of video. */
export function videoLeft(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

export const hours = (s: number) => (s / 3600).toLocaleString("pt-BR", { maximumFractionDigits: s < 36000 ? 1 : 0 });
