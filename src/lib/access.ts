import "server-only";
import { env } from "./env";
import type { Session } from "./jwt";
import { getMember, hasAccess, normalizeEmail } from "./members";

// A signed session cookie lasts 30 days, but a subscription can end at any
// moment (refund, chargeback, cancellation, admin revoke). Every request
// re-checks the member record, with a short in-memory cache so a page that
// calls getSession() several times costs a single lookup.

export type AccessVerdict =
  | { ok: true; session: Session }
  | { ok: false; reason: "demo_disabled" | "no_access" };

const TTL_MS = 60_000;
// shared through globalThis: the proxy and the route handlers are bundled as
// separate module instances, and a webhook's invalidation must reach both.
// Across serverless instances the TTL bounds how long a revoked session lives.
const shared = globalThis as unknown as { __clipoAccessCache?: Map<string, { at: number; verdict: AccessVerdict }> };
const cache = (shared.__clipoAccessCache ??= new Map());

/** Forget cached verdicts (after a webhook or an admin change, and in tests). */
export function invalidateAccess(email?: string) {
  if (email) {
    const id = normalizeEmail(email);
    for (const key of cache.keys()) if (key.endsWith(`|${id}`)) cache.delete(key);
  } else cache.clear();
}

async function decide(session: Session): Promise<AccessVerdict> {
  if (session.role === "demo") {
    return env.demoMode ? { ok: true, session } : { ok: false, reason: "demo_disabled" };
  }
  const email = normalizeEmail(session.email);
  // admins are whoever ADMIN_EMAILS says today, not whoever it said at login
  if (env.adminEmails.includes(email)) return { ok: true, session: { ...session, role: "admin" } };
  const member = await getMember(email);
  if (!hasAccess(member)) return { ok: false, reason: "no_access" };
  return { ok: true, session: { ...session, role: "member" } };
}

/**
 * Confirms a verified session still has access and returns it with the
 * current role. If the store cannot be reached the session is kept (an
 * outage must not log everyone out), and nothing is cached.
 */
export async function revalidateSession(session: Session, now = Date.now()): Promise<AccessVerdict> {
  const key = `${session.role}|${normalizeEmail(session.email)}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) {
    return hit.verdict.ok ? { ok: true, session: { ...session, role: hit.verdict.session.role } } : hit.verdict;
  }
  let verdict: AccessVerdict;
  try {
    verdict = await decide(session);
  } catch (err) {
    console.warn("access check failed, keeping session", err);
    return { ok: true, session };
  }
  cache.set(key, { at: now, verdict });
  return verdict;
}
