"use client";

import { useState } from "react";
import { Lightbulb } from "lucide-react";
import clsx from "clsx";
import type { SuggestionDto } from "@/lib/dto";
import type { StudioApi } from "../use-studio";
import { BusyLine, Badge, Button, Checkbox, Empty, FooterBar, Fold, Page, PageHeader } from "./ui";
import { CATEGORY_TEXT, dative } from "./format";

const ORDER = ["feature", "architecture", "ux", "quick_win"] as const;

/** Öneriler (tasarım belgesi 4.5): kategori başlıkları altında geniş satırlar; sol başta büyük onay kutusu, sağda Reddet; seçim varsa altta sabit şerit. */
export default function SuggestionsPage({ s }: { s: StudioApi }) {
  const { detail, latestVersion, busy } = s;
  const [selected, setSelected] = useState<string[]>([]);
  const suggesting = busy?.action === "suggest";
  const applying = busy?.action === "apply";
  const all = detail?.suggestions ?? [];
  const pending = all.filter((x) => x.status === "pending");
  const applied = all.filter((x) => x.status === "applied");
  const dismissed = all.filter((x) => x.status === "dismissed");
  const pendingIds = pending.map((x) => x.id);
  const queued = selected.filter((id) => pendingIds.includes(id));
  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const footer =
    queued.length > 0 ? (
      <FooterBar>
        <span role="status" className="text-base font-semibold">{queued.length} öneri seçildi</span>
        <span className="flex items-center gap-2">
          <Button variant="text" onClick={() => setSelected([])} disabled={applying}>Seçimi temizle</Button>
          <Button variant="primary" busy={applying} onClick={() => s.handleApplySuggestionsBatch(queued)}>Seçilenleri ekle</Button>
        </span>
      </FooterBar>
    ) : undefined;

  return (
    <Page footer={footer}>
      <PageHeader
        title="Öneriler"
        hint={latestVersion ? `Öneriler Sürüm ${dative(latestVersion.versionNumber)} göre hazırlanır. Beğendiklerini seç, hepsini tek sürümde ekle.` : undefined}
        actions={
          <Button variant="primary" onClick={s.handleSuggest} busy={suggesting} disabled={!latestVersion || (!!busy && !suggesting)}>
            Öneri iste
          </Button>
        }
      />
      {(suggesting || applying) && busy && (
        <div className="mb-8">
          <BusyLine message={busy.message} startedAt={busy.startedAt} stage={busy.stage} />
        </div>
      )}
      {all.length === 0 ? (
        !suggesting && <Empty icon={<Lightbulb aria-hidden className="h-10 w-10" />} title="Henüz öneri yok" hint="Öneri iste'ye bas, model planına bakıp fikir versin." />
      ) : (
        <div className="space-y-8">
          {pending.length === 0 && <p className="text-base text-muted">Bekleyen öneri yok. Yeni fikir için Öneri iste'ye bas.</p>}
          {ORDER.map((cat) => {
            const list = pending.filter((x) => x.category === cat);
            if (list.length === 0) return null;
            return (
              <section key={cat} aria-label={CATEGORY_TEXT[cat]}>
                <h2 className="mb-3 text-xl font-bold leading-7">{CATEGORY_TEXT[cat]}</h2>
                <ul className="space-y-3">
                  {list.map((x) => (
                    <Row key={x.id} s={x} selected={queued.includes(x.id)} disabled={applying} onToggle={toggle} onDismiss={s.handleDismissSuggestion} />
                  ))}
                </ul>
              </section>
            );
          })}
          {(applied.length > 0 || dismissed.length > 0) && (
            <div className="space-y-1 border-t border-edge pt-4">
              {applied.length > 0 && (
                <Fold title="Uygulananlar" count={applied.length}>
                  <ul className="space-y-3">{applied.map((x) => <Done key={x.id} s={x} />)}</ul>
                </Fold>
              )}
              {dismissed.length > 0 && (
                <Fold title="Reddedilenler" count={dismissed.length}>
                  <ul className="space-y-3">{dismissed.map((x) => <Done key={x.id} s={x} />)}</ul>
                </Fold>
              )}
            </div>
          )}
        </div>
      )}
    </Page>
  );
}

function Row({ s, selected, disabled, onToggle, onDismiss }: { s: SuggestionDto; selected: boolean; disabled: boolean; onToggle: (id: string) => void; onDismiss: (id: string) => void }) {
  const id = `oneri-${s.id}`;
  return (
    <li className={clsx("grid grid-cols-[44px_1fr] items-start gap-x-1 rounded-[14px] border bg-panel p-3 transition-colors min-[900px]:grid-cols-[44px_1fr_auto] min-[900px]:p-4", selected ? "border-accent bg-panel2 shadow-[inset_0_0_0_1px_var(--color-accent)]" : "border-edge")}>
      <label htmlFor={id} className="flex h-11 w-11 cursor-pointer items-center justify-center">
        <Checkbox id={id} checked={selected} disabled={disabled} onChange={() => onToggle(s.id)} className="mt-0" aria-label={`Seç: ${s.title}`} />
      </label>
      <label htmlFor={id} className="min-w-0 cursor-pointer py-2">
        <span className="block text-[17px] font-semibold leading-6">{s.title}</span>
        <span className="mt-1 block max-w-[72ch] text-base">{s.description}</span>
        {s.impact && <span className="mt-1 block text-sm text-muted">Etki: {s.impact}</span>}
      </label>
      <div className="col-start-2 min-[900px]:col-start-3 min-[900px]:row-start-1">
        <Button variant="text" onClick={() => onDismiss(s.id)} disabled={disabled} aria-label={`Reddet: ${s.title}`} className="-ml-3 min-[900px]:ml-0">
          Reddet
        </Button>
      </div>
    </li>
  );
}

function Done({ s }: { s: SuggestionDto }) {
  return (
    <li className="rounded-[14px] border border-edge bg-panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[17px] font-semibold leading-6">{s.title}</span>
        <Badge tone={s.status === "applied" ? "added" : "neutral"}>{s.status === "applied" ? "Eklendi" : "Reddedildi"}</Badge>
        <span className="text-sm text-muted">{CATEGORY_TEXT[s.category]}</span>
      </div>
      <p className="mt-1 max-w-[72ch] text-base text-muted">{s.description}</p>
    </li>
  );
}
