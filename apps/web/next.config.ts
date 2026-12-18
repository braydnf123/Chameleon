import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  transpilePackages: ["@chameleon/game"],
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
