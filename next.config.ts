import type { NextConfig } from "next";

// Developer tools never reach customers: Next's dev indicator is off, and on the
// production deployment Vercel's floating toolbar is disabled (on previews it only
// shows to members of the Vercel team, who are testing).
const production = process.env.VERCEL_ENV === "production";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return production ? [{ source: "/:path*", headers: [{ key: "x-vercel-skip-toolbar", value: "1" }] }] : [];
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
