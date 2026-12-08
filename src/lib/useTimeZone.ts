"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_TZ, validZone } from "@/lib/schedule";

// The member's time zone for scheduling and dates: America/Sao_Paulo unless they chose
// another one in Settings (kept on the server, cached on the device).

const KEY = "clipo-timezone";
const EVENT = "clipo-timezone";

const cached = () => {
  try {
    const v = localStorage.getItem(KEY);
    return validZone(v) ? v : null;
  } catch {
    return null;
  }
};

let synced: Promise<void> | null = null;
function syncFromServer() {
  synced ??= fetch("/api/settings")
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { brand?: { timeZone?: string } } | null) => {
      const tz = j?.brand?.timeZone;
      const next = validZone(tz) ? tz : DEFAULT_TZ;
      if (next !== cached()) {
        try {
          localStorage.setItem(KEY, next);
        } catch {}
        window.dispatchEvent(new Event(EVENT));
      }
    })
    .catch(() => undefined);
  return synced;
}

/** The device's own zone ("America/Manaus"), to offer in Settings. */
export const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

export function useTimeZone(): [string, (tz: string) => Promise<boolean>] {
  const [tz, setTz] = useState(DEFAULT_TZ);
  useEffect(() => {
    const read = () => setTz(cached() ?? DEFAULT_TZ);
    read();
    window.addEventListener(EVENT, read);
    void syncFromServer();
    return () => window.removeEventListener(EVENT, read);
  }, []);
  const save = useCallback(async (next: string) => {
    if (!validZone(next)) return false;
    const r = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ brand: { timeZone: next } }) }).catch(() => null);
    if (!r?.ok) return false;
    try {
      localStorage.setItem(KEY, next);
    } catch {}
    window.dispatchEvent(new Event(EVENT));
    return true;
  }, []);
  return [tz, save];
}
