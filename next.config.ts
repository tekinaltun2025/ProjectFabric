import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 yerel bir modüldür; webpack ile paketlenmemeli.
  serverExternalPackages: ["better-sqlite3"],
  eslint: { ignoreDuringBuilds: true },
  // Middleware gövdeyi kopyalarken varsayılan olarak ilk 10 MB'ta keser (sessizce); içe aktarma sınırı 20 MB olduğundan
  // 21 MB: sınırı aşan gövde route'ta 413 olur, kesilip "geçersiz JSON" 400'ü olmaz.
  experimental: { middlewareClientMaxBodySize: "21mb" },
};

export default nextConfig;
