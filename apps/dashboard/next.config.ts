import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@wtc/core"],
  webpack: (config) => {
    // Core is TypeScript that imports its siblings as .js, which tsx and tsc resolve.
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

export default nextConfig;
