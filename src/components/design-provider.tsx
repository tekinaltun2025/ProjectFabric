"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_DESIGN, DEFAULT_THEME, themeById, type Design } from "@/lib/themes";
import { DESIGN_KEY, THEME_KEY } from "@/lib/design";

interface DesignCtx {
  design: Design;
  theme: string;
  setDesign: (d: Design) => void;
  setTheme: (id: string) => void;
}

const Ctx = createContext<DesignCtx>({ design: DEFAULT_DESIGN, theme: DEFAULT_THEME, setDesign: () => {}, setTheme: () => {} });

export const useDesign = () => useContext(Ctx);

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // özel pencere / engelli depolama: seçim yalnız bu oturumda geçerli
  }
}

/**
 * Seçili tasarım ve temayı <html data-design data-theme> niteliklerine yazar (ilk boyamadan önce layout.tsx'teki betik yapar;
 * burası değişimleri uygular). Sunucu çıktısı tasarıma bağlı olmasın diye ağaç, nitelikler okunana kadar çizilmez.
 */
export default function DesignProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ design: Design; theme: string } | null>(null);

  useEffect(() => {
    const h = document.documentElement;
    setState({ design: h.dataset.design === "klasik" ? "klasik" : "yeni", theme: themeById(h.dataset.theme).id });
  }, []);

  const setDesign = useCallback((design: Design) => {
    document.documentElement.setAttribute("data-design", design);
    store(DESIGN_KEY, design);
    setState((s) => (s ? { ...s, design } : s));
  }, []);

  const setTheme = useCallback((id: string) => {
    const theme = themeById(id).id;
    document.documentElement.setAttribute("data-theme", theme);
    store(THEME_KEY, theme);
    setState((s) => (s ? { ...s, theme } : s));
  }, []);

  const value = useMemo(
    () => ({ design: state?.design ?? DEFAULT_DESIGN, theme: state?.theme ?? DEFAULT_THEME, setDesign, setTheme }),
    [state, setDesign, setTheme]
  );

  return <Ctx.Provider value={value}>{state ? children : null}</Ctx.Provider>;
}
