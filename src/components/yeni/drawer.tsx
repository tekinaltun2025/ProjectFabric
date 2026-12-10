"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { IconButton } from "./ui";

/**
 * Çekmece çerçevesi (tasarım belgesi 4.2, 6.5): geniş ekranda sağdan 420 px, telefonda tam ekran sayfa + geri düğmesi.
 * Açılınca odak çekmeceye geçer; Escape kapatır ve odak açan öğeye geri döner.
 */
export default function DrawerFrame({
  label,
  title,
  subtitle,
  focusKey,
  onClose,
  footer,
  children,
}: {
  label: string;
  title: string;
  subtitle?: string;
  /** Değişince odak yeniden çekmeceye alınır (başka düğüm seçildi). */
  focusKey: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Radix penceresi (onay, yeni proje) açıkken Escape onu kapatır, çekmeceyi değil.
      if ((e.target as HTMLElement | null)?.closest?.('[role="dialog"]:not([data-drawer])')) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const o = opener.current;
      if (o && o.isConnected) o.focus();
    };
  }, []);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [focusKey]);

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      role="dialog"
      data-drawer
      aria-label={label}
      className="anim-drawer z-40 flex min-h-0 flex-col bg-panel text-fg outline-none max-[899px]:fixed max-[899px]:inset-0 min-[900px]:absolute min-[900px]:inset-y-0 min-[900px]:right-0 min-[900px]:w-[420px] min-[900px]:rounded-l-[14px] min-[900px]:border-l min-[900px]:border-edge min-[900px]:shadow-[var(--shadow-float)]"
    >
      <div className="flex items-start gap-2 border-b border-edge px-4 py-3 min-[900px]:px-6 min-[900px]:py-4">
        <IconButton aria-label="Geri" onClick={onClose} className="-ml-2 min-[900px]:hidden">
          <ArrowLeft className="h-5 w-5" />
        </IconButton>
        <div className="min-w-0 flex-1 pt-1.5 min-[900px]:pt-0">
          <h2 className="break-words text-xl font-bold leading-7">{title}</h2>
          {subtitle && <p className="text-sm leading-[22px] text-muted">{subtitle}</p>}
        </div>
        <IconButton aria-label="Kapat" onClick={onClose} className="-mr-2 max-[899px]:hidden">
          <X className="h-5 w-5" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 min-[900px]:px-6">{children}</div>
      {footer && <div className="border-t border-edge px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] min-[900px]:px-6">{footer}</div>}
    </aside>
  );
}
