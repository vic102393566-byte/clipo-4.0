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
