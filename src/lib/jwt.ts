import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "clipo_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

export type Role = "member" | "admin" | "demo";

/** How the person proved who they are. Every session carries it. */
export type AuthMethod = "google" | "email_code" | "demo";
const METHODS: readonly AuthMethod[] = ["google", "email_code", "demo"];

/**
 * Session format version. Version 2 (December 2026) closes the old e-mail-only login:
 * every token signed before it (no `sv`, no audience, no method) is refused, so sessions that
 * the vulnerable flow may have issued end at the first request after the release, without
 * changing AUTH_SECRET. Raise it again to sign everyone out on purpose.
 */
export const SESSION_VERSION = 2;

export type Session = {
  uid: string;
  email: string;
  name: string;
  picture?: string;
  role: Role;
  /** How this session was opened (Google, e-mail code or demo). Always present on a verified session. */
  amr?: AuthMethod;
  /** When the token was signed (seconds). Older than a revocation = rejected. */
  iat?: number;
};

const ALG = "HS256";

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET não configurado");
  return new TextEncoder().encode(secret);
}

/**
 * Tokens are bound to the deployment environment, so a session signed by a
 * Preview deployment is refused by Production even if both share AUTH_SECRET.
 */
export function sessionAudience() {
  return `clipo:${process.env.VERCEL_ENV || "local"}`;
}

export async function signSession(session: Session & { amr: AuthMethod }) {
  // iat is always set fresh by setIssuedAt
  if (!METHODS.includes(session.amr as AuthMethod)) throw new Error("sessão sem método de login");
  const claims: Record<string, unknown> = { ...session, sv: SESSION_VERSION };
  delete claims.iat;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: ALG })
    .setIssuedAt()
    .setAudience(sessionAudience())
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(key());
}

export async function verifySession(token?: string | null): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: [ALG] });
    // older formats (no version, no audience, no method) are refused: see SESSION_VERSION
    if (payload.sv !== SESSION_VERSION) return null;
    if (payload.aud !== sessionAudience()) return null;
    if (!METHODS.includes(payload.amr as AuthMethod)) return null;
    if (typeof payload.uid !== "string" || typeof payload.email !== "string") return null;
    const role: Role = payload.role === "admin" || payload.role === "demo" ? payload.role : "member";
    return {
      uid: payload.uid,
      email: payload.email,
      name: String(payload.name ?? ""),
      picture: typeof payload.picture === "string" ? payload.picture : undefined,
      role,
      amr: payload.amr as AuthMethod,
      iat: typeof payload.iat === "number" ? payload.iat : undefined,
    };
  } catch {
    return null;
  }
}
