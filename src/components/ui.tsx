"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, X } from "lucide-react";
import clsx from "clsx";
import { useEffect, useState } from "react";
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes } from "react";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("animate-spin", className ?? "h-4 w-4")} />;
}

/** Uzun işlerde (C-07): işin adı + geçen süre + (varsa) sunucudan gelen aşama. Kendi saniye sayacını tutar. */
export function BusyText({ message, startedAt, stage }: { message: string; startedAt: number; stage?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const elapsed = sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${String(sec % 60).padStart(2, "0")} sn`;
  return (
    <>
      {message} <span className="text-muted/70">· geçen süre {elapsed}{stage ? ` · ${stage}` : ""}</span>
    </>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "subtle" | "danger" | "success";
  size?: "sm" | "md";
  busy?: boolean;
};

export function Button({ variant = "subtle", size = "md", busy, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm",
        variant === "primary" && "bg-accent text-white hover:bg-accent2",
        variant === "ghost" && "text-muted hover:text-fg hover:bg-panel2",
        variant === "subtle" && "bg-panel2 text-fg border border-edge hover:border-accent/60",
        variant === "danger" && "bg-removed/15 text-removed border border-removed/30 hover:bg-removed/25",
        variant === "success" && "bg-added/15 text-added border border-added/30 hover:bg-added/25",
        className
      )}
      disabled={disabled || busy}
      {...rest}
    >
      {busy && <Spinner className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}

export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "added" | "modified" | "removed" | "accent" | "verified"; children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap",
        tone === "neutral" && "bg-panel2 text-muted border border-edge",
        tone === "added" && "bg-added/15 text-added border border-added/40",
        tone === "modified" && "bg-modified/15 text-modified border border-modified/40",
        tone === "removed" && "bg-removed/15 text-removed border border-removed/40",
        tone === "accent" && "bg-accent/15 text-accent2 border border-accent/40",
        tone === "verified" && "bg-emerald-500/20 text-emerald-300 border border-emerald-400/60",
        className
      )}
    >
      {children}
    </span>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={clsx(
        "w-full rounded-md bg-panel2 border border-edge px-3 py-1.5 text-sm text-fg placeholder:text-muted/60 outline-none focus:border-accent/70",
        props.className
      )}
    />
  );
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={clsx(
        "w-full rounded-md bg-panel2 border border-edge px-3 py-2 text-sm text-fg placeholder:text-muted/60 outline-none focus:border-accent/70 resize-none",
        props.className
      )}
    />
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={clsx(
        "rounded-md bg-panel2 border border-edge px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent/70 cursor-pointer",
        props.className
      )}
    />
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted/70">{hint}</span>}
    </label>
  );
}

export function Modal({ open, onOpenChange, title, children, wide }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          className={clsx(
            "fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-edge bg-panel p-5 shadow-2xl outline-none animate-fade-in-up max-h-[85vh] overflow-y-auto",
            wide ? "w-[640px] max-w-[92vw]" : "w-[440px] max-w-[92vw]"
          )}
        >
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="text-muted hover:text-fg cursor-pointer">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function EmptyState({ icon, title, hint }: { icon?: ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      {icon && <div className="text-muted/50">{icon}</div>}
      <p className="text-sm font-medium text-muted">{title}</p>
      {hint && <p className="max-w-xs text-xs text-muted/70">{hint}</p>}
    </div>
  );
}

export function ScoreBar({ label, value }: { label: string; value: number }) {
  const color = value >= 70 ? "bg-added" : value >= 40 ? "bg-modified" : "bg-removed";
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-semibold">{value}/100</span>
      </div>
      <div className="h-1.5 rounded-full bg-panel2 overflow-hidden">
        <div className={clsx("h-full rounded-full transition-all", color)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}
