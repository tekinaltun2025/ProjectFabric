"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, X } from "lucide-react";
import clsx from "clsx";
import { Fragment, useEffect, useRef, useState } from "react";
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
  "inline-flex items-center justify-center gap-2 rounded-[10px] text-base font-semibold leading-6 whitespace-nowrap transition-[color,background-color,opacity,transform] duration-150 ease-[var(--ease-out)] cursor-pointer active:scale-[0.97] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100";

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
      className={clsx("inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-muted transition-[color,background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-panel2 hover:text-fg cursor-pointer active:scale-[0.97] disabled:opacity-50", className)}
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

/** Okuma sayfası kabuğu: kaydırılır, tek sütun en çok 760 px, sola hizalı. `footer`: altta sabit şerit (kaydırmayla birlikte gitmez). */
export function Page({ children, wide = false, footer }: { children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  return (
    <div className="anim-fade flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={clsx("px-4 pb-16 pt-6 min-[900px]:px-8 min-[900px]:pt-8", wide ? "max-w-[1040px]" : "max-w-[760px]")}>{children}</div>
      </div>
      {footer}
    </div>
  );
}

/** Sayfa altında sabit şerit (ör. "3 öneri seçildi"). Tek, yumuşak gölge: tasarım belgesi 6.2. */
export function FooterBar({ children }: { children: ReactNode }) {
  return (
    <div className="anim-fade shrink-0 border-t border-edge bg-panel shadow-[var(--shadow-float)]">
      <div className="flex max-w-[760px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 min-[900px]:px-8">{children}</div>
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
export function Modal({ open, onOpenChange, title, description, children, onOpenAutoFocus, onCloseAutoFocus }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: string; children: ReactNode; onOpenAutoFocus?: (e: Event) => void; onCloseAutoFocus?: (e: Event) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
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

/** Plan'da fikir kutusunun üstünde (altta); öteki bölümlerde üstte durur ki alttaki şerit ve düğmelerin üstüne binmesin. */
export function Toast({ toast, top = false }: { toast: { kind: "ok" | "err"; text: string } | null; top?: boolean }) {
  if (!toast) return null;
  return (
    <div className={clsx("pointer-events-none fixed inset-x-4 z-50 flex justify-center", top ? "top-4" : "bottom-[calc(env(safe-area-inset-bottom)+136px)] min-[900px]:bottom-32")}>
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
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] text-base font-semibold text-fg transition-colors hover:text-accent2 [&::-webkit-details-marker]:hidden">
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

type NoticeTone = "neutral" | "added" | "modified" | "removed" | "accent";

/** Kısa bilgi, uyarı ya da hata kutusu: renkli çerçeve + simge + düz yazı (renk tek başına anlam taşımaz). */
export function Notice({ tone = "neutral", icon, children, role, testId, className }: { tone?: NoticeTone; icon?: ReactNode; children: ReactNode; role?: "alert" | "status"; testId?: string; className?: string }) {
  const Icon = tone === "added" ? CheckCircle2 : tone === "neutral" || tone === "accent" ? Info : AlertTriangle;
  return (
    <div
      role={role}
      data-testid={testId}
      className={clsx(
        "flex items-start gap-3 rounded-[14px] border bg-panel px-4 py-3 text-base",
        tone === "neutral" && "border-edge-strong",
        tone === "added" && "border-added",
        tone === "modified" && "border-modified",
        tone === "removed" && "border-removed",
        tone === "accent" && "border-accent",
        className
      )}
    >
      <span aria-hidden className={clsx("mt-0.5 shrink-0", tone === "neutral" && "text-muted", tone === "added" && "text-added", tone === "modified" && "text-modified", tone === "removed" && "text-removed", tone === "accent" && "text-accent2")}>
        {icon ?? <Icon className="h-5 w-5" />}
      </span>
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </div>
  );
}

/**
 * Radyo grubu kapsayıcısı için ok tuşu yönetimi (yukarı/aşağı/sol/sağ, Home, End): odağı sonraki etkin `role="radio"` öğesine taşır ve seçer.
 * Seçeneklerde `tabIndex` ayrıca verilir (seçili ya da ilk öğe 0, ötekiler -1): grup tek tab durağıdır.
 */
export function radioGroupKeyDown(e: React.KeyboardEvent<HTMLElement>) {
  const forward = e.key === "ArrowDown" || e.key === "ArrowRight";
  const backward = e.key === "ArrowUp" || e.key === "ArrowLeft";
  if (!forward && !backward && e.key !== "Home" && e.key !== "End") return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)')];
  const i = radios.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || radios.length === 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? radios.length - 1 : (i + (forward ? 1 : -1) + radios.length) % radios.length;
  radios[next].focus();
  radios[next].click();
}

export interface ChoiceOption<T extends string> {
  value: T;
  title: string;
  hint?: string;
  disabled?: boolean;
  /** Yalnız bu seçenek seçiliyken, satırın hemen altında gösterilir (ör. o seçeneğin ayar alanları). */
  extra?: ReactNode;
}

/**
 * Büyük seçilebilir satırlar (radyo grubu): tek tab durağı, ok tuşlarıyla gezinme (yukarı/aşağı/sol/sağ, Home, End), seçim odakla birlikte gelir.
 * Devre dışı seçenekler atlanır. Seçili değer listede yoksa ilk etkin satır tab durağı olur.
 */
export function ChoiceList<T extends string>({ label, value, onChange, options, disabled, className }: { label: string; value: T | null; onChange: (v: T) => void; options: ChoiceOption<T>[]; disabled?: boolean; className?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.map((o, i) => (!o.disabled && !disabled ? i : -1)).filter((i) => i >= 0);
  const selectedIdx = options.findIndex((o) => o.value === value);
  const tabIdx = selectedIdx >= 0 && enabled.includes(selectedIdx) ? selectedIdx : enabled[0] ?? -1;
  const move = (from: number, step: number | "first" | "last") => {
    if (enabled.length === 0) return;
    const pos = enabled.indexOf(from);
    const next = step === "first" ? enabled[0] : step === "last" ? enabled[enabled.length - 1] : enabled[(pos + step + enabled.length) % enabled.length];
    refs.current[next]?.focus();
    onChange(options[next].value);
  };
  return (
    <div role="radiogroup" aria-label={label} className={clsx("space-y-2", className)}>
      {options.map((o, i) => {
        const on = i === selectedIdx;
        return (
          <Fragment key={o.value}>
          <button
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled || o.disabled}
            tabIndex={i === tabIdx ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                e.preventDefault();
                move(i, 1);
              } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                e.preventDefault();
                move(i, -1);
              } else if (e.key === "Home") {
                e.preventDefault();
                move(i, "first");
              } else if (e.key === "End") {
                e.preventDefault();
                move(i, "last");
              }
            }}
            className={clsx(
              "flex min-h-14 w-full cursor-pointer items-start gap-3 rounded-[14px] border px-4 py-3 text-left transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100",
              on ? "border-accent bg-panel2 shadow-[inset_0_0_0_1px_var(--color-accent)]" : "border-edge bg-panel enabled:hover:bg-panel2"
            )}
          >
            <span aria-hidden className={clsx("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", on ? "border-accent" : "border-edge-strong")}>
              {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold leading-6">{o.title}</span>
              {o.hint && <span className="block text-base leading-6 text-muted">{o.hint}</span>}
            </span>
          </button>
          {on && o.extra}
          </Fragment>
        );
      })}
    </div>
  );
}

/** Denetimli açılır bölüm (düğme + aria-expanded): açık durumu üst bileşende tutulan yerlerde (ör. canlı çıktı bağlantısı açıklığa bağlı). */
export function Disclosure({ title, summary, open, onToggle, children, testId }: { title: string; summary?: ReactNode; open: boolean; onToggle: () => void; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[10px] text-left text-base font-semibold text-fg hover:text-accent2">
        <ChevronDown aria-hidden className={clsx("h-4 w-4 shrink-0 text-muted transition-transform", !open && "-rotate-90")} />
        <span>{title}</span>
        {summary && <span className="ml-auto flex items-center gap-2 text-sm font-normal text-muted">{summary}</span>}
      </button>
      {open && <div className="space-y-3 pb-2 pt-2">{children}</div>}
    </div>
  );
}

/** Panoya kopyalar. Güvenli olmayan adreste (ağdaki telefondan http) `navigator.clipboard` yoktur: gizli alan + execCommand yedeği. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // yedeğe geç
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
