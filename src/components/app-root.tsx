"use client";

import { useDesign } from "./design-provider";
import { useStudio, KLASIK_TEXTS } from "./use-studio";
import Studio from "./studio";
import YeniShell from "./yeni/shell";
import { YENI_TEXTS } from "./yeni/copy";

/** Seçili tasarıma göre kabuğu seçer. Durum ve eylem mantığı (useStudio) tek yerde çalışır; tasarım değişince proje durumu korunur. */
export default function AppRoot() {
  const { design } = useDesign();
  const s = useStudio({ texts: design === "yeni" ? YENI_TEXTS : KLASIK_TEXTS });
  return design === "klasik" ? <Studio s={s} /> : <YeniShell s={s} />;
}
