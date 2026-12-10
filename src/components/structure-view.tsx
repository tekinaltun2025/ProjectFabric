"use client";

import { useEffect, useMemo, useState } from "react";
import { Boxes, Puzzle, Database, Plug, Scale, Monitor, ArrowRight, GitCompareArrows } from "lucide-react";
import clsx from "clsx";
import type { VersionDto } from "@/lib/dto";
import { acceptanceOf, type Structure, type StructureNode, type NodeType } from "@/lib/types";
import { computeProjectDiff, statusOf, diffCounts, type ProjectDiff } from "@/lib/diff";
import { NODE_TYPE_META, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/node-meta";
import { Badge, Select } from "./ui";

const TYPE_ICON: Record<NodeType, typeof Boxes> = {
  module: Boxes,
  feature: Puzzle,
  data_model: Database,
  integration: Plug,
  rule: Scale,
  screen: Monitor,
};

interface Props {
  versions: VersionDto[];
  currentVersionNumber: number;
  /** T-06: "bozuldu" gösterilecek düğümler. */
  brokenIds?: string[];
}

export default function StructureView({ versions, currentVersionNumber, brokenIds = [] }: Props) {
  const [mode, setMode] = useState<"tree" | "compare">("tree");
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(currentVersionNumber);

  useEffect(() => {
    setTo(currentVersionNumber);
    setFrom(Math.max(0, currentVersionNumber - 1));
  }, [currentVersionNumber]);

  const current = versions.find((v) => v.versionNumber === currentVersionNumber) ?? null;
  const fromV = versions.find((v) => v.versionNumber === from) ?? null;
  const toV = versions.find((v) => v.versionNumber === to) ?? null;

  const compareDiff: ProjectDiff | null = useMemo(() => {
    if (mode !== "compare" || !toV) return null;
    return computeProjectDiff(fromV?.structure ?? null, toV.structure);
  }, [mode, fromV, toV]);

  if (!current) return null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-edge bg-panel px-4 py-2">
        <div className="flex rounded-md border border-edge bg-panel2 p-0.5">
          <button
            className={clsx("rounded px-3 py-1 text-xs font-medium cursor-pointer", mode === "tree" ? "bg-accent text-white" : "text-muted hover:text-fg")}
            onClick={() => setMode("tree")}
          >
            Ağaç Görünümü
          </button>
          <button
            className={clsx("flex items-center gap-1 rounded px-3 py-1 text-xs font-medium cursor-pointer", mode === "compare" ? "bg-accent text-white" : "text-muted hover:text-fg")}
            onClick={() => setMode("compare")}
          >
            <GitCompareArrows className="h-3.5 w-3.5" /> Versiyon Karşılaştır
          </button>
        </div>
        {mode === "compare" && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Select value={from} onChange={(e) => setFrom(Number(e.target.value))}>
              <option value={0}>Başlangıç (boş)</option>
              {versions.map((v) => (
                <option key={v.id} value={v.versionNumber}>v{v.versionNumber}</option>
              ))}
            </Select>
            <ArrowRight className="h-3.5 w-3.5" />
            <Select value={to} onChange={(e) => setTo(Number(e.target.value))}>
              {versions.map((v) => (
                <option key={v.id} value={v.versionNumber}>v{v.versionNumber}</option>
              ))}
            </Select>
            {compareDiff && (
              <span className="ml-2 flex gap-1">
                <Badge tone="added">+{diffCounts(compareDiff).added}</Badge>
                <Badge tone="modified">~{diffCounts(compareDiff).modified}</Badge>
                <Badge tone="removed">-{diffCounts(compareDiff).removed}</Badge>
              </span>
            )}
          </div>
        )}
        {mode === "tree" && (
          <span className="text-xs text-muted">
            v{current.versionNumber} yapısal dokümanı — rozetler bir önceki versiyona göre farkı gösterir
          </span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {mode === "tree" ? (
          <TreeView version={current} brokenIds={brokenIds} />
        ) : compareDiff && toV ? (
          <CompareView diff={compareDiff} fromStructure={fromV?.structure ?? null} toStructure={toV.structure} />
        ) : null}
      </div>
    </div>
  );
}

/* ---------------- Ağaç görünümü ---------------- */

function TreeView({ version, brokenIds }: { version: VersionDto; brokenIds: string[] }) {
  const s = version.structure;
  const children = new Map<string | null, StructureNode[]>();
  for (const n of s.nodes) {
    const key = n.parentId;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(n);
  }
  const titleOf = (id: string) => s.nodes.find((n) => n.id === id)?.title ?? id;

  function renderNode(n: StructureNode, depth: number) {
    const meta = NODE_TYPE_META[n.type];
    const Icon = TYPE_ICON[n.type];
    const st = statusOf(version.diff, "nodes", n.id);
    return (
      <div key={n.id}>
        <div
          className={clsx(
            "mb-1 rounded-md border px-3 py-2",
            st === "added" && "border-added/40 bg-added/5",
            st === "modified" && "border-modified/40 bg-modified/5",
            st === "unchanged" && "border-edge bg-panel2/40"
          )}
          style={{ marginLeft: depth * 20 }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="h-3.5 w-3.5" style={{ color: meta.color }} />
            <span className="text-sm font-semibold">{n.title}</span>
            <span className="text-[10px] uppercase tracking-wide" style={{ color: meta.color }}>{meta.label}</span>
            {st === "added" && <Badge tone="added">+ Yeni</Badge>}
            {st === "modified" && <Badge tone="modified">~ Güncellendi</Badge>}
            <span className="ml-auto flex gap-1">
              <Badge>{PRIORITY_LABEL[n.priority]}</Badge>
              {brokenIds.includes(n.id) && <Badge tone="removed">⚠ Bozuldu</Badge>}
              <Badge tone={n.status === "verified" ? "verified" : "neutral"}>{STATUS_LABEL[n.status]}</Badge>
              <Badge className="font-mono">{n.id}</Badge>
            </span>
          </div>
          {n.description && <p className="mt-1 text-xs text-muted">{n.description}</p>}
          {acceptanceOf(n).length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-muted" data-testid="tree-acceptance">
              {acceptanceOf(n).map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
        </div>
        {(children.get(n.id) ?? []).map((c) => renderNode(c, depth + 1))}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <section className="rounded-lg border border-edge bg-panel p-4">
        <div className="mb-2 flex items-center gap-2">
          <h3 className="text-sm font-bold">Özet & Hedef Kitle</h3>
          {version.diff.overviewChanged && <Badge tone="modified">~ Güncellendi</Badge>}
        </div>
        <dl className="space-y-1.5 text-xs">
          <div><dt className="inline font-semibold text-muted">Özet: </dt><dd className="inline">{s.overview.summary || "—"}</dd></div>
          <div><dt className="inline font-semibold text-muted">Problem: </dt><dd className="inline">{s.overview.problem || "—"}</dd></div>
          <div><dt className="inline font-semibold text-muted">Hedef Kitle: </dt><dd className="inline">{s.overview.targetAudience || "—"}</dd></div>
        </dl>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-bold">Modüller, Özellikler ve Alt Bileşenler</h3>
        {(children.get(null) ?? []).map((n) => renderNode(n, 0))}
      </section>

      {s.edges.length > 0 && (
        <section className="rounded-lg border border-edge bg-panel p-4">
          <h3 className="mb-2 text-sm font-bold">Bağlantılar</h3>
          <ul className="space-y-1">
            {s.edges.map((e) => {
              const st = statusOf(version.diff, "edges", e.id);
              return (
                <li key={e.id} className="flex items-center gap-2 text-xs">
                  <span className="font-medium">{titleOf(e.source)}</span>
                  <ArrowRight className="h-3 w-3 text-muted" />
                  <span className="font-medium">{titleOf(e.target)}</span>
                  {e.label && <span className="text-muted">({e.label})</span>}
                  {st === "added" && <Badge tone="added">+ Yeni</Badge>}
                  {st === "modified" && <Badge tone="modified">~ Güncellendi</Badge>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {s.techDecisions.length > 0 && (
        <section className="rounded-lg border border-edge bg-panel p-4">
          <h3 className="mb-2 text-sm font-bold">Teknik Kararlar</h3>
          <ul className="space-y-2">
            {s.techDecisions.map((t) => {
              const st = statusOf(version.diff, "techDecisions", t.id);
              return (
                <li key={t.id} className="text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{t.title}</span>
                    {st === "added" && <Badge tone="added">+ Yeni</Badge>}
                    {st === "modified" && <Badge tone="modified">~ Güncellendi</Badge>}
                  </div>
                  {t.rationale && <p className="mt-0.5 text-muted">{t.rationale}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ---------------- Karşılaştırma görünümü ---------------- */

const NODE_FIELD_LABEL: Record<string, string> = {
  title: "Başlık",
  description: "Açıklama",
  parentId: "Ebeveyn",
  type: "Tip",
  priority: "Öncelik",
  status: "Durum",
};

function CompareView({ diff, fromStructure, toStructure }: { diff: ProjectDiff; fromStructure: Structure | null; toStructure: Structure }) {
  const fromNodes = new Map((fromStructure?.nodes ?? []).map((n) => [n.id, n]));
  const toNodes = new Map(toStructure.nodes.map((n) => [n.id, n]));
  const fromEdges = new Map((fromStructure?.edges ?? []).map((e) => [e.id, e]));
  const toEdges = new Map(toStructure.edges.map((e) => [e.id, e]));
  const fromTd = new Map((fromStructure?.techDecisions ?? []).map((t) => [t.id, t]));
  const toTd = new Map(toStructure.techDecisions.map((t) => [t.id, t]));
  const titleOf = (id: string) => toNodes.get(id)?.title ?? fromNodes.get(id)?.title ?? id;
  const counts = diffCounts(diff);
  const empty = counts.added + counts.modified + counts.removed === 0 && !diff.overviewChanged;

  if (empty) {
    return <p className="py-10 text-center text-sm text-muted">Seçilen iki versiyon arasında yapısal fark yok.</p>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {diff.overviewChanged && fromStructure && (
        <Section title="Özet & Hedef Kitle" tone="modified">
          {(["summary", "problem", "targetAudience"] as const).map((f) => {
            const label = f === "summary" ? "Özet" : f === "problem" ? "Problem" : "Hedef Kitle";
            if (fromStructure.overview[f] === toStructure.overview[f]) return null;
            return (
              <div key={f} className="mb-2 text-xs">
                <p className="font-semibold text-muted">{label}</p>
                <p className="mt-0.5 rounded bg-removed/10 px-2 py-1 text-removed/90 line-through decoration-removed/50">{fromStructure.overview[f] || "(boş)"}</p>
                <p className="mt-0.5 rounded bg-added/10 px-2 py-1 text-added">{toStructure.overview[f] || "(boş)"}</p>
              </div>
            );
          })}
        </Section>
      )}

      {diff.added.nodes.length > 0 && (
        <Section title={`Eklenen Düğümler (${diff.added.nodes.length})`} tone="added">
          {diff.added.nodes.map((id) => {
            const n = toNodes.get(id)!;
            return <NodeBlock key={id} n={n} tone="added" parentTitle={n.parentId ? titleOf(n.parentId) : null} />;
          })}
        </Section>
      )}

      {diff.modified.nodes.length > 0 && (
        <Section title={`Güncellenen Düğümler (${diff.modified.nodes.length})`} tone="modified">
          {diff.modified.nodes.map((id) => {
            const old = fromNodes.get(id)!;
            const n = toNodes.get(id)!;
            const fields = (Object.keys(NODE_FIELD_LABEL) as (keyof StructureNode)[]).filter(
              (f) => JSON.stringify(old[f]) !== JSON.stringify(n[f])
            );
            return (
              <div key={id} className="mb-2 rounded-md border border-modified/40 bg-modified/5 p-3">
                <p className="text-sm font-semibold">{n.title} <span className="font-mono text-[10px] text-muted">{id}</span></p>
                <div className="mt-1.5 space-y-1">
                  {fields.map((f) => (
                    <div key={f} className="text-xs">
                      <span className="font-semibold text-muted">{NODE_FIELD_LABEL[f]}: </span>
                      <span className="rounded bg-removed/10 px-1.5 py-0.5 text-removed/90 line-through decoration-removed/50">{String(old[f] ?? "—")}</span>
                      <ArrowRight className="mx-1 inline h-3 w-3 text-muted" />
                      <span className="rounded bg-added/10 px-1.5 py-0.5 text-added">{String(n[f] ?? "—")}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </Section>
      )}

      {diff.removed.nodes.length > 0 && (
        <Section title={`Kaldırılan Düğümler (${diff.removed.nodes.length})`} tone="removed">
          {diff.removed.nodes.map((id) => {
            const n = fromNodes.get(id)!;
            return <NodeBlock key={id} n={n} tone="removed" parentTitle={n.parentId ? titleOf(n.parentId) : null} />;
          })}
        </Section>
      )}

      {(diff.added.edges.length > 0 || diff.modified.edges.length > 0 || diff.removed.edges.length > 0) && (
        <Section title="Bağlantı Değişiklikleri" tone="neutral">
          {diff.added.edges.map((id) => {
            const e = toEdges.get(id)!;
            return <EdgeLine key={id} text={`${titleOf(e.source)} → ${titleOf(e.target)}${e.label ? ` (${e.label})` : ""}`} tone="added" />;
          })}
          {diff.modified.edges.map((id) => {
            const o = fromEdges.get(id)!;
            const e = toEdges.get(id)!;
            return <EdgeLine key={id} text={`${titleOf(o.source)} → ${titleOf(o.target)} (${o.label || "etiketsiz"}) ⟶ ${titleOf(e.source)} → ${titleOf(e.target)} (${e.label || "etiketsiz"})`} tone="modified" />;
          })}
          {diff.removed.edges.map((id) => {
            const e = fromEdges.get(id)!;
            return <EdgeLine key={id} text={`${titleOf(e.source)} → ${titleOf(e.target)}${e.label ? ` (${e.label})` : ""}`} tone="removed" />;
          })}
        </Section>
      )}

      {(diff.added.techDecisions.length > 0 || diff.modified.techDecisions.length > 0 || diff.removed.techDecisions.length > 0) && (
        <Section title="Teknik Karar Değişiklikleri" tone="neutral">
          {diff.added.techDecisions.map((id) => {
            const t = toTd.get(id)!;
            return <EdgeLine key={id} text={`${t.title}${t.rationale ? ` — ${t.rationale}` : ""}`} tone="added" />;
          })}
          {diff.modified.techDecisions.map((id) => {
            const o = fromTd.get(id)!;
            const t = toTd.get(id)!;
            return <EdgeLine key={id} text={`${o.title} ⟶ ${t.title}${t.rationale ? ` — ${t.rationale}` : ""}`} tone="modified" />;
          })}
          {diff.removed.techDecisions.map((id) => {
            const t = fromTd.get(id)!;
            return <EdgeLine key={id} text={t.title} tone="removed" />;
          })}
        </Section>
      )}

      {diff.impactedConnections.length > 0 && (
        <p className="text-[11px] text-muted">
          Etkilenen bağlantılar: {diff.impactedConnections.map((id) => id).join(", ")}
        </p>
      )}
    </div>
  );
}

function Section({ title, tone, children }: { title: string; tone: "added" | "modified" | "removed" | "neutral"; children: React.ReactNode }) {
  return (
    <section
      className={clsx(
        "rounded-lg border p-4",
        tone === "added" && "border-added/40 bg-added/5",
        tone === "modified" && "border-modified/40 bg-modified/5",
        tone === "removed" && "border-removed/40 bg-removed/5",
        tone === "neutral" && "border-edge bg-panel"
      )}
    >
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      {children}
    </section>
  );
}

function NodeBlock({ n, tone, parentTitle }: { n: StructureNode; tone: "added" | "removed"; parentTitle: string | null }) {
  const meta = NODE_TYPE_META[n.type];
  return (
    <div className={clsx("mb-2 rounded-md border p-3", tone === "added" ? "border-added/40 bg-added/5" : "border-removed/40 bg-removed/5 opacity-80")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx("text-sm font-semibold", tone === "removed" && "line-through")}>{n.title}</span>
        <span className="text-[10px] uppercase" style={{ color: meta.color }}>{meta.label}</span>
        <Badge tone={tone}>{tone === "added" ? "+ Yeni" : "- Kaldırıldı"}</Badge>
        <span className="font-mono text-[10px] text-muted">{n.id}</span>
      </div>
      {parentTitle && <p className="mt-0.5 text-[11px] text-muted">Ebeveyn: {parentTitle}</p>}
      {n.description && <p className="mt-1 text-xs text-muted">{n.description}</p>}
    </div>
  );
}

function EdgeLine({ text, tone }: { text: string; tone: "added" | "modified" | "removed" }) {
  return (
    <p
      className={clsx(
        "mb-1 rounded px-2 py-1 text-xs",
        tone === "added" && "bg-added/10 text-added",
        tone === "modified" && "bg-modified/10 text-modified",
        tone === "removed" && "bg-removed/10 text-removed line-through decoration-removed/50"
      )}
    >
      {tone === "added" ? "+ " : tone === "removed" ? "- " : "~ "}
      {text}
    </p>
  );
}
