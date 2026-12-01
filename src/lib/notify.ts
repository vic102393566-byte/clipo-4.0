"use client";

// Browser notifications for long jobs (processing, export). Opt-in per kind.

export type NotifyKind = "ready" | "export";
const KEY = "clipo-notify";

export function notifyPrefs(): Record<NotifyKind, boolean> {
  try {
    return { ready: true, export: true, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { ready: true, export: true };
  }
}

export function setNotifyPref(kind: NotifyKind, on: boolean) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...notifyPrefs(), [kind]: on }));
  } catch {}
}

export async function askPermission() {
  if (typeof Notification === "undefined") return "unsupported" as const;
  if (Notification.permission === "default") return Notification.requestPermission();
  return Notification.permission;
}

/** Shows a system notification when the tab is in the background. */
export function notify(kind: NotifyKind, title: string, body: string, url?: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (!notifyPrefs()[kind] || !document.hidden) return;
  try {
    const n = new Notification(title, { body, icon: "/icon.png", tag: `clipo-${kind}` });
    n.onclick = () => {
      window.focus();
      if (url) window.location.assign(url);
      n.close();
    };
  } catch {}
}
