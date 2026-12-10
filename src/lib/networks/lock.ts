import "server-only";
import { db } from "../db";

/**
 * A short lock: true for exactly one caller until it expires (prevents double sends).
 * Atomic on Postgres (one INSERT … ON CONFLICT … WHERE expired); a read-then-write on the local file store.
 */
export async function claim(col: string, id: string, ttlMs: number): Promise<boolean> {
  if (db.claim) return db.claim(col, id, ttlMs);
  const cur = await db.get<{ exp: number }>(col, id);
  if (cur && cur.exp > Date.now()) return false;
  await db.put(col, id, { exp: Date.now() + ttlMs });
  return true;
}

export const release = (col: string, id: string) => db.del(col, id);
