import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { upsertUser } from "@/lib/users";

/**
 * Auth.js (NextAuth v5) — Google OAuth.
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET tanımlıysa Google girişi aktiftir;
 * tanımlı değilse uygulama misafir modunda (userId="local") çalışmaya devam eder.
 * Oturum JWT tabanlıdır; kullanıcı kimliği Google `sub` değeridir.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: { params: { prompt: "select_account" } },
    }),
  ],
  callbacks: {
    jwt({ token, profile }) {
      if (profile?.sub) {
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
