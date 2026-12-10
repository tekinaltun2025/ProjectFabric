"use client";

import { Button, Modal } from "./ui";
import { useDesign } from "./design-provider";

/** Klasik tasarımdaki "Görünüm" penceresi: yeni tasarıma geçiş. (Renk temaları yalnız yeni tasarımda vardır.) */
export default function AppearanceModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { setDesign } = useDesign();
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Görünüm">
      <div className="space-y-3">
        <p className="text-xs text-muted">
          Şu an klasik tasarımdasın. Yeni tasarım ekranı yaptığın işe göre böler: Plan, Geçmiş, Analiz, Öneriler, Prompt ve Kodla ayrı sayfalardır. Ayrıca 12 renk teması vardır.
        </p>
        <p className="text-xs text-muted">Seçim bu tarayıcıda hatırlanır. İstediğin zaman klasiğe dönebilirsin.</p>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Klasikte kal</Button>
          <Button variant="primary" onClick={() => setDesign("yeni")}>Yeni tasarıma geç</Button>
        </div>
      </div>
    </Modal>
  );
}
