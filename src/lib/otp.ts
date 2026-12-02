import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { db } from "./db";
import { normalizeEmail } from "./members";

// One-time login codes: proof that whoever types an e-mail can read it.
// Only an HMAC of the code is stored; codes expire, are single-use and
// allow a handful of attempts; sending is rate-limited per address.

export const CODE_TTL_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 5;
export const RESEND_GAP_MS = 45_000;
export const MAX_SENDS_PER_HOUR = 5;

type CodeDoc = { hash: string; expiresAt: number; attempts: number; sends: number[] };

const COL = "login_codes";

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET não configurado");
  return secret;
}

const digest = (email: string, code: string) => createHmac("sha256", key()).update(`${email}:${code}`).digest("hex");

export type IssueResult = { ok: true; code: string } | { ok: false; reason: "too_soon" | "too_many"; retryInSec: number };

/** Creates a new code for the address (replacing any previous one), unless sending is rate-limited. */
export async function issueLoginCode(rawEmail: string, now = Date.now()): Promise<IssueResult> {
  const email = normalizeEmail(rawEmail);
  const prev = await db.get<CodeDoc>(COL, email);
  const sends = (prev?.sends ?? []).filter((t) => now - t < 3_600_000);
  const last = sends[sends.length - 1];
  if (last !== undefined && now - last < RESEND_GAP_MS) {
    return { ok: false, reason: "too_soon", retryInSec: Math.ceil((RESEND_GAP_MS - (now - last)) / 1000) };
  }
  if (sends.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, reason: "too_many", retryInSec: Math.ceil((3_600_000 - (now - sends[0])) / 1000) };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.put<CodeDoc>(COL, email, { hash: digest(email, code), expiresAt: now + CODE_TTL_MS, attempts: 0, sends: [...sends, now] });
  return { ok: true, code };
}

export type VerifyResult = { ok: true } | { ok: false; reason: "missing" | "expired" | "locked" | "wrong"; attemptsLeft?: number };

/** Checks a code; a correct code is consumed, wrong ones count toward the limit. */
export async function verifyLoginCode(rawEmail: string, rawCode: string, now = Date.now()): Promise<VerifyResult> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.replace(/\D/g, "");
  const doc = await db.get<CodeDoc>(COL, email);
  if (!doc || !doc.hash) return { ok: false, reason: "missing" };
  if (now > doc.expiresAt) return { ok: false, reason: "expired" };
  if (doc.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "locked" };
  const a = Buffer.from(digest(email, code.padStart(6, "0").slice(-6)), "hex");
  const b = Buffer.from(doc.hash, "hex");
  if (code.length === 6 && a.length === b.length && timingSafeEqual(a, b)) {
    // keep the send history (rate limit) but burn the code
    await db.put<CodeDoc>(COL, email, { ...doc, hash: "", expiresAt: 0 });
    return { ok: true };
  }
  const attempts = doc.attempts + 1;
  await db.put<CodeDoc>(COL, email, { ...doc, attempts });
  return attempts >= MAX_ATTEMPTS ? { ok: false, reason: "locked" } : { ok: false, reason: "wrong", attemptsLeft: MAX_ATTEMPTS - attempts };
}
