import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { logLoginDiagnostic } from "./auth-diagnostics";
import { env } from "./env";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export type GoogleIdentity = { email: string; name?: string; picture?: string };

/**
 * Reads the identity from an already-verified Google ID token.
 * The e-mail only counts when Google says it is verified: a missing or
 * malformed `email_verified` is refused (before, only an explicit `false` was).
 */
export function identityFromPayload(payload: JWTPayload): GoogleIdentity | "unverified" {
  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  // Google sends a boolean; some older libraries serialised it as the string "true"
  const verified = payload.email_verified === true || payload.email_verified === "true";
  if (!email || !verified) return "unverified";
  return {
    email,
    name: typeof payload.name === "string" ? payload.name : undefined,
    picture: typeof payload.picture === "string" ? payload.picture : undefined,
  };
}

/** Verifies a Google Identity credential (signature, issuer, audience, expiry, verified e-mail). */
export async function verifyGoogleCredential(credential: string): Promise<GoogleIdentity | "invalid" | "unverified"> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(credential, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.googleClientId,
      algorithms: ["RS256"],
    }));
  } catch (err) {
    // jose's code/claim say which check failed (e.g. "aud") without revealing the token
    const e = err as { code?: string; claim?: string };
    logLoginDiagnostic("google_token_rejected", { code: e.code ?? "unknown", claim: e.claim ?? null });
    return "invalid";
  }
  const identity = identityFromPayload(payload);
  if (identity === "unverified") logLoginDiagnostic("google_email_unverified", { hasEmail: typeof payload.email === "string" });
  return identity;
}
