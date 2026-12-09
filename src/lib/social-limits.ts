import "server-only";
import { db } from "./db";
import { planById } from "./plans";
import type { Session } from "./session";
import { planOf } from "./usage";

// Account limit of the member's Clipo plan (Criador 1, Pro 3, Agência 10; members who subscribed
// before the current terms keep 2/5/15),
// enforced on the server. A connection is "reserved" while the member is on
// the network's login page, so two tabs (or a double click) cannot both pass
// the check and end up above the plan. The reservation ends when the account
// shows up, or after a few minutes if the member gives up.

export const PENDING_TTL_MS = 3 * 60_000;
type Pending = { at: number; base: number; platform: string };
const locks = new Map<string, Promise<unknown>>();

/** Runs `fn` alone for this member on this instance (the db check+write below is then not interleaved). */
async function serial<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(uid) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  locks.set(uid, run);
  try {
    return await run;
  } finally {
    if (locks.get(uid) === run) locks.delete(uid);
  }
}

export async function accountLimit(session: Session): Promise<{ limit: number | null; plan: string }> {
  const plan = await planOf(session);
  const p = planById(plan.id);
  return { limit: plan.unlimited ? null : plan.accounts, plan: plan.trial ? `${p.name} (teste)` : p.name };
}

const live = (list: Pending[], have: number, now: number) => list.filter((p) => now - p.at < PENDING_TTL_MS && have <= p.base);

/** Pending connections that still hold a slot. */
export async function pendingConnections(uid: string, have: number, now = Date.now()) {
  const doc = await db.get<{ list: Pending[] }>("social-pending", uid);
  return live(doc?.list ?? [], have, now);
}

export type LimitCheck = { ok: true } | { ok: false; used: number; pending: number; limit: number };

/** Reserves one slot for a new connection, or says why not. `have` = accounts connected right now. */
export function reserveConnection(uid: string, have: number, limit: number | null, platform: string, now = Date.now()): Promise<LimitCheck & { at?: number }> {
  return serial(uid, async () => {
    const list = await pendingConnections(uid, have, now);
    if (limit !== null && have + list.length >= limit) return { ok: false, used: have, pending: list.length, limit };
    await db.put("social-pending", uid, { list: [...list, { at: now, base: have, platform }].slice(-20) });
    return { ok: true, at: now };
  });
}

/** Gives back a slot reserved for a connection that could not even start (login page not reached). */
export function releaseConnection(uid: string, platform: string, at: number) {
  return serial(uid, async () => {
    const doc = await db.get<{ list: Pending[] }>("social-pending", uid);
    if (!doc) return;
    await db.put("social-pending", uid, { list: doc.list.filter((p) => !(p.at === at && p.platform === platform)) });
  });
}

/** Ids allowed to publish: the first `limit` distinct identities in connection order (a channel connected
 *  on both providers uses one slot, and both of its entries stay allowed). */
export function allowedIds<T extends { platform: string; username?: string; name?: string; id: string }>(list: T[], limit: number | null) {
  if (limit === null) return new Set(list.map((a) => a.id));
  const keep = new Set(distinctAccounts(list).slice(0, limit).map((a) => identityKey(a)));
  return new Set(list.filter((a) => keep.has(identityKey(a))).map((a) => a.id));
}

const identityKey = (a: { platform: string; username?: string; id: string }) => {
  const u = (a.username ?? "").replace(/^@/, "").trim().toLowerCase();
  return u ? `${a.platform}:${u}` : `id:${a.id}`;
};

/** One identity per network account: the same channel connected through Zernio and the official
 *  integration (during a migration) counts once toward the plan. */
export function distinctAccounts<T extends { platform: string; username?: string; name?: string; id: string }>(list: T[]) {
  const seen = new Set<string>();
  return list.filter((a) => {
    const k = identityKey(a);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Usage numbers shown on the Connections screen. */
export function usageOf(ids: string[], limit: number | null, pending = 0) {
  const used = ids.length;
  return {
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used - pending),
    // accounts past the limit (connected in parallel, or after a downgrade) stay listed but do not publish
    overLimit: limit === null ? [] : ids.slice(limit),
  };
}
