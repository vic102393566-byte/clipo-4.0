import "server-only";
import { createHash, timingSafeEqual } from "crypto";

/**
 * True only for Vercel Cron (Authorization: Bearer <CRON_SECRET>). Compared in constant time, so the
 * response time does not reveal how much of a guessed secret was right. No CRON_SECRET = always false.
 */
export function isCronRequest(req: Request, secret = process.env.CRON_SECRET): boolean {
  if (!secret) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}
