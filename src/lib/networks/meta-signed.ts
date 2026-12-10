import "server-only";
import { createHmac, timingSafeEqual } from "crypto";

// Meta signed_request (data deletion and deauthorize callbacks): "<signature>.<payload>", both base64url,
// signature = HMAC-SHA256(payload, app secret).

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/** Verifies and decodes a Meta signed_request. Null when the signature does not match. */
export function parseSignedRequest(signed: string, secret: string): { user_id?: string; algorithm?: string } | null {
  const [sig, payload] = signed.split(".", 2);
  if (!sig || !payload || !secret) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const got = b64(sig);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const data = JSON.parse(b64(payload).toString("utf8")) as { user_id?: string; algorithm?: string };
    return data.algorithm?.toUpperCase() === "HMAC-SHA256" ? data : null;
  } catch {
    return null;
  }
}
