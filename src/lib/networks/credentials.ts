// Credentials of the official integrations, read from the environment.
// Values pasted into the Vercel panel often carry a line break, spaces or the
// quotes of a .env file. The networks then reject the request with an error
// such as "client_key" (TikTok) even though the key is right. Keys and secrets
// never contain spaces or quotes, so both are dropped here.

export function cleanCredential(raw: string | undefined | null) {
  let v = (raw ?? "").trim();
  if (v.length >= 2 && /^(["'`])[\s\S]*\1$/.test(v)) v = v.slice(1, -1);
  return v.replace(/[\s\u200B-\u200D\uFEFF]+/g, "");
}

/** First non-empty credential among the names (e.g. YOUTUBE_CLIENT_ID, then NEXT_PUBLIC_GOOGLE_CLIENT_ID). */
export function cred(...names: string[]) {
  for (const n of names) {
    const v = cleanCredential(process.env[n]);
    if (v) return v;
  }
  return "";
}

/** For the diagnosis: which variable is used and whether its raw value needed cleaning. */
export function credInfo(...names: string[]): { name: string | null; present: boolean; cleaned: boolean; length: number } {
  for (const n of names) {
    const raw = process.env[n];
    const v = cleanCredential(raw);
    if (v) return { name: n, present: true, cleaned: v !== raw, length: v.length };
  }
  return { name: null, present: false, cleaned: false, length: 0 };
}

/** Networks SOCIAL_DIRECT_EXTRA may turn on: only the ones added later, never those already in use. */
export const EXTRA_NETWORKS = ["linkedin", "threads", "pinterest"] as const;

/**
 * Official integrations the owner turned on: SOCIAL_DIRECT (all networks) plus SOCIAL_DIRECT_EXTRA, which
 * activates LinkedIn, Threads and Pinterest without editing the variable that runs YouTube, Meta and TikTok.
 * A listed network still needs its credentials (each provider's configured()).
 */
export function directList(source: Record<string, string | undefined> = process.env): Set<string> {
  const split = (v?: string) => (v ?? "").split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out = new Set(split(source.SOCIAL_DIRECT));
  for (const p of split(source.SOCIAL_DIRECT_EXTRA)) if ((EXTRA_NETWORKS as readonly string[]).includes(p)) out.add(p);
  return out;
}
