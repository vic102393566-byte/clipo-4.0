import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "clipo_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

export type Role = "member" | "admin" | "demo";

export type Session = {
  uid: string;
  email: string;
  name: string;
  picture?: string;
  role: Role;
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

export async function signSession(session: Session) {
  // iat is always set fresh by setIssuedAt
  const claims: Record<string, unknown> = { ...session };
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
    // tokens signed before this check existed carry no audience and expire on their own (≤ 30 days)
    if (payload.aud !== undefined && payload.aud !== sessionAudience()) return null;
    if (typeof payload.uid !== "string" || typeof payload.email !== "string") return null;
    const role: Role = payload.role === "admin" || payload.role === "demo" ? payload.role : "member";
    return {
      uid: payload.uid,
      email: payload.email,
      name: String(payload.name ?? ""),
      picture: typeof payload.picture === "string" ? payload.picture : undefined,
      role,
      iat: typeof payload.iat === "number" ? payload.iat : undefined,
    };
  } catch {
    return null;
  }
}
