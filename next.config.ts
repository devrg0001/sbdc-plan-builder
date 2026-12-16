import type { NextConfig } from "next";

// cacheComponents is intentionally off: nearly every page is per-user, tenant-scoped data.
const nextConfig: NextConfig = {
  // Enables forbidden() → 403 for role checks.
  experimental: { authInterrupts: true },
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
