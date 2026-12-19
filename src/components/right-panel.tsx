"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Copy, Check, Download, Sparkles, MousePointerClick, MessageCircleQuestion, Send, CheckCircle2, FileCode2, GitCompareArrows, Pencil, Trash2 } from "lucide-react";
import clsx from "clsx";
import type { ProjectDetailDto, VersionDto, SuggestionDto, ClarifySessionDto, DraftDto } from "@/lib/dto";
import type { PromptFormat, StructureNode, NodeType } from "@/lib/types";
import { NODE_TYPES, acceptanceOf } from "@/lib/types";
import { ACCEPTANCE_REQUIRED_TYPES } from "@/lib/ops";
import { descendantIds, makeNodeId, removeNodeFromWork } from "@/lib/edit-ops";
import { splitPromptFiles } from "@/lib/prompt-files";
import { statusOf, diffCounts } from "@/lib/diff";
import { NODE_TYPE_META, PRIORITY_LABEL, STATUS_LABEL, CATEGORY_LABEL, FORMAT_LABEL } from "@/lib/node-meta";
import { formatDate } from "@/lib/client-api";
import { addLine, addState, type AddState } from "@/lib/analysis-added";
import type { BusyState, RightTab } from "./studio";
import { Badge, BusyText, Button, EmptyState, Input, ScoreBar, Select, Spinner, Textarea } from "./ui";
import ScoreTrend from "./score-trend";
import CodePanel from "./code-panel";

interface Props {
  detail: ProjectDetailDto | null;
  currentVersion: VersionDto | null;
  prevVersion: VersionDto | null;
  latestVersion: VersionDto | null;
  selectedNodeId: string | null;
  tab: RightTab;
  onTabChange: (t: RightTab) => void;
  /** true dönerse istek başarılı olmuştur; kutudaki metin yalnız o zaman temizlenir (C-06). */
  onStartClarify: (text: string) => Promise<boolean>;
  onAnswerClarify: (answers: { questionId: string; answer: string }[]) => void;
  onCommitClarify: () => void;
  onCancelClarify: () => void;
  busy: BusyState;
  /** Silmeler uygulanmadan hesaplanan değil, o an seçili silmelere göre hesaplanan taslak önizlemesi. */
  draftPreview: VersionDto | null;
  approvedRemovals: string[];
  onToggleRemoval: (key: string) => void;
  onAcceptDraft: () => void;
  onRejectDraft: () => void;
  onApplySuggestionsBatch: (sids: string[]) => void;
  onDismissSuggestion: (sid: string) => void;
  onGeneratePrompt: (format: PromptFormat, range?: { fromVersion: number; toVersion: number }) => void;
  /** U-01 elle düzenleme: yalnız son sürüm seçiliyken ve taslak yokken açık. */
  canEdit: boolean;
  /** Düğümlerin çalışma kopyası (düzenleme yoksa son sürümün düğümleri). */
  workNodes: StructureNode[];
  /** Son sürümdeki düğümler (taban). */
  baseNodes: StructureNode[];
  pendingCount: number;
  titleInvalid: boolean;
  onChangeNodes: (nodes: StructureNode[]) => void;
  onSelectNode: (id: string | null) => void;
  onSaveEdit: () => void;
  onDiscardEdit: () => void;
  /** Faz 4: kodlama paneli. codingActive: çalıştırma sürüyor (sekmede nokta). */
  codingActive: boolean;
  onCodingNodes: (ids: string[]) => void;
  onCodeAccepted: (versionNumber: number | null, message?: string) => void;
  /** Test çalıştırması bitti: harita ve dashboard bilgisi tazelenir. */
  onTestsChanged: () => void;
  /** T-06: "bozuldu" düğümleri (görsel katman). */
  brokenIds: string[];
  onOpenSettings: () => void;
}

const TABS: { id: RightTab; label: string }[] = [
  { id: "detail", label: "Detay" },
  { id: "analysis", label: "Analiz" },
  { id: "suggestions", label: "Öneriler" },
  { id: "prompt", label: "Prompt" },
  { id: "code", label: "Kodla" },
];

export default function RightPanel(p: Props) {
  const [input, setInput] = useState("");
  const activeClarify = p.detail?.clarify?.status === "active" ? p.detail.clarify : null;
  const startBusy = p.busy?.action === "clarify";

  const submit = async () => {
    const text = input.trim();
    if (!text || !p.detail || startBusy) return;
    // Metin kutuda kalır; yalnız istek başarılı olursa temizlenir (hata olursa yeniden denenebilir).
    if (await p.onStartClarify(text)) setInput("");
  };

  const pendingCount = p.detail?.suggestions.filter((s) => s.status === "pending").length ?? 0;

  // U-02: analiz maddesini ekleme kutusuna taşı ve netleştirme akışını başlat.
  const canAddFromAnalysis = !!p.detail && !!p.latestVersion && !p.detail.draft && !activeClarify && !p.busy;
  const addFromAnalysis = async (text: string) => {
    if (!canAddFromAnalysis) return;
    setInput(text);
    if (await p.onStartClarify(text)) setInput("");
  };

  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-l border-edge bg-panel">
      <div className="flex max-h-[60vh] min-h-0 shrink-0 flex-col border-b border-edge">
        {p.detail?.draft && p.draftPreview ? (
          <DraftBox
            draft={p.detail.draft}
            preview={p.draftPreview}
            approved={p.approvedRemovals}
            busy={p.busy}
            onToggle={p.onToggleRemoval}
            onAccept={p.onAcceptDraft}
            onReject={p.onRejectDraft}
          />
        ) : activeClarify ? (
          <ClarifyBox
            session={activeClarify}
            busy={p.busy}
            onAnswer={p.onAnswerClarify}
            onCommit={p.onCommitClarify}
            onCancel={p.onCancelClarify}
          />
        ) : (
          <div className="space-y-2 p-3">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-muted">
              <Plus className="h-3.5 w-3.5 text-accent2" /> Projeye Ekleme Yap
            </label>
            <Textarea
              rows={4}
              placeholder="Yeni fikir, kural, ekran, özellik veya teknik detay yazın… Model önce netleştirme soruları soracak. (Ctrl+Enter ile gönder)"
              value={input}
              disabled={!p.detail || startBusy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
              }}
            />
            <Button variant="primary" className="w-full" onClick={submit} disabled={!p.detail || !input.trim()} busy={startBusy}>
              <Sparkles className="h-4 w-4" /> Ekle ve Netleştir
            </Button>
            {startBusy && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted">
                <Spinner className="h-3 w-3 shrink-0" /> <span><BusyText message={p.busy!.message} startedAt={p.busy!.startedAt} stage={p.busy!.stage} /></span>
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 border-b border-edge">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => p.onTabChange(t.id)}
            className={clsx(
              "flex-1 border-b-2 px-2 py-2 text-xs font-medium transition-colors cursor-pointer",
              p.tab === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
            )}
          >
            {t.label}
            {t.id === "code" && p.codingActive && <span className="ml-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-accent2 align-middle" />}
            {t.id === "suggestions" && pendingCount > 0 && (
              <span className="ml-1 rounded-full bg-accent/20 px-1.5 text-[10px] text-accent2">{pendingCount}</span>
            )}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {p.tab === "detail" && (
          <DetailTab
            detail={p.detail}
            currentVersion={p.currentVersion}
            prevVersion={p.prevVersion}
            selectedNodeId={p.selectedNodeId}
            canEdit={p.canEdit}
            workNodes={p.workNodes}
            baseNodes={p.baseNodes}
            brokenIds={p.brokenIds}
            onChangeNodes={p.onChangeNodes}
            onSelectNode={p.onSelectNode}
          />
        )}
        {p.tab === "analysis" && <AnalysisTab detail={p.detail} currentVersion={p.currentVersion} canAdd={canAddFromAnalysis} onAdd={addFromAnalysis} />}
        {p.tab === "suggestions" && (
          <SuggestionsTab
            detail={p.detail}
            latestVersion={p.latestVersion}
            busy={p.busy}
            onApplyBatch={p.onApplySuggestionsBatch}
            onDismiss={p.onDismissSuggestion}
          />
        )}
        {p.tab === "prompt" && <PromptTab detail={p.detail} busy={p.busy} onGenerate={p.onGeneratePrompt} />}
        {/* Her zaman bağlı kalır: sekme değişse de canlı çıktı akışı ve haritadaki "yazılıyor" rozeti sürer. */}
        {p.detail && (
          <div className={p.tab === "code" ? "" : "hidden"}>
            <CodePanel
              projectId={p.detail.project.id}
              nodes={p.latestVersion?.structure.nodes ?? []}
              visible={p.tab === "code"}
              onCodingNodes={p.onCodingNodes}
              onAccepted={p.onCodeAccepted}
              onTestsChanged={p.onTestsChanged}
              onOpenSettings={p.onOpenSettings}
            />
          </div>
        )}
        {p.tab === "code" && !p.detail && <EmptyState title="Önce bir proje açın" />}
      </div>

      {p.pendingCount > 0 && (
        <div className="shrink-0 space-y-2 border-t border-accent/40 bg-panel2/60 p-3">
          <p className="text-xs font-medium text-fg">
            <span className="font-bold text-accent2">{p.pendingCount}</span> değişiklik bekliyor
            {p.titleInvalid && <span className="ml-1 text-removed">· başlık boş olamaz</span>}
          </p>
          <div className="flex gap-2">
            <Button variant="success" className="flex-1" onClick={p.onSaveEdit} busy={p.busy?.action === "edit"} disabled={p.titleInvalid || (!!p.busy && p.busy.action !== "edit")}>
              <CheckCircle2 className="h-4 w-4" /> Kaydet
            </Button>
            <Button variant="ghost" onClick={p.onDiscardEdit} disabled={!!p.busy}>Vazgeç</Button>
          </div>
          <p className="text-[10px] text-muted">Kaydet, LLM kullanmadan tek yeni sürüm yazar.</p>
        </div>
      )}
    </aside>
  );
}

/* ---------------- Netleştirme kutusu ---------------- */

function ClarifyBox({
  session,
  busy,
  onAnswer,
  onCommit,
  onCancel,
}: {
  session: ClarifySessionDto;
  busy: BusyState;
  onAnswer: (answers: { questionId: string; answer: string }[]) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const pending = session.pendingQuestions;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // Yeni tur geldiğinde yanıt alanlarını sıfırla.
  useEffect(() => {
    setAnswers({});
  }, [session.id, session.rounds.length]);

  const answerBusy = busy?.action === "clarify-answer";
  const commitBusy = busy?.action === "commit";
  const anyBusy = !!busy;
  const answeredRounds = session.rounds.filter((r) => r.answers.length > 0);

  const submitAnswers = () => {
    if (anyBusy) return;
    onAnswer(pending.map((q) => ({ questionId: q.id, answer: answers[q.id] ?? "" })));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="flex shrink-0 items-center gap-1.5 px-3 pt-3 text-xs font-semibold text-accent2">
        <MessageCircleQuestion className="h-3.5 w-3.5" /> Netleştirme
      </label>

      {/* Kaydırılabilir orta: uzun fikir alıntısı + sorular. Butonlar altta sabit kalır. */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2">
        <p className="max-h-24 overflow-y-auto rounded-md border border-edge bg-panel2/40 p-2 text-[11px] italic text-muted">
          “{session.userInput}”
        </p>

        {answeredRounds.length > 0 && (
          <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-edge/60 bg-panel2/20 p-2">
            {answeredRounds.flatMap((r, ri) =>
              r.questions.map((q) => {
                const a = r.answers.find((x) => x.questionId === q.id);
                return (
                  <div key={`${ri}-${q.id}`} className="text-[11px] leading-snug">
                    <p className="text-muted">S: {q.text}</p>
                    <p className="text-fg/90">C: {a?.answer || "(boş bırakıldı)"}</p>
                  </div>
                );
              })
            )}
          </div>
        )}

        {pending.length > 0 ? (
          <div className="space-y-2">
            {pending.map((q, idx) => (
              <div key={q.id} className="rounded-md border border-accent/30 bg-panel2/40 p-2">
                <p className="text-xs font-medium">
                  {idx + 1}. {q.text}
                </p>
                {q.options.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {q.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={anyBusy}
                        onClick={() => setAnswers((a) => ({ ...a, [q.id]: opt }))}
                        className={clsx(
                          "rounded-full border px-2 py-0.5 text-[10px] transition-colors cursor-pointer",
                          answers[q.id] === opt
                            ? "border-accent bg-accent/20 text-accent2"
                            : "border-edge text-muted hover:text-fg"
                        )}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  className="mt-1.5 w-full rounded-md border border-edge bg-bg px-2 py-1.5 text-xs text-fg outline-none focus:border-accent"
                  placeholder="Yanıtınız… (şık seçebilir veya serbest yazabilirsiniz)"
                  value={answers[q.id] ?? ""}
                  disabled={anyBusy}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitAnswers();
                  }}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-md border border-added/30 bg-added/5 p-2 text-[11px] text-added">
            Modelin başka sorusu yok. Son halini kabul etmek için “Ekleme Tamam”a basın.
          </p>
        )}
      </div>

      {/* Alta sabitlenmiş eylem çubuğu — her zaman görünür */}
      <div className="shrink-0 space-y-2 border-t border-edge/60 p-3">
        {pending.length > 0 && (
          <Button variant="primary" className="w-full" onClick={submitAnswers} busy={answerBusy} disabled={anyBusy && !answerBusy}>
            <Send className="h-4 w-4" /> Yanıtları Gönder
          </Button>
        )}
        <div className="flex gap-2">
          <Button variant="success" className="flex-1" onClick={onCommit} busy={commitBusy} disabled={anyBusy && !commitBusy}>
            <CheckCircle2 className="h-4 w-4" /> Ekleme Tamam
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={anyBusy}>
            Vazgeç
          </Button>
        </div>
        {anyBusy && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            <Spinner className="h-3 w-3 shrink-0" /> <span><BusyText message={busy!.message} startedAt={busy!.startedAt} stage={busy!.stage} /></span>
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------------- Taslak kutusu (önizleme + kabul / reddet) ---------------- */

function DraftBox({
  draft,
  preview,
  approved,
  busy,
  onToggle,
  onAccept,
  onReject,
}: {
  draft: DraftDto;
  preview: VersionDto;
  approved: string[];
  busy: BusyState;
  onToggle: (key: string) => void;
  onAccept: () => void;
  onReject: () => void;
}) {
  const c = diffCounts(preview.diff);
  const anyBusy = !!busy;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="flex shrink-0 items-center gap-1.5 px-3 pt-3 text-xs font-semibold text-accent2">
        <GitCompareArrows className="h-3.5 w-3.5" /> Taslak — kabul bekliyor
        <Badge tone="accent" className="ml-auto">v{preview.versionNumber} olacak</Badge>
      </label>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2">
        <p className="max-h-20 overflow-y-auto rounded-md border border-edge bg-panel2/40 p-2 text-[11px] italic text-muted">“{draft.userInput}”</p>
        {draft.changeSummary && <p className="text-xs leading-snug text-fg/90">{draft.changeSummary}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="added">+{c.added} eklendi</Badge>
          <Badge tone="modified">~{c.modified} değişti</Badge>
          <Badge tone="removed">-{c.removed} kaldırılacak</Badge>
          {preview.diff.overviewChanged && <Badge>Genel özet güncelleniyor</Badge>}
        </div>
        <p className="text-[11px] text-muted">Harita, taslağı önceki sürüme göre boyar. Kabul edene kadar hiçbir sürüm yazılmaz.</p>

        {draft.removals.length > 0 && (
          <div className="space-y-1 rounded-md border border-removed/30 bg-removed/5 p-2">
            <h4 className="text-xs font-bold text-removed">Silme önerileri ({draft.removals.length})</h4>
            <p className="text-[10px] text-muted">Model bunları silmek istiyor. Varsayılan: silinmez. İşaretlediklerin kabulle birlikte silinir.</p>
            {draft.removals.map((r) => (
              <label key={r.key} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-[11px] hover:bg-panel2/60">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-red-500"
                  checked={approved.includes(r.key)}
                  disabled={anyBusy}
                  onChange={() => onToggle(r.key)}
                />
                <span>
                  <span className="text-[9px] uppercase tracking-wide text-muted">{r.kind === "node" ? "Düğüm" : r.kind === "edge" ? "Bağlantı" : "Teknik karar"} · </span>
                  {r.label}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-edge/60 p-3">
        <div className="flex gap-2">
          <Button variant="success" className="flex-1" onClick={onAccept} busy={busy?.action === "accept"} disabled={anyBusy && busy?.action !== "accept"}>
            <CheckCircle2 className="h-4 w-4" /> Kabul et
          </Button>
          <Button variant="danger" onClick={onReject} busy={busy?.action === "reject"} disabled={anyBusy && busy?.action !== "reject"}>
            Reddet
          </Button>
        </div>
        {anyBusy && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            <Spinner className="h-3 w-3 shrink-0" /> <span><BusyText message={busy!.message} startedAt={busy!.startedAt} stage={busy!.stage} /></span>
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------------- Detay sekmesi ---------------- */

function DetailTab({ detail, currentVersion, prevVersion, selectedNodeId, canEdit, workNodes, baseNodes, brokenIds, onChangeNodes, onSelectNode }: {
  detail: ProjectDetailDto | null; currentVersion: VersionDto | null; prevVersion: VersionDto | null; selectedNodeId: string | null;
  canEdit: boolean; workNodes: StructureNode[]; baseNodes: StructureNode[]; brokenIds: string[]; onChangeNodes: (nodes: StructureNode[]) => void; onSelectNode: (id: string | null) => void;
}) {
  const node = useMemo(() => {
    if (!selectedNodeId) return null;
    return (
      (canEdit ? workNodes.find((n) => n.id === selectedNodeId) : undefined) ??
      currentVersion?.structure.nodes.find((n) => n.id === selectedNodeId) ??
      prevVersion?.structure.nodes.find((n) => n.id === selectedNodeId) ??
      null
    );
  }, [selectedNodeId, currentVersion, prevVersion, canEdit, workNodes]);

  if (!detail || !currentVersion) {
    return <EmptyState title="Proje seçilmedi" hint="Soldan bir proje seçin." />;
  }

  if (node && selectedNodeId) {
    const meta = NODE_TYPE_META[node.type];
    const removed = !currentVersion.structure.nodes.some((n) => n.id === selectedNodeId) && !(canEdit && workNodes.some((n) => n.id === selectedNodeId));
    const isNewNode = canEdit && !baseNodes.some((n) => n.id === selectedNodeId);
    const history = detail.versions
      .map((v) => ({ v, n: v.structure.nodes.find((x) => x.id === selectedNodeId) }))
      .filter((h) => h.n);
    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-edge bg-panel2/50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold">{node.title}</h3>
            {removed && <Badge tone="removed">- Kaldırıldı</Badge>}
          </div>
          <p className="mt-0.5 text-[10px] uppercase tracking-wide" style={{ color: meta.color }}>{meta.label}</p>
          <p className="mt-2 text-xs text-fg/90">{node.description || "Açıklama yok."}</p>
          {acceptanceOf(node).length > 0 && (
            <div className="mt-2" data-testid="node-acceptance">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Kabul ölçütleri</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-xs text-fg/90">
                {acceptanceOf(node).map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          )}
          {acceptanceOf(node).length === 0 && (ACCEPTANCE_REQUIRED_TYPES as readonly string[]).includes(node.type) && (
            <p className="mt-2 text-[10px] text-muted" data-testid="node-no-acceptance">Ölçüt yok</p>
          )}
          <div className="mt-2 flex flex-wrap gap-1">
            <Badge>Öncelik: {PRIORITY_LABEL[node.priority]}</Badge>
            <Badge tone={node.status === "verified" ? "verified" : "neutral"}>Durum: {STATUS_LABEL[node.status]}</Badge>
            {brokenIds.includes(node.id) && <Badge tone="removed">⚠ Bozuldu: testi kalıyor</Badge>}
            <Badge className="font-mono">{node.id}</Badge>
            {node.parentId && <Badge>Ebeveyn: {node.parentId}</Badge>}
          </div>
        </div>
        {canEdit && !removed && (
          <NodeEditor key={node.id} node={node} nodes={workNodes} baseNodes={baseNodes} isNew={isNewNode} onChange={onChangeNodes} onSelect={onSelectNode} />
        )}
        <div>
          <h4 className="mb-1.5 text-xs font-semibold text-muted">Bu bileşenin versiyon geçmişi</h4>
          <div className="space-y-1.5">
            {history.map(({ v, n }) => {
              const st = statusOf(v.diff, "nodes", selectedNodeId);
              return (
                <div key={v.id} className={clsx("rounded-md border p-2 text-xs", st === "added" ? "border-added/40 bg-added/5" : st === "modified" ? "border-modified/40 bg-modified/5" : "border-edge bg-panel2/30")}>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">v{v.versionNumber}</span>
                    {st === "added" && <Badge tone="added">+ Eklendi</Badge>}
                    {st === "modified" && <Badge tone="modified">~ Değişti</Badge>}
                    <span className="ml-auto text-[10px] text-muted">{formatDate(v.createdAt)}</span>
                  </div>
                  <p className="mt-1 font-medium">{n!.title}</p>
                  {n!.description && <p className="mt-0.5 text-muted">{n!.description}</p>}
                </div>
              );
            })}
            {history.length === 0 && <p className="text-xs text-muted">{isNewNode ? "Yeni düğüm: kaydedilene kadar geçmişi yok." : "Bu düğüm hiçbir versiyonda bulunamadı."}</p>}
          </div>
        </div>
      </div>
    );
  }

  const s = currentVersion.structure;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-edge bg-panel2/50 p-3">
        <h3 className="text-sm font-bold">{detail.project.title} <span className="text-muted">v{currentVersion.versionNumber}</span></h3>
        {detail.project.description && <p className="mt-1 text-xs text-muted">{detail.project.description}</p>}
        <dl className="mt-2 space-y-1.5 text-xs">
          <div><dt className="inline font-semibold text-muted">Özet: </dt><dd className="inline">{s.overview.summary || "—"}</dd></div>
          <div><dt className="inline font-semibold text-muted">Problem: </dt><dd className="inline">{s.overview.problem || "—"}</dd></div>
          <div><dt className="inline font-semibold text-muted">Hedef Kitle: </dt><dd className="inline">{s.overview.targetAudience || "—"}</dd></div>
        </dl>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Düğüm" value={s.nodes.length} />
        <Stat label="Bağlantı" value={s.edges.length} />
        <Stat label="Versiyon" value={detail.versions.length} />
      </div>
      <p className="flex items-start gap-2 rounded-md border border-edge bg-panel2/30 p-2.5 text-[11px] text-muted">
        <MousePointerClick className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Haritada bir düğüme tıklayarak detayını ve versiyonlar boyunca nasıl değiştiğini burada inceleyebilirsiniz.
      </p>
    </div>
  );
}

const PRIORITY_VALUES = ["low", "medium", "high"] as const;
/** "Doğrulandı" (verified) elle seçilemez: yalnız testler geçince uygulama atar (T-04). */
const STATUS_VALUES = ["planned", "in_progress", "done"] as const;

/** U-01: seçili düğümün alanlarını düzenler; değişiklikler istemcide birikir, sürüm yalnız Kaydet ile yazılır. */
function NodeEditor({ node, nodes, baseNodes, isNew, onChange, onSelect }: {
  node: StructureNode; nodes: StructureNode[]; baseNodes: StructureNode[]; isNew: boolean;
  onChange: (nodes: StructureNode[]) => void; onSelect: (id: string | null) => void;
}) {
  const [editing, setEditing] = useState(isNew);
  const [adding, setAdding] = useState(false);
  const [childTitle, setChildTitle] = useState("");
  const isRoot = node.parentId === null;
  const old = baseNodes.find((n) => n.id === node.id);
  const dirty = !old || (["parentId", "type", "title", "description", "priority", "status"] as const).some((f) => old[f] !== node[f]) || JSON.stringify(acceptanceOf(old)) !== JSON.stringify(acceptanceOf(node));
  const criteria = acceptanceOf(node);
  const setCriteria = (list: string[]) => set({ acceptance: list });
  const set = (patch: Partial<StructureNode>) => onChange(nodes.map((n) => (n.id === node.id ? { ...n, ...patch } : n)));
  const blocked = new Set([node.id, ...descendantIds(nodes, node.id)]);

  const remove = () => {
    const kids = nodes.filter((n) => n.parentId === node.id).length;
    const msg = `"${node.title}" silinsin mi?${kids > 0 ? ` Altındaki ${kids} düğüm silinmez, köke bağlanır.` : ""} Kaydet'e basana kadar sürüm yazılmaz.`;
    if (!confirm(msg)) return;
    onChange(removeNodeFromWork(nodes, node.id));
    onSelect(null);
  };

  const addChild = () => {
    const title = childTitle.trim();
    if (!title) return;
    const child: StructureNode = { id: makeNodeId(title, nodes.map((n) => n.id)), parentId: node.id, type: "feature", title, description: "", priority: "medium", status: "planned" };
    onChange([...nodes, child]);
    setChildTitle("");
    setAdding(false);
    onSelect(child.id);
  };

  return (
    <div className="space-y-2 rounded-lg border border-edge bg-panel2/30 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant={editing ? "primary" : "subtle"} onClick={() => setEditing((v) => !v)}>
          <Pencil className="h-3 w-3" /> {editing ? "Düzenlemeyi kapat" : "Düzenle"}
        </Button>
        <Button size="sm" variant="subtle" onClick={() => setAdding((v) => !v)}>
          <Plus className="h-3 w-3" /> Alt düğüm ekle
        </Button>
        {!isRoot && (
          <Button size="sm" variant="danger" onClick={remove}>
            <Trash2 className="h-3 w-3" /> Sil
          </Button>
        )}
        {dirty && <Badge tone="modified">{isNew ? "yeni · kaydedilmedi" : "değişti · kaydedilmedi"}</Badge>}
      </div>

      {adding && (
        <div className="flex gap-1.5">
          <Input
            className="py-1 text-xs"
            placeholder="Yeni alt düğümün başlığı"
            value={childTitle}
            autoFocus
            onChange={(e) => setChildTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") addChild(); }}
          />
          <Button size="sm" variant="success" onClick={addChild} disabled={!childTitle.trim()}>Ekle</Button>
        </div>
      )}

      {editing && (
        <div className="space-y-2">
          <label className="block space-y-0.5">
            <span className="text-[10px] font-medium text-muted">Başlık</span>
            <Input className="py-1 text-xs" value={node.title} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="block space-y-0.5">
            <span className="text-[10px] font-medium text-muted">Açıklama</span>
            <Textarea rows={4} className="py-1 text-xs" value={node.description} onChange={(e) => set({ description: e.target.value })} />
          </label>
          <div className="space-y-1" data-testid="criteria-editor">
            <span className="text-[10px] font-medium text-muted">Kabul ölçütleri (her satır sınanabilir bir madde: girdi/koşul ve beklenen sonuç)</span>
            {criteria.map((c, i) => (
              <div key={i} className="flex gap-1">
                <Input className="py-1 text-xs" value={c} autoFocus={c === "" && i === criteria.length - 1} placeholder="Örn. Boş başlıkla kayıt denenirse hata gösterilir" onChange={(e) => setCriteria(criteria.map((x, j) => (j === i ? e.target.value : x)))} />
                <Button size="sm" variant="ghost" aria-label="Ölçütü sil" onClick={() => setCriteria(criteria.filter((_, j) => j !== i))}><Trash2 className="h-3 w-3" /></Button>
              </div>
            ))}
            <Button size="sm" variant="subtle" onClick={() => setCriteria([...criteria, ""])}><Plus className="h-3 w-3" /> Ölçüt ekle</Button>
            {node.status === "verified" && <p className="text-[10px] text-modified">Başlık, açıklama, tür ya da ölçütler değişirse "Doğrulandı" durumu "Tamamlandı"ya düşer.</p>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-0.5">
              <span className="text-[10px] font-medium text-muted">Öncelik</span>
              <Select className="w-full py-1 text-xs" value={node.priority} onChange={(e) => set({ priority: e.target.value as StructureNode["priority"] })}>
                {PRIORITY_VALUES.map((v) => <option key={v} value={v}>{PRIORITY_LABEL[v]}</option>)}
              </Select>
            </label>
            <label className="block space-y-0.5">
              <span className="text-[10px] font-medium text-muted">Durum</span>
              <Select className="w-full py-1 text-xs" value={node.status} onChange={(e) => set({ status: e.target.value as StructureNode["status"] })}>
                {STATUS_VALUES.map((v) => <option key={v} value={v}>{STATUS_LABEL[v]}</option>)}
                {node.status === "verified" && <option value="verified" disabled>{STATUS_LABEL.verified} (yalnız testle)</option>}
              </Select>
            </label>
            <label className="block space-y-0.5">
              <span className="text-[10px] font-medium text-muted">Tür</span>
              <Select className="w-full py-1 text-xs" value={node.type} onChange={(e) => set({ type: e.target.value as NodeType })}>
                {NODE_TYPES.map((v) => <option key={v} value={v}>{NODE_TYPE_META[v].label}</option>)}
              </Select>
            </label>
            {!isRoot && (
              <label className="block space-y-0.5">
                <span className="text-[10px] font-medium text-muted">Ebeveyn</span>
                <Select className="w-full py-1 text-xs" value={node.parentId ?? ""} onChange={(e) => set({ parentId: e.target.value })}>
                  {nodes.filter((n) => !blocked.has(n.id)).map((n) => <option key={n.id} value={n.id}>{n.title} ({n.id})</option>)}
                </Select>
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-edge bg-panel2/50 py-2">
      <p className="text-lg font-bold text-accent2">{value}</p>
      <p className="text-[10px] text-muted">{label}</p>
    </div>
  );
}

/* ---------------- Analiz sekmesi ---------------- */

export function AnalysisTab({ detail, currentVersion, canAdd, onAdd }: { detail: ProjectDetailDto | null; currentVersion: VersionDto | null; canAdd: boolean; onAdd: (text: string) => void }) {
  if (!detail || detail.analyses.length === 0) {
    return <EmptyState title="Henüz analiz raporu yok" hint="Üst araç çubuğundaki 'Analiz Et' butonu, güncel yapıyı eleştirel bir mimar gözüyle inceleyip olgunluk skoru üretir." />;
  }
  const forVersion = currentVersion ? detail.analyses.filter((a) => a.versionId === currentVersion.id) : [];
  const shown = forVersion.length > 0 ? forVersion : detail.analyses;
  // U-03: sürüm başına en güncel analizin skoru (analizler yeniden eskiye sıralı gelir).
  const byVersion = new Map<number, number>();
  for (const a of detail.analyses) if (!byVersion.has(a.versionNumber)) byVersion.set(a.versionNumber, a.readinessScore);
  const trend = [...byVersion].map(([version, score]) => ({ version, score })).sort((a, b) => a.version - b.version);
  const addSrc = { versions: detail.versions, draft: detail.draft, clarify: detail.clarify };
  return (
    <div className="space-y-4">
      {trend.length >= 2 && (
        <div className="rounded-lg border border-edge bg-panel2/40 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-muted">Skor trendi</span>
            <span className="text-[10px] text-muted">v{trend[0].version} %{trend[0].score} → v{trend[trend.length - 1].version} %{trend[trend.length - 1].score}</span>
          </div>
          <div className="mt-1 flex justify-center"><ScoreTrend points={trend} width={320} height={56} /></div>
        </div>
      )}
      {forVersion.length === 0 && (
        <p className="rounded-md border border-edge bg-panel2/40 p-2 text-[11px] text-muted">
          Seçili versiyon için analiz yok; en güncel rapor gösteriliyor.
        </p>
      )}
      {shown.map((a) => (
        <div key={a.id} className="space-y-3 rounded-lg border border-edge bg-panel2/40 p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-muted">Olgunluk Skoru · v{a.versionNumber}</p>
              <p className="text-2xl font-bold text-accent2">{a.readinessScore}<span className="text-sm text-muted">/100</span></p>
            </div>
            <span className="text-[10px] text-muted">{formatDate(a.createdAt)}</span>
          </div>
          <div className="space-y-2">
            <ScoreBar label="Kapsam" value={a.report.scores.scope} />
            <ScoreBar label="Mimari Netlik" value={a.report.scores.architectureClarity} />
            <ScoreBar label="Uygulanabilirlik" value={a.report.scores.feasibility} />
          </div>
          <ReportList title="Güçlü Yönler" items={a.report.strengths} tone="added" />
          <ReportList title="Eksik / Tanımsız Noktalar" items={a.report.gaps} tone="modified" onAdd={canAdd ? (t) => onAdd(addLine("gaps", t)) : undefined} stateOf={(t) => addState("gaps", t, addSrc)} />
          <ReportList title="Mantıksal Çelişkiler" items={a.report.contradictions} tone="removed" onAdd={canAdd ? (t) => onAdd(addLine("contradictions", t)) : undefined} stateOf={(t) => addState("contradictions", t, addSrc)} />
          <ReportList title="Teknik Riskler ve Darboğazlar" items={a.report.risks} tone="removed" />
        </div>
      ))}
    </div>
  );
}

function ReportList({ title, items, tone, onAdd, stateOf }: { title: string; items: string[]; tone: "added" | "modified" | "removed"; onAdd?: (text: string) => void; stateOf?: (text: string) => AddState }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className={clsx("mb-1 text-xs font-bold", tone === "added" ? "text-added" : tone === "modified" ? "text-modified" : "text-removed")}>{title}</h4>
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={i} className="rounded bg-panel2/60 px-2 py-1.5 text-[11px] leading-snug text-fg/90">
            {it}
            {stateOf?.(it) === "added" && <p className="mt-1 text-[10px] font-semibold text-added">Projeye eklendi</p>}
            {stateOf?.(it) === "pending" && <p className="mt-1 text-[10px] font-semibold text-modified">Ekleniyor</p>}
            {onAdd && !stateOf?.(it) && (
              <div className="mt-1">
                <Button size="sm" variant="success" onClick={() => onAdd(it)} title="Maddeyi ekleme kutusuna taşır ve netleştirmeyi başlatır">
                  <Plus className="h-3 w-3" /> Projeye ekle
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- Öneriler sekmesi ---------------- */

export function SuggestionsTab({ detail, latestVersion, busy, onApplyBatch, onDismiss }: { detail: ProjectDetailDto | null; latestVersion: VersionDto | null; busy: BusyState; onApplyBatch: (sids: string[]) => void; onDismiss: (sid: string) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  if (!detail || detail.suggestions.length === 0) {
    return <EmptyState title="Henüz öneri yok" hint="'Öner' butonu projenin olgunluğuna uygun özellik, mimari, UX ve hızlı kazanım önerileri üretir. Beğendiklerinizi 'Projeye Ekle' ile seçin, altta biriken sayaçtan tümünü tek seferde uygulayın." />;
  }
  const order = ["feature", "architecture", "ux", "quick_win"];
  const sorted = [...detail.suggestions].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  const applyBusy = busy?.action === "apply";
  const pendingIds = detail.suggestions.filter((s) => s.status === "pending").map((s) => s.id);
  const queued = selected.filter((id) => pendingIds.includes(id));
  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  return (
    <div className="space-y-2">
      {latestVersion && (
        <p className="text-[11px] text-muted">Öneriler güncel yapı (v{latestVersion.versionNumber}) esas alınarak üretilir. “Projeye Ekle” ile önerileri seçin; altta biriken sayaçtan tümünü tek yeni versiyona toplu uygulayın.</p>
      )}
      {sorted.map((s) => (
        <SuggestionCard key={s.id} s={s} applyBusy={applyBusy} selected={queued.includes(s.id)} onToggle={toggle} onDismiss={onDismiss} />
      ))}
      {pendingIds.length > 0 && (
        <div className="sticky bottom-0 -mx-3 -mb-3 mt-3 flex items-center justify-between gap-2 border-t border-edge bg-panel/95 p-3 backdrop-blur">
          <span className="text-xs font-medium text-fg">
            <span className="text-base font-bold text-accent">{queued.length}</span> öneri seçildi
          </span>
          <Button variant="primary" size="sm" busy={applyBusy} disabled={queued.length === 0} onClick={() => onApplyBatch(queued)}>
            <CheckCircle2 className="h-3.5 w-3.5" /> Toplu Önerileri Uygula
          </Button>
        </div>
      )}
    </div>
  );
}

function SuggestionCard({ s, applyBusy, selected, onToggle, onDismiss }: { s: SuggestionDto; applyBusy: boolean; selected: boolean; onToggle: (sid: string) => void; onDismiss: (sid: string) => void }) {
  const isPending = s.status === "pending";
  return (
    <div className={clsx("rounded-lg border p-3 transition-colors", isPending ? (selected ? "border-accent/60 bg-accent/10" : "border-edge bg-panel2/40") : "border-edge/50 bg-panel2/20 opacity-70")}>
      <div className="flex items-center gap-2">
        <Badge tone="accent">{CATEGORY_LABEL[s.category]}</Badge>
        <span className="text-[10px] text-muted">v{s.versionNumber}</span>
        {s.status === "applied" && <Badge tone="added">✓ Uygulandı</Badge>}
        {s.status === "dismissed" && <Badge tone="removed">Reddedildi</Badge>}
        {isPending && selected && <Badge tone="accent">Seçildi</Badge>}
      </div>
      <h4 className="mt-1.5 text-sm font-semibold">{s.title}</h4>
      <p className="mt-1 text-[11px] leading-snug text-muted">{s.description}</p>
      {s.impact && <p className="mt-1 text-[10px] italic text-accent2">Etki: {s.impact}</p>}
      {isPending && (
        <div className="mt-2 flex gap-2">
          <Button variant={selected ? "subtle" : "success"} size="sm" onClick={() => onToggle(s.id)} disabled={applyBusy}>
            {selected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            {selected ? "Seçildi ✓" : "Projeye Ekle"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onDismiss(s.id)} disabled={applyBusy}>
            Reddet
          </Button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Prompt sekmesi ---------------- */

export function PromptTab({ detail, busy, onGenerate }: { detail: ProjectDetailDto | null; busy: BusyState; onGenerate: (f: PromptFormat, range?: { fromVersion: number; toVersion: number }) => void }) {
  const [format, setFormat] = useState<PromptFormat>("master");
  const [fromV, setFromV] = useState<number | null>(null);
  const [toV, setToV] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!detail) return <EmptyState title="Proje seçilmedi" />;

  const copy = async (id: string, content: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const download = (name: string, content: string) => {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const nums = detail.versions.map((v) => v.versionNumber);
  const latestNo = nums.length ? nums[nums.length - 1] : 0;
  const to = toV !== null && nums.includes(toV) ? toV : latestNo;
  const from = fromV !== null && nums.includes(fromV) && fromV < to ? fromV : Math.max(nums[0] ?? 1, to - 1);
  const deltaBlocked = format === "delta" && (nums.length < 2 || from >= to);

  const slug = detail.project.title.toLocaleLowerCase("tr").replace(/[^a-z0-9ğüşıöç]+/gi, "-").replace(/^-+|-+$/g, "");

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Select className="w-full" value={format} onChange={(e) => setFormat(e.target.value as PromptFormat)}>
          <option value="master">Tek Parça Ana Prompt</option>
          <option value="phased">Fazlı Uygulama Planı</option>
          <option value="steps">Çok Aşamalı Plan (onaylı adımlar)</option>
          <option value="docs">Teknik Doküman Paketi (PRD + ARCH + TASKS)</option>
          <option value="all">Herşey — Tüm Formatlar Bir Arada</option>
          <option value="delta">Fark Promptu (iki sürüm arası)</option>
        </Select>
        {format === "delta" && (
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-muted">
              <Select className="flex-1" value={from} onChange={(e) => setFromV(Number(e.target.value))} disabled={nums.length < 2}>
                {nums.slice(0, -1).map((n) => <option key={n} value={n}>v{n}</option>)}
              </Select>
              →
              <Select className="flex-1" value={to} onChange={(e) => setToV(Number(e.target.value))} disabled={nums.length < 2}>
                {nums.slice(1).map((n) => <option key={n} value={n}>v{n}</option>)}
              </Select>
            </div>
            <p className="text-[11px] text-muted">
              {nums.length < 2 ? "Fark promptu için en az iki sürüm gerekir; tam prompt için Tek Parça Ana Prompt'u kullanın." : "Yalnız bu iki sürüm arasında eklenen, değişen ve kaldırılan öğeler promptlanır; çalışan kod yeniden yazdırılmaz."}
            </p>
          </div>
        )}
        <Button variant="primary" className="w-full" onClick={() => onGenerate(format, format === "delta" ? { fromVersion: from, toVersion: to } : undefined)} busy={busy?.action === "prompt"} disabled={!detail.project.currentVersionNumber || deltaBlocked}>
          <FileCode2 className="h-4 w-4" /> Prompt Çıkar
        </Button>
      </div>
      {detail.prompts.length === 0 && (
        <EmptyState title="Henüz prompt üretilmedi" hint="Format seçip 'Üret' butonuna basın. Çıktı Cursor, Claude Code veya Copilot'a doğrudan verilebilir." />
      )}
      {detail.prompts.map((pr) => (
        <div key={pr.id} className="rounded-lg border border-edge bg-panel2/40 p-3">
          <div className="flex items-center gap-2">
            <Badge tone="accent">{FORMAT_LABEL[pr.format]}</Badge>
            <span className="text-[10px] text-muted">{pr.fromVersionNumber != null ? `v${pr.fromVersionNumber} → v${pr.versionNumber}` : `v${pr.versionNumber}`} · {formatDate(pr.createdAt)}</span>
          </div>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-bg/70 p-2.5 text-[11px] leading-relaxed text-fg/90">{pr.contentMarkdown}</pre>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => copy(pr.id, pr.contentMarkdown)}>
              {copiedId === pr.id ? <Check className="h-3 w-3 text-added" /> : <Copy className="h-3 w-3" />}
              {copiedId === pr.id ? "Kopyalandı" : "Kopyala"}
            </Button>
            <Button size="sm" onClick={() => download(`${slug}-${pr.format}-v${pr.versionNumber}.md`, pr.contentMarkdown)}>
              <Download className="h-3 w-3" /> .md İndir
            </Button>
          </div>
          {(pr.format === "docs" || pr.format === "all") && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {splitPromptFiles(pr.contentMarkdown).map((f) => (
                <Button key={f.name} size="sm" variant="subtle" onClick={() => download(f.name, f.content)} title={`${f.name} dosyasını ayrı indir`}>
                  <Download className="h-3 w-3" /> {f.name} indir
                </Button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
