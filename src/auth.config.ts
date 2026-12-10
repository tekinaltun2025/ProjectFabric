import type { NextAuthConfig } from "next-auth";

/**
 * Edge uyumlu ortak yapılandırma (middleware bunu içe aktarır). Veritabanına ya da
 * Node'a özgü modüle (better-sqlite3, crypto) bağımlı hiçbir şey burada olmamalı;
 * sağlayıcılar ve callback'ler src/auth.ts içindedir. (Auth.js "edge compatibility": split config.)
 */
export default {
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/giris" },
  providers: [],
} satisfies NextAuthConfig;
