import type { NextConfig } from "next";

// cacheComponents is intentionally off: nearly every page is per-user, tenant-scoped data.
const nextConfig: NextConfig = {
  // Enables forbidden() → 403 for role checks.
  experimental: { authInterrupts: true },
  // The dev-tools badge covers the workspace panels; errors still show as an overlay.
  devIndicators: false,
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
