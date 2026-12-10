"use client";

import { Lock } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { useDesign } from "@/components/design-provider";
import { useLogin } from "@/components/use-login";
import YeniLogin from "@/components/yeni/login";

/** Yerel parola girişi. Seçili tasarıma göre yeni ya da klasik görünüm; mantık useLogin'de. */
export default function LoginPage() {
  const { design } = useDesign();
  const { password, setPassword, busy, error, submit } = useLogin();

  if (design === "yeni") return <YeniLogin password={password} setPassword={setPassword} busy={busy} error={error} submit={submit} />;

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
