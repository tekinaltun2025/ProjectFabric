"use client";

import type { FormEvent } from "react";
import { Button } from "./ui";

/** Yeni giriş ekranı (tasarım belgesi 4.9): ortada kart; uygulama adı, parola alanı (48 px), Giriş yap. Başka bir şey yok. */
export default function YeniLogin({ password, setPassword, busy, error, submit }: { password: string; setPassword: (v: string) => void; busy: boolean; error: string | null; submit: (e: FormEvent) => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-4 text-fg">
      <form onSubmit={submit} className="anim-fade w-full max-w-[400px] space-y-5 rounded-[14px] border border-edge bg-panel p-8 max-[899px]:p-6">
        <h1 className="text-center text-xl font-bold leading-7">Proje Evrim Stüdyosu</h1>
        <div className="space-y-2">
          <label htmlFor="parola" className="block text-sm font-medium">Parola</label>
          <input
            id="parola"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "parola-hata" : undefined}
            className="h-12 w-full rounded-[10px] border border-edge-strong bg-panel px-3 text-base text-fg"
          />
          {error && <p id="parola-hata" role="alert" className="text-sm text-removed">{error}</p>}
        </div>
        <Button type="submit" variant="primary" busy={busy} disabled={!password} className="h-12 w-full">
          Giriş yap
        </Button>
      </form>
    </main>
  );
}
