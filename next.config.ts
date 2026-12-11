import type { NextConfig } from "next";

// Developer tools never reach customers: Next's dev indicator is off. The Vercel Toolbar is not in
// this code: Vercel injects it on its own, only for people logged in to the Vercel team in that
// browser. It is turned off per environment with VERCEL_PREVIEW_FEEDBACK_ENABLED=0 (see
// docs/vercel-toolbar.md); the header below is kept as an extra hint on production.
const production = process.env.VERCEL_ENV === "production";

// the service worker is always revalidated (a stale one would keep old behaviour around)
const swHeaders = [
  { key: "cache-control", value: "no-cache, no-store, must-revalidate" },
  { key: "content-type", value: "application/javascript; charset=utf-8" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [{ source: "/sw.js", headers: swHeaders }, ...(production ? [{ source: "/:path*", headers: [{ key: "x-vercel-skip-toolbar", value: "1" }] }] : [])];
  },
  experimental: {
    optimizePackageImports: ["@phosphor-icons/react", "motion"],
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "yt3.ggpht.com" },
      { protocol: "https", hostname: "i.ytimg.com" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
