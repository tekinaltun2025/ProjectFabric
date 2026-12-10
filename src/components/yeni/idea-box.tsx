"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "./ui";

/**
 * Fikir kutusu (tasarım belgesi 4.2): 56 px'ten başlar, yazdıkça 6 satıra kadar büyür; sağında "Ekle".
 * Ctrl+Enter de gönderir. Metin kutuda kalır; yalnız istek başarılı olursa üst bileşen temizler.
 */
export default function IdeaBox({ value, onChange, onSubmit, disabled, firstIdea }: { value: string; onChange: (v: string) => void; onSubmit: () => void; disabled?: boolean; firstIdea?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [value]);
  useEffect(() => {
    // Yeni açılan boş projede kutuya doğrudan yazılabilsin.
    if (firstIdea) ref.current?.focus({ preventScroll: true });
  }, [firstIdea]);
  const question = firstIdea ? "Projenin ilk fikri ne?" : "Projeye ne eklemek istiyorsun?";
  return (
    <form
      className="anim-rise"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && !disabled) onSubmit();
      }}
    >
      <div className="flex items-end gap-3 rounded-[18px] border border-edge-strong bg-panel p-2 pl-4 shadow-[var(--shadow-float)] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          aria-label={question}
          placeholder={question}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              if (value.trim() && !disabled) onSubmit();
            }
          }}
          className="max-h-36 min-h-10 max-[899px]:min-h-11 flex-1 resize-none bg-transparent py-2 text-base leading-6 text-fg placeholder:text-muted focus:outline-none focus-visible:outline-none"
        />
        <Button type="submit" variant="primary" disabled={!value.trim() || disabled}>
          Ekle
        </Button>
      </div>
      <p className="mt-2 text-center">
        <span className="inline-block rounded-full bg-bg px-3 text-sm text-muted">Model önce birkaç soru sorabilir.</span>
      </p>
    </form>
  );
}
