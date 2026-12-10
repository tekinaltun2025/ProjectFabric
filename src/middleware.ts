import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "./auth.config";

/**
 * Birinci katman: /giris ve /api/auth/* (matcher dışında bırakılır; Auth.js kendi
 * çerezlerini yönetir) dışındaki her sayfa ve API isteği oturum ister.
 * Oturumsuz API isteği 401, sayfa isteği giriş sayfasına yönlenir. localhost istisnası yok.
 * İkinci katman: getCurrentUserId oturum yoksa hata verir (route handler'larda).
 * Edge uyumlu yapılandırma kullanılır; veritabanı burada açılmaz.
 */
const { auth } = NextAuth(authConfig);

export default auth((req) => {
  if (req.auth) return;
  const { pathname, search } = req.nextUrl;
  if (pathname === "/giris") return;
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Oturum gerekli." }, { status: 401 });
  // Yönlendirme adresi isteğin Host başlığından kurulur: sunucunun dinlediği adres (0.0.0.0) dışarı sızmaz.
  const host = req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const to = new URL(`/giris?callbackUrl=${encodeURIComponent(pathname + search)}`, `${proto}://${host}`);
  return NextResponse.redirect(to, 307);
});

export const config = { matcher: ["/((?!api/auth/|_next/static|_next/image|favicon.ico).*)"] };
