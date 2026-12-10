"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";

/**
 * Açılır menü: düğme + panel. Escape ve dışarı tıklama kapatır, Escape odağı düğmeye geri verir.
 * Panelin içindeki öğeler sıradan düğmelerdir; Tab ile gezilir.
 */
export function Menu({
  label,
  ariaLabel,
  buttonClassName,
  panelClassName,
  align = "start",
  children,
}: {
  label: ReactNode;
  ariaLabel?: string;
  buttonClassName?: string;
  panelClassName?: string;
  align?: "start" | "end";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button ref={btn} type="button" aria-label={ariaLabel} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className={buttonClassName}>
        {label}
      </button>
      {open && (
        <div
          id={id}
          role="menu"
          className={clsx(
            "anim-fade absolute z-40 mt-2 min-w-[240px] max-w-[min(92vw,360px)] rounded-[14px] border border-edge bg-panel p-2 text-fg shadow-[var(--shadow-float)]",
            align === "end" ? "right-0" : "left-0",
            panelClassName
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** Menü satırı: 44 px yüksek, sola hizalı. */
export function MenuItem({ children, danger, selected, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean; selected?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={clsx(
        "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 text-left text-base transition-colors hover:bg-panel2",
        danger ? "text-removed" : "text-fg",
        selected && "bg-panel2 font-semibold"
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
