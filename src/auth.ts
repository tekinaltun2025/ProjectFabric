import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import authConfig from "./auth.config";
import { upsertUser } from "@/lib/users";
import { checkLocalPassword, LOCAL_USER_ID } from "@/lib/local-auth";
import { lockedFor, recordFailure, recordSuccess } from "@/lib/login-throttle";

/**
 * Auth.js (NextAuth v5). Ana giriş yolu yerel paroladır (Credentials): giren kullanıcı
 * `local` kimliğini alır, böylece mevcut projeler ve ayarlar aynen görünür.
 * Google isteğe bağlıdır: GOOGLE_CLIENT_ID/SECRET tanımlıysa etkinleşir ve yalnız
 * AUTH_GOOGLE_ALLOWED_EMAILS listesindeki adresler kabul edilir.
 * Oturum JWT tabanlıdır (çerez: HttpOnly, SameSite=Lax). Middleware bu dosyayı DEĞİL
 * src/auth.config.ts dosyasını kullanır (better-sqlite3 edge çalışma zamanında yüklenemez).
 */

class RateLimitedError extends CredentialsSignin {
  code = "rate_limited";
}

const clientKey = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "bilinmeyen";

const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const googleAllowed = () =>
  (process.env.AUTH_GOOGLE_ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { password: { label: "Parola", type: "password" } },
      async authorize(credentials, request) {
        const key = clientKey(request);
        if (lockedFor(key) > 0) throw new RateLimitedError();
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (password && checkLocalPassword(password)) {
          recordSuccess(key);
          return { id: LOCAL_USER_ID, name: "Yerel kullanıcı" };
        }
        recordFailure(key);
        return null;
      },
    }),
    ...(googleEnabled
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            authorization: { params: { prompt: "select_account" } },
          }),
        ]
      : []),
  ],
  callbacks: {
    signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      const email = (profile?.email ?? "").toLowerCase();
      return Boolean(email) && googleAllowed().includes(email);
    },
    jwt({ token, profile, user, account }) {
      if (account?.provider === "credentials" && user?.id) {
        token.uid = user.id;
      } else if (profile?.sub) {
        token.uid = profile.sub;
        try {
          upsertUser({
            id: profile.sub,
            email: (profile.email as string) ?? null,
            name: (profile.name as string) ?? null,
            image: (profile.picture as string) ?? null,
          });
        } catch {
          // kullanıcı yazımı başarısız olsa da oturum sürer
        }
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = (token.uid as string) ?? token.sub ?? "";
      }
      return session;
    },
  },
});
