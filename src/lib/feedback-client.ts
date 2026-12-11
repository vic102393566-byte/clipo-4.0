"use client";

import type { FeedbackEvent } from "./feedback";

// Sends anonymous feedback events (lib/feedback.ts) in small batches. Members turn the automatic
// statistics off in Configurações; voluntary ratings still go (they are an explicit click).

const KEY = "clipo-feedback";
let queue: FeedbackEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function feedbackEnabled() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setFeedbackEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode: nothing to remember */
  }
}

function flush() {
  timer = null;
  const events = queue.splice(0, 20);
  if (!events.length) return;
  void fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }), keepalive: true }).catch(() => undefined);
  if (queue.length) timer = setTimeout(flush, 1500);
}

/** Queues one event; never throws and never blocks the screen. */
export function sendFeedback(ev: FeedbackEvent) {
  if (typeof window === "undefined") return;
  if (ev.t !== "rating" && !feedbackEnabled()) return;
  queue.push(ev);
  if (queue.length > 60) queue = queue.slice(-60);
  timer ??= setTimeout(flush, 1500);
}
