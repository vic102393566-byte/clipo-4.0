import "server-only";
import { db } from "../db";
import type { TikTokPostOptions } from "../tiktok-post";
import { seal, unseal } from "./secure";
import { PREFIX, SANDBOX_PREFIX, type DirectAccount, type DirectPlatform, type Identity, type TargetResult, type Tokens } from "./types";

// Accounts and publications of the official integrations, per member.
//  - net-accounts:<uid> → DirectAccount (tokens encrypted)
//  - net-owner          → "<platform>:<externalId>" → uid  (one channel/Page/profile belongs to one member)
//  - net-posts:<uid>    → DirectPost
//  - net-due            → posts with work left (scheduled sends, processing checks), for the cron

const ACC = (uid: string) => `net-accounts:${uid}`;
const POSTS = (uid: string) => `net-posts:${uid}`;
const ownerKey = (platform: string, externalId: string) => `${platform}:${externalId}`;
/** TikTok Sandbox identities have their own owner index: they never block or replace an official account. */
const ownerPlatform = (platform: string, sandbox?: boolean) => (sandbox ? `${platform}-sandbox` : platform);

/** Revoked authorizations are forgotten after this (YouTube API policy: delete within 7 days of revocation). */
export const REVOKED_TTL_MS = 6 * 86_400_000;

export async function listDirect(uid: string, now = Date.now()): Promise<DirectAccount[]> {
  const all = await db.list<DirectAccount>(ACC(uid), 200);
  const stale = all.filter((a) => a.reconnectSince && now - Date.parse(a.reconnectSince) > REVOKED_TTL_MS);
  for (const a of stale) await removeDirect(a);
  return all.filter((a) => !stale.includes(a));
}

export async function getDirect(uid: string, id: string): Promise<DirectAccount | null> {
  const a = await db.get<DirectAccount>(ACC(uid), id);
  return a && a.uid === uid ? a : null;
}

export class OwnedElsewhere extends Error {}

/** Saves (or refreshes) an authorized identity for this member. Refuses one that belongs to another member. */
export async function saveDirect(uid: string, platform: DirectPlatform, who: Identity, tokens: Tokens, opts: { sandbox?: boolean } = {}): Promise<DirectAccount> {
  const sandbox = opts.sandbox === true && platform === "tiktok";
  const key = ownerKey(ownerPlatform(platform, sandbox), who.externalId);
  const owner = await db.get<{ uid: string }>("net-owner", key);
  if (owner && owner.uid !== uid) throw new OwnedElsewhere(key);
  const id = `${sandbox ? SANDBOX_PREFIX : PREFIX[platform]}${who.externalId}`;
  const prev = await db.get<DirectAccount>(ACC(uid), id);
  const acc: DirectAccount = {
    ...who,
    username: who.username || prev?.username || "",
    tokens: undefined,
    id,
    platform,
    uid,
    connectedAt: prev?.connectedAt ?? new Date().toISOString(),
    sealed: seal({ ...tokens, ...(who.tokens ?? {}) }),
    needsReconnection: false,
    reconnectSince: undefined,
    ...(sandbox ? { sandbox: true } : {}),
  };
  await db.put("net-owner", key, { uid });
  await db.put(ACC(uid), id, acc);
  // Meta's data deletion callback names the person by app-scoped id: keep which accounts came from them
  const metaUser = (who.tokens?.metaUser ?? tokens.metaUser) as string | null | undefined;
  if (metaUser) {
    const idx = (await db.get<{ links: { uid: string; id: string }[] }>("meta-user", metaUser)) ?? { links: [] };
    if (!idx.links.some((l) => l.uid === uid && l.id === id)) await db.put("meta-user", metaUser, { links: [...idx.links, { uid, id }] });
  }
  return acc;
}

/** Meta asked to delete a person's data (they removed the app): forget every account and token that came from them. */
export async function forgetMetaUser(metaUser: string): Promise<number> {
  const idx = await db.get<{ links: { uid: string; id: string }[] }>("meta-user", metaUser);
  let n = 0;
  for (const l of idx?.links ?? []) {
    const a = await getDirect(l.uid, l.id);
    if (a) {
      await removeDirect(a);
      n++;
    }
  }
  await db.del("meta-user", metaUser);
  return n;
}

/** Threads asked to delete a person's data (they removed the app): the profile id is the account's own id. */
export async function forgetOwner(platform: DirectPlatform, externalId: string): Promise<number> {
  const owner = await db.get<{ uid: string }>("net-owner", ownerKey(platform, externalId));
  const a = owner ? await getDirect(owner.uid, `${PREFIX[platform]}${externalId}`) : null;
  if (a) await removeDirect(a);
  else await db.del("net-owner", ownerKey(platform, externalId));
  return a ? 1 : 0;
}

export const tokensOf = (a: DirectAccount) => unseal<Tokens>(a.sealed);

export async function updateTokens(a: DirectAccount, tokens: Tokens) {
  const next = { ...a, sealed: seal(tokens), needsReconnection: false };
  await db.put(ACC(a.uid), a.id, next);
  return next;
}

/** Channel name, avatar and followers read again from the network, with the tokens of that check. */
export async function refreshIdentity(a: DirectAccount, who: Pick<Identity, "username" | "name" | "avatar" | "followers">, tokens: Tokens, at = new Date().toISOString()) {
  // a network that no longer returns the handle (TikTok basic fields) keeps the one already saved
  const next: DirectAccount = { ...a, username: who.username || a.username, name: who.name, avatar: who.avatar, followers: who.followers, sealed: seal(tokens), needsReconnection: false, checkedAt: at };
  await db.put(ACC(a.uid), a.id, next);
  return next;
}

/** Members with at least one official account (one channel/Page/profile belongs to one member). */
export async function directOwners(): Promise<string[]> {
  return [...new Set((await db.list<{ uid: string }>("net-owner", 10_000)).map((o) => o.uid).filter(Boolean))];
}

/** The network refused the stored authorization: drop the tokens now, the rest after REVOKED_TTL_MS. */
export async function markReconnect(a: DirectAccount) {
  await db.put(ACC(a.uid), a.id, { ...a, sealed: seal({ access: "" }), needsReconnection: true, reconnectSince: a.reconnectSince ?? new Date().toISOString() });
}

/** Forgets the account and every token of it (YouTube policy: delete on revocation). */
export async function removeDirect(a: DirectAccount) {
  await db.del(ACC(a.uid), a.id);
  const key = ownerKey(ownerPlatform(a.platform, a.sandbox), a.externalId);
  const owner = await db.get<{ uid: string }>("net-owner", key);
  if (owner?.uid === a.uid) await db.del("net-owner", key);
}

/* ---------- publications ---------- */

export type DirectTarget = { platform: DirectPlatform; accountId: string; /** sends tried (retries of temporary refusals) */ attempts?: number; /** next automatic try */ retryAt?: string } & TargetResult;

export type DirectPost = {
  id: string; // "np_…"
  uid: string;
  title: string;
  caption: string;
  /** per-network texts */
  perPlatform?: Partial<Record<string, { title: string; caption: string }>>;
  /** r2://… or https://… (the export) */
  videoRef: string;
  scheduledFor: string | null;
  tiktokPrivacy?: string;
  /** TikTok interactions and commercial disclosure (absent on posts made before them) */
  tiktok?: TikTokPostOptions;
  durationSec?: number;
  youtubePrivacy?: string;
  youtubeMadeForKids?: boolean;
  createdAt: string;
  targets: DirectTarget[];
};

export const getPost = (uid: string, id: string) => db.get<DirectPost>(POSTS(uid), id);
export const listDirectPosts = (uid: string, limit = 200) => db.list<DirectPost>(POSTS(uid), limit);

/** When this post next needs the scheduler: its time, a retry, or a poll of what is processing. */
export function nextWork(p: DirectPost, now = Date.now()) {
  const times = p.targets.flatMap((t) =>
    t.state === "processing" ? [now + 60_000] : t.state === "queued" ? [Date.parse(t.retryAt ?? p.scheduledFor ?? p.createdAt)] : [],
  );
  return new Date(Math.min(...times.filter((x) => Number.isFinite(x)), now + 365 * 86_400_000)).toISOString();
}

export async function savePost(p: DirectPost) {
  await db.put(POSTS(p.uid), p.id, p);
  const open = p.targets.some((t) => t.state === "queued" || t.state === "processing");
  if (open) await db.put("net-due", p.id, { id: p.id, uid: p.uid, at: nextWork(p) });
  else await db.del("net-due", p.id);
}

export async function removePost(p: DirectPost) {
  await db.del(POSTS(p.uid), p.id);
  await db.del("net-due", p.id);
}

export const dueList = () => db.list<{ id: string; uid: string; at: string }>("net-due", 500);
