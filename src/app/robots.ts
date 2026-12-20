import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

// Production: the public pages may be indexed; the app and the API never.
// Previews and local builds: nothing is indexed (they share the production database).
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  if (process.env.VERCEL_ENV !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/privacidade", "/termos", "/assinar"],
      disallow: ["/api/", "/dashboard", "/criar", "/projetos", "/studio", "/agenda", "/conexoes", "/laboratorio", "/configuracoes", "/planos", "/admin"],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
