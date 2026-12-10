"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { safeCallback } from "@/lib/safe-callback";

/** Yerel parola girişi mantığı (klasik ve yeni giriş ekranı ortak kullanır). Başarılıysa callbackUrl'e (yalnız aynı site içi yol) gider. */
export function useLogin() {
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

  return { password, setPassword, busy, error, submit };
}
