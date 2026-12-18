import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Aplikasi field-ops terautentikasi & realtime; nonaktifkan cacheComponents agar
  // semua route dinamis per-request tanpa cache stale antar sesi/role.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
