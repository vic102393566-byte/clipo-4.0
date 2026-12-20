import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

// Only the public pages. /login is reachable but has nothing to index.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/privacidade`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/termos`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/assinar`, changeFrequency: "monthly", priority: 0.7 },
  ];
}
