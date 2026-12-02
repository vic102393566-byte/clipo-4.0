// Where to go after login. `next` comes from the URL (?next=…), so anyone can
// craft it: only same-site paths are allowed. "//evil.com", "/\evil.com",
// "https://evil.com" and "javascript:" all fall back to the default.

const PROBE_ORIGIN = "https://clipo.invalid";

export function safeNextPath(next: unknown, fallback: string): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 2048) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  // backslashes and control characters are normalised by browsers into "//host"
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return fallback;
  try {
    const url = new URL(next, PROBE_ORIGIN);
    if (url.origin !== PROBE_ORIGIN) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
