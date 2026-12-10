"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, X } from "lucide-react";
import clsx from "clsx";
import { useEffect, useState } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

/**
 * Yeni tasarımın ilkel parçaları (tasarım belgesi 6.1-6.2): denetim yüksekliği 44 (ikincil 40, telefonda 44),
 * köşe 10, gövde yazısı 16 px, en küçük yazı 13 px. Klasik ui.tsx'ten bağımsızdır.
 */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden className={clsx("animate-spin", className ?? "h-5 w-5")} />;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "text" | "danger";
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

const BTN_BASE =
  "inline-flex items-center justify-center gap-2 rounded-[10px] text-base font-semibold leading-6 whitespace-nowrap transition-colors cursor-pointer disabled:cursor-default disabled:opacity-50";

export function Button({ variant = "secondary", busy, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={clsx(
        BTN_BASE,
        variant === "primary" && "h-11 bg-primary px-5 text-on-primary hover:opacity-90",
        variant === "secondary" && "h-10 border border-edge-strong bg-panel px-4 text-fg hover:bg-panel2 max-[899px]:h-11",
        variant === "text" && "h-10 px-3 text-accent2 hover:bg-panel2 max-[899px]:h-11",
        variant === "danger" && "h-10 border border-removed bg-panel px-4 text-removed hover:bg-panel2 max-[899px]:h-11",
        className
      )}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
}

/** Yalnız simgeli düğme: 44 px dokunma hedefi, adı aria-label ile verilir. */
export function IconButton({ className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { "aria-label": string }) {
  return (
    <button
      type="button"
      className={clsx("inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-muted transition-colors hover:bg-panel2 hover:text-fg cursor-pointer disabled:opacity-50", className)}
      {...rest}
    >
      {children}
    </button>
  );
}

const FIELD = "w-full rounded-[10px] border border-edge-strong bg-panel text-base text-fg placeholder:text-muted disabled:opacity-60";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(FIELD, "h-11 px-3", props.className)} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={clsx(FIELD, "min-h-[88px] resize-y px-3 py-2.5 leading-6", props.className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={clsx("relative inline-block", className)}>
      <select {...rest} className="h-11 w-full cursor-pointer appearance-none rounded-[10px] border border-edge-strong bg-panel pl-3 pr-10 text-base font-medium text-fg">
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
    </span>
  );
}

/** Büyük onay kutusu (22 px), etiketi çevresindeki label verir. */
export function Checkbox(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return <input type="checkbox" {...props} className={clsx("mt-0.5 h-[22px] w-[22px] shrink-0 cursor-pointer accent-accent", props.className)} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="block text-sm text-muted">{hint}</span>}
    </label>
  );
}

type Tone = "neutral" | "added" | "modified" | "removed" | "accent";
export function Badge({ tone = "neutral", icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border bg-panel px-2.5 text-[13px] font-medium leading-[18px]",
        tone === "neutral" && "border-edge-strong text-muted",
        tone === "added" && "border-added text-added",
        tone === "modified" && "border-modified text-modified",
        tone === "removed" && "border-removed text-removed",
        tone === "accent" && "border-accent text-accent2",
        className
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/** Sayfa başlığı: 28/36 kalın; sağda eylemler. */
export function PageHeader({ title, hint, actions }: { title: string; hint?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] font-bold leading-9">{title}</h1>
        {hint && <p className="mt-1 text-base text-muted">{hint}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

/** Okuma sayfası kabuğu: kaydırılır, tek sütun en çok 760 px. */
export function Page({ children, center = false, wide = false }: { children: ReactNode; center?: boolean; wide?: boolean }) {
  return (
    <div className="anim-fade h-full overflow-y-auto">
      <div className={clsx("px-4 pb-16 pt-6 min-[900px]:px-8 min-[900px]:pt-8", wide ? "max-w-[1040px]" : "max-w-[760px]", center && "mx-auto")}>{children}</div>
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx("rounded-[14px] border border-edge bg-panel p-6", className)}>{children}</div>;
}

/** Boş durum: ortalanmış kısa ileti (davet). */
export function Empty({ title, hint, action, icon }: { title: string; hint?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      {icon && <div className="text-muted">{icon}</div>}
      <p className="text-xl font-bold leading-7">{title}</p>
      {hint && <p className="max-w-md text-base text-muted">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Radix tabanlı pencere: odak tuzağı, Escape ve odağın geri dönmesi Radix'ten. */
export function Modal({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          className="anim-rise fixed left-1/2 top-1/2 z-50 max-h-[88dvh] w-[min(92vw,480px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[14px] border border-edge bg-panel p-6 text-fg shadow-[var(--shadow-float)]"
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <Dialog.Title className="text-xl font-bold leading-7">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label="Kapat" className="-mr-2 -mt-2">
                <X className="h-5 w-5" />
              </IconButton>
            </Dialog.Close>
          </div>
          {description ? <Dialog.Description className="mb-4 text-base text-muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** İş sürerken: dönen işaret + aşama metni + geçen süre. */
export function BusyLine({ message, startedAt, stage }: { message: string; startedAt: number; stage?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const elapsed = sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${String(sec % 60).padStart(2, "0")} sn`;
  return (
    <span role="status" className="inline-flex items-center gap-3 text-base">
      <Spinner className="h-5 w-5 shrink-0 text-accent2" />
      <span>
        {message}
        {stage ? <span className="text-muted"> · {stage}</span> : null}
        <span className="text-muted"> · {elapsed}</span>
      </span>
    </span>
  );
}

export function Toast({ toast }: { toast: { kind: "ok" | "err"; text: string } | null }) {
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+136px)] z-50 flex justify-center min-[900px]:bottom-32">
      <div
        role={toast.kind === "err" ? "alert" : "status"}
        className={clsx(
          "anim-rise pointer-events-auto flex max-w-[520px] items-start gap-3 rounded-[14px] border bg-panel px-4 py-3 text-base text-fg shadow-[var(--shadow-float)]",
          toast.kind === "ok" ? "border-added" : "border-removed"
        )}
      >
        {toast.kind === "ok" ? <CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-added" /> : <AlertTriangle aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-removed" />}
        <span>{toast.text}</span>
      </div>
    </div>
  );
}

/** Katlanır bölüm (yerel `details`): klavye ve ekran okuyucu desteği hazır. */
export function Fold({ title, count, children, defaultOpen }: { title: string; count?: number; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group" open={defaultOpen}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-base font-semibold text-fg [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="h-4 w-4 -rotate-90 text-muted transition-transform group-open:rotate-0" />
        {title}
        {count !== undefined && <span className="text-sm font-normal text-muted">({count})</span>}
      </summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}

/** Telefon düzeni (900 px altı) mi? Yalnız istemcide, bağlandıktan sonra çizilen ağaçta kullanılır. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 899px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}
