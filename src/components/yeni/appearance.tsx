"use client";

import { Check } from "lucide-react";
import clsx from "clsx";
import { THEMES, type Design, type Theme } from "@/lib/themes";
import { useDesign } from "../design-provider";
import { Page, PageHeader, radioGroupKeyDown } from "./ui";

/** Görünüm (tasarım belgesi 7.1): tasarım seçimi + tema ızgarası. Seçim anında uygulanır ve bu tarayıcıda hatırlanır. */
export default function AppearancePage() {
  const { design, theme, setDesign, setTheme } = useDesign();
  const yeni = design === "yeni";
  return (
    <Page>
      <PageHeader title="Görünüm" hint="Seçimin anında uygulanır ve bu tarayıcıda hatırlanır." />

      <section aria-labelledby="gv-tasarim" className="mb-10">
        <h2 id="gv-tasarim" className="mb-3 text-xl font-bold leading-7">Tasarım</h2>
        <div role="radiogroup" aria-labelledby="gv-tasarim" onKeyDown={radioGroupKeyDown} className="grid grid-cols-1 gap-4 min-[600px]:grid-cols-2">
          <DesignOption id="yeni" current={design} onPick={setDesign} title="Yeni" hint="Ekran yaptığın işe göre bölünür." preview={<NewPreview />} />
          <DesignOption id="klasik" current={design} onPick={setDesign} title="Klasik (eski tasarım)" hint="Önceki ekran, aynen." preview={<ClassicPreview />} />
        </div>
      </section>

      <section aria-labelledby="gv-tema" className={clsx(!yeni && "opacity-50")}>
        <h2 id="gv-tema" className="mb-1 text-xl font-bold leading-7">Tema</h2>
        {!yeni && <p className="mb-3 text-base text-muted">Klasik tasarım kendi renklerini kullanır.</p>}
        <div role="radiogroup" aria-labelledby="gv-tema" onKeyDown={radioGroupKeyDown} className="mt-3 grid grid-cols-2 gap-4 min-[600px]:grid-cols-3">
          {THEMES.map((t) => (
            <ThemeCard key={t.id} t={t} selected={theme === t.id} disabled={!yeni} onPick={() => setTheme(t.id)} />
          ))}
        </div>
      </section>
    </Page>
  );
}

function DesignOption({ id, current, onPick, title, hint, preview }: { id: Design; current: Design; onPick: (d: Design) => void; title: string; hint: string; preview: React.ReactNode }) {
  const on = current === id;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      tabIndex={on ? 0 : -1}
      onClick={() => onPick(id)}
      className={clsx("flex cursor-pointer flex-col gap-3 rounded-[14px] border bg-panel p-4 text-left transition-colors hover:bg-panel2", on ? "border-accent outline outline-2 -outline-offset-2 outline-accent" : "border-edge")}
    >
      <div className="overflow-hidden rounded-[10px] border border-edge">{preview}</div>
      <span className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-base font-semibold">{title}</span>
          <span className="block text-sm text-muted">{hint}</span>
        </span>
        {on && <Check aria-label="Seçili" className="h-5 w-5 shrink-0 text-accent2" />}
      </span>
    </button>
  );
}

/** Küçük önizlemeler: mevcut temanın token'larıyla çizilen şematik ekran. */
function NewPreview() {
  return (
    <div aria-hidden className="flex h-24 bg-bg">
      <div className="w-1/4 space-y-1.5 border-r border-edge bg-panel p-2">
        <div className="h-2 rounded bg-fg/70" />
        <div className="h-2 rounded bg-accent" />
        <div className="h-2 rounded bg-edge-strong" />
        <div className="h-2 rounded bg-edge-strong" />
      </div>
      <div className="relative flex-1">
        <div className="absolute left-4 top-3 h-6 w-16 rounded border border-edge bg-panel" />
        <div className="absolute right-6 top-8 h-6 w-16 rounded border border-added bg-panel" />
        <div className="absolute inset-x-6 bottom-2 h-5 rounded-lg border border-edge-strong bg-panel" />
      </div>
    </div>
  );
}

function ClassicPreview() {
  return (
    <div aria-hidden className="flex h-24" style={{ background: "#0b0e14" }}>
      <div className="w-1/4 space-y-1.5 p-2" style={{ background: "#10141d", borderRight: "1px solid #232a3b" }}>
        <div className="h-1.5 rounded" style={{ background: "#e7eaf2" }} />
        <div className="h-3 rounded" style={{ background: "#6366f1" }} />
        <div className="h-1.5 rounded" style={{ background: "#232a3b" }} />
        <div className="h-1.5 rounded" style={{ background: "#232a3b" }} />
      </div>
      <div className="relative flex-1">
        <div className="absolute left-3 top-3 h-6 w-14 rounded" style={{ background: "#171c29", border: "1px solid #232a3b" }} />
        <div className="absolute left-20 top-8 h-6 w-14 rounded" style={{ background: "#171c29", border: "1px solid #22c55e" }} />
      </div>
      <div className="w-1/4 p-2" style={{ background: "#10141d", borderLeft: "1px solid #232a3b" }}>
        <div className="h-1.5 rounded" style={{ background: "#8b93a7" }} />
      </div>
    </div>
  );
}

function ThemeCard({ t, selected, disabled, onPick }: { t: Theme; selected: boolean; disabled: boolean; onPick: () => void }) {
  const k = t.tokens;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={onPick}
      className={clsx("flex cursor-pointer flex-col gap-2 rounded-[14px] border bg-panel p-3 text-left transition-colors hover:bg-panel2 disabled:cursor-default", selected ? "border-accent outline outline-2 -outline-offset-2 outline-accent" : "border-edge")}
    >
      <div aria-hidden className="relative h-16 overflow-hidden rounded-[10px]" style={{ background: k.bg, border: `1px solid ${k.edge}` }}>
        <div className="absolute left-2 top-2 h-8 w-[46%] rounded-md" style={{ background: k.panel, border: `1px solid ${k.edge}` }}>
          <div className="ml-1.5 mt-1.5 h-1.5 w-[60%] rounded" style={{ background: k.fg }} />
          <div className="ml-1.5 mt-1 h-1.5 w-[40%] rounded" style={{ background: k.muted }} />
        </div>
        <div className="absolute bottom-2 right-2 h-4 w-8 rounded" style={{ background: k.accent }} />
        <div className="absolute right-2 top-2 h-1.5 w-6 rounded" style={{ background: k.accent2 }} />
      </div>
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-base font-semibold">{t.name}</span>
          <span className="block text-[13px] text-muted">{t.dark ? "Koyu" : "Açık"}</span>
        </span>
        {selected && <Check aria-label="Seçili" className="h-5 w-5 shrink-0 text-accent2" />}
      </span>
    </button>
  );
}
