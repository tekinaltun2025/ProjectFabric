"use client";

import type { ReactNode } from "react";
import { AlertTriangle, GitCompareArrows, History, Pencil } from "lucide-react";
import clsx from "clsx";
import type { DraftDto, VersionDto } from "@/lib/dto";
import type { BusyState } from "../use-studio";
import { Button } from "./ui";
import { dative, diffSummary } from "./format";

/** Haritanın üstünde yüzen şerit: tek, yumuşak gölge (tasarım belgesi 6.2). */
export function Strip({ icon, tone, children, actions, testId }: { icon: ReactNode; tone?: "accent" | "removed"; children: ReactNode; actions?: ReactNode; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={clsx(
        "anim-fade pointer-events-auto flex w-full max-w-[720px] flex-wrap items-center gap-x-4 gap-y-3 rounded-[14px] border bg-panel px-4 py-3 text-base shadow-[var(--shadow-float)]",
        tone === "removed" ? "border-removed" : tone === "accent" ? "border-accent" : "border-edge-strong"
      )}
    >
      <span aria-hidden className="shrink-0 text-muted">{icon}</span>
      <div className="min-w-0 flex-1 basis-56">{children}</div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 max-[899px]:w-full">{actions}</div>}
    </div>
  );
}

export function OldVersionStrip({ version, onLatest, onRevert, canRevert }: { version: number; onLatest: () => void; onRevert: () => void; canRevert: boolean }) {
  return (
    <Strip
      icon={<History className="h-5 w-5" />}
      actions={
        <>
          <Button variant="secondary" onClick={onLatest}>Son sürüme dön</Button>
          <Button variant="text" onClick={onRevert} disabled={!canRevert} title={canRevert ? undefined : "Önce bekleyen taslağı kabul et ya da reddet."}>Bu sürüme geri dön</Button>
        </>
      }
    >
      <span className="font-semibold">Sürüm {dative(version)} bakıyorsun.</span>
    </Strip>
  );
}

export function DraftStrip({ draft, preview, busy, onAccept, onReject, onShowRemovals }: { draft: DraftDto; preview: VersionDto; busy: BusyState; onAccept: () => void; onReject: () => void; onShowRemovals: () => void }) {
  const anyBusy = !!busy;
  return (
    <Strip
      tone="accent"
      icon={<GitCompareArrows className="h-5 w-5" />}
      actions={
        <>
          <Button variant="primary" onClick={onAccept} busy={busy?.action === "accept"} disabled={anyBusy && busy?.action !== "accept"}>Kabul et</Button>
          <Button variant="secondary" onClick={onReject} busy={busy?.action === "reject"} disabled={anyBusy && busy?.action !== "reject"}>Reddet</Button>
        </>
      }
    >
      <p className="font-semibold">Taslak hazır: {diffSummary(preview.diff)}</p>
      {draft.changeSummary && <p className="line-clamp-2 text-sm leading-[22px] text-muted">{draft.changeSummary}</p>}
      {draft.removals.length > 0 && (
        <button type="button" onClick={onShowRemovals} className="mt-1 inline-flex cursor-pointer items-center text-left text-sm font-medium text-accent2 underline underline-offset-2 max-[899px]:min-h-11">
          {draft.removals.length} silme önerisi var, incele
        </button>
      )}
    </Strip>
  );
}

export function PendingStrip({ count, titleInvalid, busy, onSave, onDiscard }: { count: number; titleInvalid: boolean; busy: BusyState; onSave: () => void; onDiscard: () => void }) {
  return (
    <Strip
      tone="accent"
      icon={<Pencil className="h-5 w-5" />}
      actions={
        <>
          <Button variant="primary" onClick={onSave} busy={busy?.action === "edit"} disabled={titleInvalid || (!!busy && busy.action !== "edit")}>Kaydet</Button>
          <Button variant="text" onClick={onDiscard} disabled={!!busy}>Vazgeç</Button>
        </>
      }
    >
      <span className="font-semibold">{count} değişiklik bekliyor</span>
      {titleInvalid && <span className="text-removed"> · Başlık boş olamaz</span>}
    </Strip>
  );
}

export function TestsFailingStrip({ children }: { children: ReactNode }) {
  return (
    <Strip tone="removed" testId="tests-failing-banner" icon={<AlertTriangle className="h-5 w-5 text-removed" />}>
      <span className="text-removed">{children}</span>
    </Strip>
  );
}
