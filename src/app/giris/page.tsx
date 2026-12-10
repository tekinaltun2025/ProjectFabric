"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { Lock } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { safeCallback } from "@/lib/safe-callback";

/** Yerel parola girişi. Başarılıysa callbackUrl'e (yalnız aynı site içi yol) döner. */
export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await signIn("credentials", { password, redirect: false });
      if (res?.error) {
        setError(
          res.code === "rate_limited"
            ? "Çok fazla hatalı deneme. Bir süre bekleyip yeniden deneyin."
            : "Parola yanlış."
        );
        setPassword("");
        return;
      }
      // Gezinme hedefi yalnız doğrulanmış callbackUrl'dir; sunucunun döndürdüğü res.url kullanılmaz.
      window.location.href = safeCallback(new URLSearchParams(window.location.search).get("callbackUrl"));
    } catch {
      setError("Giriş yapılamadı. Bağlantıyı kontrol edin.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg border border-edge bg-panel p-6">
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-accent2" />
          <h1 className="text-base font-semibold">Proje Evrim Stüdyosu</h1>
        </div>
        <p className="text-xs text-muted">Devam etmek için parolayı girin.</p>
        <Input
          type="password"
          autoFocus
          autoComplete="current-password"
          placeholder="Parola"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="text-xs text-removed" role="alert">{error}</p>}
        <Button type="submit" variant="primary" busy={busy} disabled={!password} className="w-full">
          Giriş yap
        </Button>
      </form>
    </main>
  );
}
