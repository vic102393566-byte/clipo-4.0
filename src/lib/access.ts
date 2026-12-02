import "server-only";
import { isAdminEmail } from "./admin-emails";
import { env } from "./env";
import type { Session } from "./jwt";
import { getMember, hasAccess, normalizeEmail, sessionRevoked } from "./members";

// A signed session cookie lasts 30 days, but a subscription can end at any
// moment (refund, chargeback, cancellation, admin revoke). Every request
// re-checks the member record, with a short in-memory cache so a page that
// calls getSession() several times costs a single lookup.
// The member record also carries `sessionsRevokedAt`: tokens signed before it
// are refused even when the account has access again ("sair de todos os
// aparelhos", or a refund followed by a new purchase).

export type AccessVerdict =
  | { ok: true; session: Session }
  | { ok: false; reason: "demo_disabled" | "no_access" | "revoked" };

type Decision = { verdict: AccessVerdict; revokedAt?: number };

const TTL_MS = 60_000;
// shared through globalThis: the proxy and the route handlers are bundled as
// separate module instances, and a webhook's invalidation must reach both.
// Across serverless instances the TTL bounds how long a revoked session lives.
const shared = globalThis as unknown as { __clipoAccessCache?: Map<string, { at: number; decision: Decision }> };
const cache = (shared.__clipoAccessCache ??= new Map());

/** Forget cached verdicts (after a webhook or an admin change, and in tests). */
export function invalidateAccess(email?: string) {
  if (email) {
    const id = normalizeEmail(email);
    for (const key of cache.keys()) if (key.endsWith(`|${id}`)) cache.delete(key);
  } else cache.clear();
}

async function decide(session: Session): Promise<Decision> {
  if (session.role === "demo") {
    return { verdict: env.demoMode ? { ok: true, session } : { ok: false, reason: "demo_disabled" } };
  }
  const email = normalizeEmail(session.email);
  const member = await getMember(email);
  const revokedAt = member?.sessionsRevokedAt;
  // admins are whoever ADMIN_EMAILS says today, not whoever it said at login
  if (isAdminEmail(email, env.adminEmails)) return { verdict: { ok: true, session: { ...session, role: "admin" } }, revokedAt };
  if (!hasAccess(member)) return { verdict: { ok: false, reason: "no_access" } };
  return { verdict: { ok: true, session: { ...session, role: "member" } }, revokedAt };
}

/** Applies a (possibly cached) decision to this particular token. */
function apply(session: Session, { verdict, revokedAt }: Decision): AccessVerdict {
  if (!verdict.ok) return verdict;
  if (sessionRevoked({ sessionsRevokedAt: revokedAt }, session.iat)) return { ok: false, reason: "revoked" };
  return { ok: true, session: { ...session, role: verdict.session.role } };
}

/**
 * Confirms a verified session still has access and returns it with the
 * current role. If the store cannot be reached the session is kept (an
 * outage must not log everyone out), and nothing is cached.
 */
export async function revalidateSession(session: Session, now = Date.now()): Promise<AccessVerdict> {
  const key = `${session.role}|${normalizeEmail(session.email)}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) return apply(session, hit.decision);
  let decision: Decision;
  try {
    decision = await decide(session);
  } catch (err) {
    console.warn("access check failed, keeping session", err);
    return { ok: true, session };
  }
  cache.set(key, { at: now, decision });
  return apply(session, decision);
}
