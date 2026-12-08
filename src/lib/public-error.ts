// Errors shown to customers are plain Portuguese with a next step. Provider
// names, status codes, keys and raw API text stay out of their screen; the
// administrator still gets the technical detail (field "detail") to diagnose.

const TECHNICAL = /groq|anthropic|claude|openai|eleven ?labs|zernio|vercel|cloudflare|\br2\b|api[_ ]?key|\bkey\b|token|secret|configur|\b[45]\d\d\b|https?:\/\/|[{}[\]]|ECONN|ETIMEDOUT|fetch failed|undefined|null|TypeError|stack/i;

/** True when a message would expose technical details (provider, code, URL, key, JSON). */
export const isTechnical = (message: string) => TECHNICAL.test(message);

/** `{ error }` for the customer; plus `{ detail }` with the raw message for an administrator. */
export function publicError(err: unknown, fallback: string, session?: { role?: string } | null): { error: string; detail?: string } {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const error = raw && !isTechnical(raw) ? raw : fallback;
  return session?.role === "admin" && raw && raw !== error ? { error, detail: raw.slice(0, 300) } : { error };
}
