"use client";

import { CheckCircle2, CircleDashed, ScanSearch, ShieldAlert, Swords } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AnalysisDto } from "@/lib/dto";
import { formatDate } from "@/lib/client-api";
import { addLine, addState, batchAddText, type AddKind, type AddSource } from "@/lib/analysis-added";
import type { StudioApi } from "../use-studio";
import ScoreTrend from "../score-trend";
import { Badge, BusyLine, Button, Checkbox, Empty, FooterBar, Fold, Notice, Page, PageHeader } from "./ui";

const sv = (n: number) => `Sürüm ${n}`;

/** Analiz (tasarım belgesi 4.4): büyük skor, üç alt skor çubuğu, eğilim çizgisi; sonra dört başlık. Eski raporlar altta katlı. */
export default function AnalysisPage({ s, onAdd, canAdd }: { s: StudioApi; onAdd: (text: string) => void; canAdd: boolean }) {
  const { detail, latestVersion, busy } = s;
  const analyses = detail?.analyses ?? [];
  const [latest, ...older] = analyses;
  const analyzing = busy?.action === "analyze";
  // Sürüm başına en güncel skor (analizler yeniden eskiye sıralı gelir): eğilim çizgisi için.
  const byVersion = new Map<number, number>();
  for (const a of analyses) if (!byVersion.has(a.versionNumber)) byVersion.set(a.versionNumber, a.readinessScore);
  const trend = [...byVersion].map(([version, score]) => ({ version, score })).sort((a, b) => a.version - b.version);
  const blockedByDraft = !canAdd && (!!detail?.draft || detail?.clarify?.status === "active");
  const src: AddSource = { versions: detail?.versions ?? [], draft: detail?.draft ?? null, clarify: detail?.clarify ?? null };
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (key: string) => setSelected((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  // Seçili ama artık eklenemeyecek (eklendi / bekliyor / rapor değişti) maddeler düşer.
  const picks = latest && canAdd ? pickable(latest, selected, src) : [];

  const footer =
    picks.length > 0 ? (
      <FooterBar>
        <span role="status" className="text-base font-semibold">{picks.length} madde seçildi</span>
        <span className="flex items-center gap-2">
          <Button variant="text" onClick={() => setSelected([])}>Seçimi temizle</Button>
          <Button variant="primary" onClick={() => onAdd(batchAddText(picks))} title="Seçilen maddeleri tek bir ekleme olarak ekleme kutusuna taşır ve soruları başlatır.">Seçilenleri projeye ekle</Button>
        </span>
      </FooterBar>
    ) : undefined;

  return (
    <Page footer={footer}>
      <PageHeader
        title="Analiz"
        actions={
          <Button variant="primary" onClick={s.handleAnalyze} busy={analyzing} disabled={!latestVersion || (!!busy && !analyzing)}>
            Analiz et
          </Button>
        }
      />
      {analyzing && busy && (
        <div className="mb-8">
          <BusyLine message={busy.message} startedAt={busy.startedAt} stage={busy.stage} />
        </div>
      )}
      {!latest ? (
        !analyzing && <Empty icon={<ScanSearch aria-hidden className="h-10 w-10" />} title="Henüz analiz yok" hint="Analiz et'e bas. Model planına eleştirel bakıp 100 üzerinden bir olgunluk skoru çıkarır." />
      ) : (
        <div className="space-y-8">
          <Report a={latest} latestVersionNumber={latestVersion?.versionNumber ?? latest.versionNumber} trend={trend} canAdd={canAdd} onAdd={onAdd} blockedByDraft={blockedByDraft} sel={{ src, selected, toggle }} />
          {older.length > 0 && (
            <section aria-label="Eski raporlar" className="border-t border-edge pt-4">
              <Fold title="Eski raporlar" count={older.length}>
                <div className="space-y-1">
                  {older.map((a) => (
                    <Fold key={a.id} title={`${sv(a.versionNumber)} · ${a.readinessScore} puan · ${formatDate(a.createdAt)}`}>
                      <div className="space-y-6 pb-4 pl-6">
                        <Lists a={a} />
                      </div>
                    </Fold>
                  ))}
                </div>
              </Fold>
            </section>
          )}
        </div>
      )}
    </Page>
  );
}

function Report({ a, latestVersionNumber, trend, canAdd, onAdd, blockedByDraft, sel }: { a: AnalysisDto; latestVersionNumber: number; trend: { version: number; score: number }[]; canAdd: boolean; onAdd: (text: string) => void; blockedByDraft: boolean; sel: Sel }) {
  const stale = a.versionNumber !== latestVersionNumber;
  return (
    <div className="space-y-8">
      <section aria-label="Olgunluk skoru" className="space-y-6">
        <div>
          <p className="text-sm text-muted">Olgunluk skoru · {sv(a.versionNumber)} · {formatDate(a.createdAt)}</p>
          <p className="text-[48px] font-bold leading-[56px]">
            {a.readinessScore}
            <span className="ml-1 text-xl font-normal text-muted">/ 100</span>
          </p>
        </div>
        {stale && <Notice tone="modified">Bu rapor {sv(a.versionNumber)} için. Plan şimdi {sv(latestVersionNumber)}. Güncel skor için Analiz et'e bas.</Notice>}
        <div className="max-w-[480px] space-y-4">
          <ScoreRow label="Kapsam" value={a.report.scores.scope} />
          <ScoreRow label="Mimari netlik" value={a.report.scores.architectureClarity} />
          <ScoreRow label="Uygulanabilirlik" value={a.report.scores.feasibility} />
        </div>
        {trend.length >= 2 && (
          <div>
            <p className="mb-1 text-sm text-muted">
              {sv(trend[0].version)}: {trend[0].score} → {sv(trend[trend.length - 1].version)}: {trend[trend.length - 1].score}
            </p>
            <ScoreTrend points={trend} width={320} height={64} versionLabel={sv} />
          </div>
        )}
      </section>
      {blockedByDraft && <Notice>Bekleyen bir taslak ya da soru var. Onu bitirince eksikleri ve çelişkileri projeye ekleyebilirsin.</Notice>}
      <Lists a={a} sel={sel} canAdd={canAdd} onAdd={onAdd} />
    </div>
  );
}

function ScoreRow({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-base">
        <span className="font-medium">{label}</span>
        <span className="font-semibold">{value}</span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="h-2 overflow-hidden rounded-full bg-panel2 outline outline-1 -outline-offset-1 outline-edge">
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

/** Seçim durumu: eklenme durumunu türeten kaynaklar, seçili anahtarlar ("gaps:2") ve değiştirici. */
interface Sel {
  src: AddSource;
  selected: string[];
  toggle: (key: string) => void;
}

const KINDS: { kind: AddKind; field: "gaps" | "contradictions" }[] = [
  { kind: "gaps", field: "gaps" },
  { kind: "contradictions", field: "contradictions" },
];

/** Seçili anahtarlardan hâlâ eklenebilir olanlar (sırayla: eksikler, sonra çelişkiler). */
function pickable(a: AnalysisDto, selected: string[], src: AddSource) {
  const out: { kind: AddKind; item: string }[] = [];
  for (const { kind, field } of KINDS)
    a.report[field].forEach((item, i) => {
      if (selected.includes(`${kind}:${i}`) && addState(kind, item, src) === null) out.push({ kind, item });
    });
  return out;
}

/** Dört başlık: Güçlü yönler, Eksikler, Çelişkiler, Riskler. Boş olanlar çizilmez. `sel` yoksa (eski raporlar) yalnız okunur. */
function Lists({ a, sel, canAdd = false, onAdd }: { a: AnalysisDto; sel?: Sel; canAdd?: boolean; onAdd?: (text: string) => void }) {
  const r = a.report;
  const add = (kind: AddKind) => (sel && onAdd ? { kind, sel, canAdd, onAdd } : undefined);
  return (
    <>
      <Block title="Güçlü yönler" icon={<CheckCircle2 aria-hidden className="h-5 w-5 text-added" />} items={r.strengths} />
      <Block title="Eksikler" icon={<CircleDashed aria-hidden className="h-5 w-5 text-modified" />} items={r.gaps} add={add("gaps")} />
      <Block title="Çelişkiler" icon={<Swords aria-hidden className="h-5 w-5 text-removed" />} items={r.contradictions} add={add("contradictions")} />
      <Block title="Riskler" icon={<ShieldAlert aria-hidden className="h-5 w-5 text-removed" />} items={r.risks} />
    </>
  );
}

function Block({ title, icon, items, add }: { title: string; icon: ReactNode; items: string[]; add?: { kind: AddKind; sel: Sel; canAdd: boolean; onAdd: (text: string) => void } }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="mb-2 flex items-center gap-2 text-xl font-bold leading-7">
        {icon}
        {title}
        <span className="text-base font-normal text-muted">({items.length})</span>
      </h2>
      <ul className="divide-y divide-edge border-y border-edge">
        {items.map((it, i) => {
          const key = add ? `${add.kind}:${i}` : "";
          const state = add ? addState(add.kind, it, add.sel.src) : null;
          const selectable = !!add && add.canAdd && state === null;
          const id = `analiz-${key.replace(":", "-")}`;
          return (
            <li key={i} className={add ? "grid grid-cols-[44px_1fr] items-start py-3" : "py-3"}>
              {add && (
                <label htmlFor={id} className={`flex h-11 w-11 items-start justify-center pt-0.5 ${selectable ? "cursor-pointer" : "cursor-not-allowed"}`}>
                  <Checkbox id={id} checked={add.sel.selected.includes(key) && selectable} disabled={!selectable} onChange={() => add.sel.toggle(key)} aria-label={`Seç: ${it}`} className={selectable ? "" : "cursor-not-allowed"} />
                </label>
              )}
              <div className="min-w-0">
                <p className={`max-w-[72ch] text-base ${state ? "text-muted" : ""}`}>{it}</p>
                {add && state === "added" && <Badge tone="added" className="mt-1">Projeye eklendi</Badge>}
                {add && state === "pending" && <Badge tone="modified" className="mt-1">Ekleniyor</Badge>}
                {add && state === null && add.canAdd && (
                  <Button variant="text" className="-ml-3 mt-1" onClick={() => add.onAdd(addLine(add.kind, it))} title="Maddeyi ekleme kutusuna taşır ve soruları başlatır.">
                    Projeye ekle
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
