import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "./env";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export type GoogleIdentity = { email: string; name?: string; picture?: string };

/** Verifies a Google Identity credential; null when invalid or the e-mail is not verified. */
export async function verifyGoogleCredential(credential: string): Promise<GoogleIdentity | "invalid" | "unverified"> {
  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(credential, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.googleClientId,
    }));
  } catch {
    return "invalid";
  }
  const email = typeof payload.email === "string" ? payload.email : "";
  if (!email || payload.email_verified === false) return "unverified";
  return {
    email,
    name: typeof payload.name === "string" ? payload.name : undefined,
    picture: typeof payload.picture === "string" ? payload.picture : undefined,
  };
}
