import path from "node:path";
import type { NextConfig } from "next";

const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
const campaignImages = supabaseUrl
  ? [new URL(`${supabaseUrl}/storage/v1/object/public/campaign-images/**`)]
  : [];

const nextConfig: NextConfig = {
  images: {
    remotePatterns: campaignImages,
    dangerouslyAllowLocalIP: campaignImages.some(url => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)),
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // The page imports ../off-chain as a linked package (see package.json).
    // Turbopack only resolves files under its root, so the root is the
    // repository, the parent of both.
    root: path.join(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
