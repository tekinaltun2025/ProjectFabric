"use client";

import { useEffect, useState } from "react";
import { useSession, signIn, signOut } from "next-auth/react";
import { LogIn, LogOut, UserCircle2 } from "lucide-react";

/**
 * Google giriş/çıkış menüsü. Google OAuth yapılandırılmadıysa buton pasifleşir
 * ve kurulum ipucu gösterir; uygulama misafir modunda çalışmaya devam eder.
 */
export default function UserMenu() {
  const { data: session, status } = useSession();
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/auth/config")
      .then((r) => r.json())
      .then((d) => setGoogleConfigured(Boolean(d.googleConfigured)))
      .catch(() => setGoogleConfigured(false));
  }, []);

  if (status === "authenticated" && session?.user) {
    const u = session.user;
    return (
      <div className="flex items-center gap-2 rounded-md border border-edge bg-panel2 py-1 pl-1 pr-1.5">
        {u.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={u.image}
            alt={u.name ?? "Kullanıcı"}
            referrerPolicy="no-referrer"
            className="h-6 w-6 rounded-full border border-edge object-cover"
          />
        ) : (
          <UserCircle2 className="h-6 w-6 text-accent2" />
        )}
        <span className="max-w-[120px] truncate text-xs font-medium" title={u.email ?? u.name ?? ""}>
          {u.name ?? u.email ?? "Kullanıcı"}
        </span>
        <button
          className="rounded p-1 text-muted hover:bg-panel hover:text-removed cursor-pointer"
          onClick={() => signOut()}
          title="Çıkış yap"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const disabled = !googleConfigured;
  return (
    <button
      className="inline-flex items-center gap-1.5 rounded-md border border-edge bg-panel2 px-2.5 py-1.5 text-xs font-medium text-fg hover:border-accent/60 disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
      onClick={() => signIn("google")}
      disabled={disabled}
      title={
        googleConfigured === null
          ? "Yapılandırma denetleniyor…"
          : googleConfigured
            ? "Google ile giriş yap — projeleriniz hesabınıza kaydedilsin"
            : "Google OAuth kurulu değil. .env.local içine GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ekleyin."
      }
    >
      <LogIn className="h-3.5 w-3.5 text-accent2" />
      {googleConfigured === null ? "…" : "Google ile Giriş"}
    </button>
  );
}
