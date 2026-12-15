import type { NextConfig } from "next";
import { cspHeader, reportingEndpoints } from "./src/lib/csp";

// Developer tools never reach customers: Next's dev indicator is off. The Vercel Toolbar is not in
// this code: Vercel injects it on its own for people logged in to the Vercel team and for anyone who
// opens a preview through a share link (how outside testers get in). Off: VERCEL_PREVIEW_FEEDBACK_ENABLED=0 (see
// docs/vercel-toolbar.md); the project setting (Vercel Toolbar: Preview/Production off) and the
// header below, sent on every environment (login included), are two more layers of the same switch.

// the service worker is always revalidated (a stale one would keep old behaviour around)
const swHeaders = [
  { key: "cache-control", value: "no-cache, no-store, must-revalidate" },
  { key: "content-type", value: "application/javascript; charset=utf-8" },
];

// Security headers on every response. No other site may show Clipo inside a frame (clickjacking:
// a hidden "Publicar" or "Excluir" under a fake button); files are served only as their declared type.
const securityHeaders = [
  { key: "x-vercel-skip-toolbar", value: "1" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // the full policy, report-only for now: nothing is blocked, violations are reported (src/lib/csp.ts)
  { key: "Content-Security-Policy-Report-Only", value: cspHeader() },
  { key: "Reporting-Endpoints", value: reportingEndpoints() },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [{ source: "/sw.js", headers: swHeaders }, { source: "/:path*", headers: securityHeaders }];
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
