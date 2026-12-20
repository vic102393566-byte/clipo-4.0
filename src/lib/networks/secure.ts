import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "crypto";

// Secrets of the official integrations, kept on the server only:
//  - network tokens are encrypted at rest (AES-256-GCM) before they reach the database;
//  - the OAuth "state" is signed, expires in 10 minutes and names the member who started it;
//  - signed media links let a network fetch one export for a limited time.
// The key comes from SOCIAL_TOKEN_KEY (32+ random bytes) or, if absent, is derived from AUTH_SECRET.

function rootKey(purpose: string): Buffer {
  const base = process.env.SOCIAL_TOKEN_KEY || process.env.AUTH_SECRET;
  if (!base) throw new Error("Chave de criptografia ausente (SOCIAL_TOKEN_KEY ou AUTH_SECRET)");
  return Buffer.from(hkdfSync("sha256", Buffer.from(base), Buffer.from("clipo-networks"), Buffer.from(purpose), 32));
}

const b64u = (b: Buffer) => b.toString("base64url");

/** Encrypts a token (or any small JSON) for storage. */
export function seal(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", rootKey("tokens"), iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return `v1.${b64u(iv)}.${b64u(c.getAuthTag())}.${b64u(body)}`;
}

export function unseal<T>(sealed: string): T {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("token inválido");
  const d = createDecipheriv("aes-256-gcm", rootKey("tokens"), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8")) as T;
}

function sign(purpose: string, payload: string) {
  return b64u(createHmac("sha256", rootKey(purpose)).update(payload).digest());
}

function signed<T>(purpose: string, data: T) {
  const payload = b64u(Buffer.from(JSON.stringify(data)));
  return `${payload}.${sign(purpose, payload)}`;
}

function verified<T extends { exp: number }>(purpose: string, token: string, now: number): T | null {
  const [payload, mac] = (token ?? "").split(".");
  if (!payload || !mac) return null;
  const want = Buffer.from(sign(purpose, payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as T;
    return data.exp > now ? data : null;
  } catch {
    return null;
  }
}

export type OAuthState = { uid: string; platform: string; nonce: string; exp: number; verifier?: string; sandbox?: boolean };

/** Signed OAuth state (10 min). The nonce is also stored, so a state is accepted once. */
export function makeState(uid: string, platform: string, extra: { verifier?: string; sandbox?: boolean } = {}, now = Date.now()): { state: string; nonce: string } {
  const nonce = b64u(randomBytes(16));
  return { state: signed("state", { uid, platform, nonce, exp: now + 10 * 60_000, ...extra } satisfies OAuthState), nonce };
}

export const readState = (state: string, now = Date.now()) => verified<OAuthState>("state", state, now);

/** PKCE pair (TikTok requires it for web; harmless elsewhere). */
export function pkce() {
  const verifier = b64u(randomBytes(48));
  return { verifier, challenge: b64u(createHash("sha256").update(verifier).digest()) };
}

export type MediaGrant = { key: string; exp: number };
/** A link token that lets a network download one stored export until `exp`. */
export const mediaToken = (key: string, ttlMs: number, now = Date.now()) => signed("media", { key, exp: now + ttlMs } satisfies MediaGrant);
export const readMediaToken = (token: string, now = Date.now()) => verified<MediaGrant>("media", token, now);
