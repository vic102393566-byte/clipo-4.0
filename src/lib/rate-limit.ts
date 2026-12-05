import "server-only";
import { createHmac } from "crypto";
import { db } from "./db";

/** Fixed-window counter per key (hashed). Returns false when the limit is reached. */
export async function rateLimit(scope: string, key: string, max: number, windowMs: number, now = Date.now()) {
  const id = `${scope}:${createHmac("sha256", process.env.AUTH_SECRET ?? "clipo").update(key).digest("hex").slice(0, 32)}`;
  const doc = await db.get<{ at: number[] }>("rate_limits", id);
  const recent = (doc?.at ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  await db.put("rate_limits", id, { at: [...recent, now] });
  return true;
}

/**
 * Per-member hourly cap on AI routes: a double click, a stuck loop or a script can't
 * burn paid credits (ElevenLabs) or the free quotas (Groq) the whole app shares.
 */
const AI_LIMITS = { voice: 30, music: 10, copy: 120, clips: 60, style: 20, translate: 30 } as const;
export type AiScope = keyof typeof AI_LIMITS;

export async function aiRateLimit(session: { uid: string; role: string }, scope: AiScope) {
  const max = AI_LIMITS[scope] * (session.role === "admin" ? 5 : 1);
  if (await rateLimit(`ai-${scope}`, session.uid, max, 60 * 60_000)) return null;
  const { NextResponse } = await import("next/server");
  return NextResponse.json({ error: "Muitas solicitações em pouco tempo. Tente de novo daqui a alguns minutos.", code: "rate_limited" }, { status: 429 });
}
