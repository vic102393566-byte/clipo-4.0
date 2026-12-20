// The Clipo's public address: canonical links, sitemap and robots.txt point here.
// NEXT_PUBLIC_SITE_URL wins (set in Production); otherwise Vercel's production domain
// for this project; otherwise the known production address. Never another site.

export const PRODUCTION_URL = "https://clipo-4-0.vercel.app";

export function siteUrl(source: Record<string, string | undefined> = process.env): string {
  const pick = (v?: string) => {
    const raw = (v ?? "").trim().replace(/\/+$/, "");
    if (!raw) return "";
    const url = /^https?:\/\//.test(raw) ? raw : `https://${raw}`;
    try {
      return new URL(url).origin;
    } catch {
      return "";
    }
  };
  return pick(source.NEXT_PUBLIC_SITE_URL) || pick(source.VERCEL_PROJECT_PRODUCTION_URL) || PRODUCTION_URL;
}

