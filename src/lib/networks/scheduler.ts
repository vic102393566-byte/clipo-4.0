import "server-only";
import { db } from "../db";

// Who sends scheduled posts of networks without native scheduling (Instagram, TikTok, LinkedIn).
//
// /api/cron/social does the sending; something outside Vercel must call it, since the Hobby plan
// runs Vercel's own cron once a day. The free option (docs/agendador-cloudflare.md) is a Cloudflare
// Worker with a Cron Trigger and its own small memory (KV):
//   - the Worker wakes every 5 minutes but only calls the Clipo when a post is due (plus a check
//     every 2 hours). Calling every 5 minutes would keep the Neon database awake all month:
//     the free plan has 100 CU-hours and suspends the database when they run out.
//   - when a member schedules a post here, the Clipo tells the Worker the time (registerDue);
//     the schedule is only accepted if the Worker confirms it.
//
// Other ways, kept for flexibility: SOCIAL_SCHEDULER=1 (a frequent cron elsewhere, e.g. Vercel Pro)
// or any external cron calling every few minutes (its heartbeat turns scheduling on).
// SOCIAL_SCHEDULER=0 turns scheduling on these networks off.

/** An external cron without the Worker is considered alive if it called within this window. */
export const BEAT_WINDOW_MS = 30 * 60_000;

export async function beat(now = Date.now()) {
  await db.put("net-cron", "social", { at: now });
}

export async function lastBeat(): Promise<number | null> {
  const b = await db.get<{ at: number }>("net-cron", "social");
  return typeof b?.at === "number" ? b.at : null;
}

const workerUrl = () => (process.env.SOCIAL_SCHEDULER_URL ?? "").trim().replace(/\/+$/, "");

/** Tells the Worker a post is due at this instant; true only when the Worker confirmed it. */
export async function registerDue(at: Date): Promise<boolean> {
  const url = workerUrl();
  const secret = process.env.CRON_SECRET;
  if (!url || !secret) return false;
  try {
    const r = await fetch(`${url}/agendar`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ at: at.toISOString() }),
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    const j = (await r.json().catch(() => null)) as { ok?: boolean } | null;
    if (!r.ok || !j?.ok) console.error("[agendador] o Worker não confirmou", r.status);
    return r.ok && j?.ok === true;
  } catch (e) {
    console.error("[agendador] Worker sem resposta", String(e));
    return false;
  }
}

/**
 * Can a post on a queue network be accepted for this instant? With the Worker, only after it
 * confirmed the time; otherwise SOCIAL_SCHEDULER=1, or a recent heartbeat of another cron.
 */
export async function scheduleQueued(at: Date, now = Date.now()): Promise<boolean> {
  const flag = process.env.SOCIAL_SCHEDULER;
  if (flag === "0") return false;
  if (workerUrl()) return registerDue(at);
  if (flag === "1") return true;
  const last = await lastBeat();
  return last !== null && now - last < BEAT_WINDOW_MS;
}

/** For the diagnosis: is scheduling on queue networks available here (without registering anything)? */
export async function schedulerReady(now = Date.now()) {
  const flag = process.env.SOCIAL_SCHEDULER;
  if (flag === "0") return false;
  if (workerUrl() && process.env.CRON_SECRET) return true;
  if (flag === "1") return true;
  const last = await lastBeat();
  return last !== null && now - last < BEAT_WINDOW_MS;
}

export const schedulerMode = () => (process.env.SOCIAL_SCHEDULER === "0" ? "desligado" : workerUrl() ? "Cloudflare Worker" : process.env.SOCIAL_SCHEDULER === "1" ? "SOCIAL_SCHEDULER=1" : "cron externo (pulso)");
