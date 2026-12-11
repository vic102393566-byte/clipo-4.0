import "server-only";
import { randomUUID } from "crypto";
import { db } from "./db";
import { env } from "./env";
import { userFolder } from "./folders";
import { deleteObject, headObject, r2Config, SAFE_KEY, type R2Config } from "./r2";

// Storage guard for the Cloudflare R2 free tier.
//
//  - A hard global cap (9 GB by default, under the 10 GB free tier) counts every
//    stored object AND every upload in progress (reservations). A reservation is
//    written first and the total is re-read after it, so two simultaneous uploads
//    can at worst both be refused, never both accepted past the cap.
//  - Every object belongs to one user: keys live under u/<opaque user folder>/,
//    and the ledger row records the owner. Reads and deletes check both.
//  - Operations are counted per month (class A: uploads; class B: reads/HEAD),
//    as the app's own estimate of R2 usage — Cloudflare's dashboard is the
//    authoritative source.
//  - Abandoned uploads (reservation expired, never completed) are removed.

export const GB = 1024 ** 3;
export const STORAGE_CAP = Math.round(Number(process.env.R2_CAP_GB ?? 9) * GB);
export const FREE_TIER = { bytes: 10 * GB, classA: 1_000_000, classB: 10_000_000 };
export const MAX_OBJECT = 4 * GB;
export const RESERVATION_TTL_MS = 30 * 60_000;
const ALERT_LEVELS = [0.7, 0.9] as const;

export type Kind = "videos" | "exports" | "thumbs";
export type StoredObject = { key: string; uid: string; size: number; kind: Kind; type: string; createdAt: string };
export type Reservation = { id: string; key: string; uid: string; size: number; kind: Kind; type: string; expiresAt: number };
type Ops = { month: string; classA: number; classB: number; alerts: string[] };

const OBJ = "r2-objects";
const RES = "r2-reservations";
const OPS = "r2-ops";
const BIG = 100_000;

export type Provider = "r2" | "blob" | null;
export function storageProvider(): Provider {
  if (r2Config()) return "r2";
  if (env.blobToken) return "blob";
  return null;
}
export function requireR2(): R2Config {
  const cfg = r2Config();
  if (!cfg) throw new StorageError("O armazenamento na nuvem não está disponível no momento.", 503);
  return cfg;
}

export class StorageError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}

/** "r2://u/…/videos/x.mp4" is how a private R2 object is referenced inside projects. */
export const R2_SCHEME = "r2://";
export const isR2Ref = (u: unknown): u is string => typeof u === "string" && u.startsWith(R2_SCHEME);
export const keyOfRef = (ref: string) => ref.slice(R2_SCHEME.length);

const month = (d = new Date()) => d.toISOString().slice(0, 7);

async function readOps(): Promise<Ops> {
  const m = month();
  const o = await db.get<Ops>(OPS, m);
  return o ?? { month: m, classA: 0, classB: 0, alerts: [] };
}
/** Approximate counter (the store has no atomic increment): good enough for an early warning. */
export async function countOps(classA: number, classB: number) {
  const o = await readOps();
  o.classA += classA;
  o.classB += classB;
  await db.put(OPS, o.month, o);
  return o;
}

export function safeName(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(-60) || "arquivo"
  );
}

export const ownKeyPrefix = (uid: string) => `u/${userFolder(uid)}/`;

export function assertOwnKey(uid: string, key: string) {
  if (!SAFE_KEY.test(key) || !key.startsWith(ownKeyPrefix(uid))) throw new StorageError("Arquivo não encontrado.", 404);
}

const ALLOWED: Record<Kind, RegExp> = {
  videos: /^video\/(mp4|quicktime|webm|x-matroska|x-m4v|3gpp)$/,
  exports: /^video\/(mp4|webm|quicktime)$/,
  thumbs: /^image\/(jpeg|png|webp)$/,
};
const LIMITS: Record<Kind, number> = { videos: MAX_OBJECT, exports: 2 * GB, thumbs: 5 * 1024 * 1024 };

/** Bytes stored + bytes reserved by uploads in progress (expired reservations are cleaned first). */
export async function usage(now = Date.now()) {
  await sweepExpired(now);
  const [objects, reservations] = await Promise.all([db.list<StoredObject>(OBJ, BIG), db.list<Reservation>(RES, BIG)]);
  const stored = objects.reduce((s, o) => s + (o.size || 0), 0);
  const reserved = reservations.filter((r) => r.expiresAt > now).reduce((s, r) => s + r.size, 0);
  return { stored, reserved, total: stored + reserved, objects: objects.length, uploading: reservations.length };
}

/** Removes reservations whose upload never completed, and the half-uploaded object if any. */
export async function sweepExpired(now = Date.now()) {
  const res = await db.list<Reservation>(RES, BIG);
  const cfg = r2Config();
  let removed = 0;
  for (const r of res) {
    if (r.expiresAt > now) continue;
    const committed = await db.get<StoredObject>(OBJ, r.key);
    if (!committed && cfg) {
      // the object may exist (the browser finished but never called /complete): delete it, it is not in any project
      await deleteObject(cfg, r.key).catch(() => {});
    }
    await db.del(RES, r.id);
    removed++;
  }
  return removed;
}

/** Step 1 of an upload: checks type, size and the global cap, then holds the space. */
export async function reserve(uid: string, input: { kind: Kind; name: string; size: number; type: string }, now = Date.now()) {
  const { kind } = input;
  if (!(kind in ALLOWED)) throw new StorageError("Tipo de arquivo inválido.");
  const type = String(input.type || "").toLowerCase().split(";")[0].trim();
  if (!ALLOWED[kind].test(type)) throw new StorageError("Formato não aceito para este envio.", 415);
  const size = Math.floor(Number(input.size));
  if (!Number.isFinite(size) || size <= 0) throw new StorageError("Tamanho inválido.");
  if (size > LIMITS[kind]) throw new StorageError(`Arquivo grande demais (limite de ${Math.round(LIMITS[kind] / 1024 ** 2)} MB).`, 413);

  const before = await usage(now);
  if (before.total + size > STORAGE_CAP) throw capError(before.total, size);

  const id = randomUUID();
  const key = `${ownKeyPrefix(uid)}${kind}/${id.slice(0, 8)}-${safeName(input.name)}`;
  const r: Reservation = { id, key, uid, size, kind, type, expiresAt: now + RESERVATION_TTL_MS };
  await db.put(RES, id, r);
  // re-check with every reservation written so far (concurrent uploads included)
  const after = await usage(now);
  if (after.total > STORAGE_CAP) {
    await db.del(RES, id);
    throw capError(after.total - size, size);
  }
  await countOps(1, 0);
  await maybeAlert(after.total);
  return r;
}

function capError(used: number, size: number) {
  const free = Math.max(0, STORAGE_CAP - used);
  return new StorageError(
    `O armazenamento na nuvem do Clipo está no limite de segurança (${(STORAGE_CAP / GB).toFixed(0)} GB). Livre agora: ${(free / 1024 ** 2).toFixed(0)} MB; este arquivo tem ${(size / 1024 ** 2).toFixed(0)} MB. Exclua projetos antigos ou envie mais tarde.`,
    507,
    "storage_full",
  );
}

/** Step 2: the browser says the upload finished. The real size is checked on R2 before it counts. */
export async function complete(uid: string, reservationId: string) {
  const r = await db.get<Reservation>(RES, reservationId);
  if (!r || r.uid !== uid) throw new StorageError("Envio não encontrado ou expirado.", 404);
  const cfg = requireR2();
  const head = await headObject(cfg, r.key);
  await countOps(0, 1);
  if (!head) throw new StorageError("O arquivo não chegou à nuvem. Tente enviar de novo.", 409);
  if (head.size !== r.size) {
    await deleteObject(cfg, r.key).catch(() => {});
    await db.del(RES, r.id);
    throw new StorageError("O arquivo enviado não confere com o que foi reservado.", 409);
  }
  const obj: StoredObject = { key: r.key, uid, size: head.size, kind: r.kind, type: r.type, createdAt: new Date().toISOString() };
  await db.put(OBJ, r.key, obj);
  await db.del(RES, r.id);
  return obj;
}

/** Records an object written by the server itself (link import), after its reservation. */
export async function commitServerUpload(r: Reservation, size: number) {
  const obj: StoredObject = { key: r.key, uid: r.uid, size, kind: r.kind, type: r.type, createdAt: new Date().toISOString() };
  await db.put(OBJ, r.key, obj);
  await db.del(RES, r.id);
  return obj;
}
export const dropReservation = (id: string) => db.del(RES, id);

/** Ownership-checked lookup. */
export async function ownedObject(uid: string, key: string) {
  assertOwnKey(uid, key);
  const o = await db.get<StoredObject>(OBJ, key);
  if (!o || o.uid !== uid) throw new StorageError("Arquivo não encontrado.", 404);
  return o;
}

/** Ownership-checked delete: frees the space in the ledger. */
export async function removeObject(uid: string, key: string) {
  const o = await ownedObject(uid, key);
  await deleteObject(requireR2(), o.key);
  await db.del(OBJ, o.key);
  return o;
}

/** Usage summary for the admin panel, with the alert level. */
export async function storageReport(now = Date.now()) {
  const u = await usage(now);
  const ops = await readOps();
  const level = (x: number) => (x >= 0.9 ? "crítico" : x >= 0.7 ? "atenção" : "ok");
  return {
    provider: storageProvider(),
    capBytes: STORAGE_CAP,
    freeTierBytes: FREE_TIER.bytes,
    ...u,
    capShare: u.total / STORAGE_CAP,
    level: level(u.total / STORAGE_CAP),
    ops: {
      month: ops.month,
      classA: ops.classA,
      classB: ops.classB,
      classAShare: ops.classA / FREE_TIER.classA,
      classBShare: ops.classB / FREE_TIER.classB,
      level: level(Math.max(ops.classA / FREE_TIER.classA, ops.classB / FREE_TIER.classB)),
      note: "Contagem do próprio Clipo (estimativa). O painel da Cloudflare é a fonte oficial.",
    },
    alerts: ops.alerts,
  };
}

/** Logs (and remembers) when the stored total crosses 70% / 90% of the cap. */
async function maybeAlert(total: number) {
  const share = total / STORAGE_CAP;
  const hit = ALERT_LEVELS.filter((l) => share >= l).pop();
  if (!hit) return;
  const o = await readOps();
  const tag = `storage-${Math.round(hit * 100)}`;
  if (o.alerts.includes(tag)) return;
  o.alerts.push(tag);
  await db.put(OPS, o.month, o);
  console.warn(`[clipo] armazenamento R2 em ${Math.round(share * 100)}% do limite de segurança`);
}

/**
 * Space still held by free trials that ended more than a week ago (members who did not subscribe).
 * Read only: nothing is deleted automatically, the administrator decides (see the admin panel).
 */
export async function idleTrialStorage(now = Date.now(), graceMs = 7 * 86_400_000) {
  const { getMember, getUser } = await import("./members");
  const { trialState } = await import("./trial");
  const objects = await db.list<StoredObject>(OBJ, BIG);
  const byUid = new Map<string, number>();
  for (const o of objects) byUid.set(o.uid, (byUid.get(o.uid) ?? 0) + (o.size || 0));
  let members = 0;
  let bytes = 0;
  for (const [uid, size] of byUid) {
    const user = await getUser(uid).catch(() => null);
    const m = await getMember(user?.email ?? uid).catch(() => null);
    const t = trialState(m, now);
    if (!t?.expired || now - Date.parse(t.endsAt) < graceMs) continue;
    members++;
    bytes += size;
  }
  return { members, bytes };
}
