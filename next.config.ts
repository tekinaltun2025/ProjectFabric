import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 yerel bir modüldür; webpack ile paketlenmemeli.
  serverExternalPackages: ["better-sqlite3"],
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
