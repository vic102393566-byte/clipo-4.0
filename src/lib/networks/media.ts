import "server-only";
import { presignGet } from "../r2";
import { countOps, isR2Ref, keyOfRef, ownedObject, requireR2 } from "../storage";
import { mediaToken } from "./secure";

// Links to a member's export for the networks. R2 stays private: each link is
// signed and expires. Only this member's own objects can be signed.

/** A signed download URL of the export (networks that download by URL, and our own streaming). */
export async function signedMediaUrl(uid: string, ref: string, ttlSec = 6 * 3600) {
  if (!isR2Ref(ref)) return ref;
  const obj = await ownedObject(uid, keyOfRef(ref));
  await countOps(0, 1);
  return presignGet(requireR2(), obj.key, ttlSec);
}

/**
 * TikTok downloads only from a domain verified in its developer portal, without redirects:
 * a link on Clipo's own domain that streams the export (api/social/media/[token]).
 */
export async function pullUrl(uid: string, ref: string, origin: string, ttlMs = 2 * 3600_000) {
  if (!isR2Ref(ref)) return ref;
  const obj = await ownedObject(uid, keyOfRef(ref));
  const base = (process.env.SOCIAL_MEDIA_ORIGIN || process.env.SOCIAL_OAUTH_ORIGIN || origin).replace(/\/+$/, "");
  return `${base}/api/social/media/${mediaToken(obj.key, ttlMs)}`;
}
