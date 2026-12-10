"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Circle, Loader, ShieldCheck } from "lucide-react";
import clsx from "clsx";
import type { VersionDto } from "@/lib/dto";
import type { StructureNode } from "@/lib/types";
import { statusOf, type DiffStatus } from "@/lib/diff";
import { Badge, Spinner } from "./ui";
import { STATUS_TEXT, TYPE_LABEL } from "./format";

const STATUS_ICON = { planned: Circle, in_progress: Loader, done: CheckCircle2, verified: ShieldCheck } as const;
const INDENT = 20;
const MAX_LEVEL = 3;

interface Item {
  node: StructureNode;
  status: DiffStatus;
  children: Item[];
}

/** Yeni tasarımın Liste görünümü (Plan): özet + düğüm ağacı. Haritayla aynı veri ve rozetler; satıra basınca çekmece açılır. */
export default function PlanList({ version, prevVersion, selectedNodeId, codingIds, brokenIds, bottomReserve, onSelectNode }: { version: VersionDto; prevVersion: VersionDto | null; selectedNodeId: string | null; codingIds: string[]; brokenIds: string[]; bottomReserve: number; onSelectNode: (id: string) => void }) {
  const roots = useMemo(() => {
    const nodes: { node: StructureNode; status: DiffStatus }[] = version.structure.nodes.map((n) => ({ node: n, status: statusOf(version.diff, "nodes", n.id) }));
    // Önceki sürümden kaldırılanlar "Silinecek" olarak görünür (haritayla aynı).
    if (prevVersion) {
      const ids = new Set(version.structure.nodes.map((n) => n.id));
      for (const n of prevVersion.structure.nodes) if (!ids.has(n.id)) nodes.push({ node: n, status: "removed" });
    }
    const byId = new Map<string, Item>(nodes.map((x) => [x.node.id, { ...x, children: [] }]));
    const top: Item[] = [];
    for (const it of byId.values()) {
      const parent = it.node.parentId ? byId.get(it.node.parentId) : undefined;
      (parent ? parent.children : top).push(it);
    }
    return top;
  }, [version, prevVersion]);
  const coding = useMemo(() => new Set(codingIds), [codingIds]);
  const broken = useMemo(() => new Set(brokenIds), [brokenIds]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setClosed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const renderItems = (items: Item[], depth: number) => (
    <ul className="space-y-2">
      {items.map((it) => {
        const open = !closed.has(it.node.id);
        return (
          <li key={it.node.id}>
            <Row item={it} depth={depth} open={open} hasKids={it.children.length > 0} selected={selectedNodeId === it.node.id} coding={coding.has(it.node.id)} broken={broken.has(it.node.id)} onToggle={() => toggle(it.node.id)} onSelect={() => onSelectNode(it.node.id)} />
            {it.children.length > 0 && open && <div className="mt-2">{renderItems(it.children, depth + 1)}</div>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="h-full overflow-y-auto" data-testid="plan-list">
      <div className="max-w-[760px] px-4 pt-6 min-[900px]:px-8" style={{ paddingBottom: bottomReserve + 32 }}>
        <Summary version={version} />
        <h2 className="mb-3 mt-8 text-xl font-bold leading-7">Plan <span className="text-base font-normal text-muted">({version.structure.nodes.length} düğüm)</span></h2>
        {renderItems(roots, 0)}
      </div>
    </div>
  );
}

/** Projenin özeti, problemi ve hedef kitlesi: 4 satıra kısılır, "Devamını göster" ile açılır. */
function Summary({ version }: { version: VersionDto }) {
  const o = version.structure.overview;
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector("p");
    if (el && !expanded) setOverflowing(el.scrollHeight > el.clientHeight + 1 || !!o.problem || !!o.targetAudience);
  }, [o.summary, o.problem, o.targetAudience, expanded]);
  const items: [string, string][] = expanded ? [["Özet", o.summary], ["Problem", o.problem], ["Hedef kitle", o.targetAudience]] : [["Özet", o.summary]];
  return (
    <section aria-label="Proje özeti" className="rounded-[14px] border border-edge bg-panel p-4 min-[900px]:p-6">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-[17px] font-semibold leading-6">Özet ve hedef kitle</h2>
        {version.diff.overviewChanged && <Badge tone="modified">Değişti</Badge>}
      </div>
      {/* Kısılmış hâlde yalnız özet, en çok 4 satır; açılınca özet, problem ve hedef kitle. */}
      <div id="plan-ozet" ref={ref} className="space-y-1 text-base">
        {items.map(([label, text]) => (
          <p key={label} className={clsx("max-w-[72ch]", !expanded && "line-clamp-4")}>
            <span className="font-semibold text-muted">{label}: </span>
            {text || "—"}
          </p>
        ))}
      </div>
      {(overflowing || expanded) && (
        <button type="button" aria-expanded={expanded} aria-controls="plan-ozet" onClick={() => setExpanded((v) => !v)} className="mt-1 inline-flex min-h-11 cursor-pointer items-center rounded-[10px] text-base font-semibold text-accent2 hover:underline">
          {expanded ? "Daha az göster" : "Devamını göster"}
        </button>
      )}
    </section>
  );
}

function Row({ item, depth, open, hasKids, selected, coding, broken, onToggle, onSelect }: { item: Item; depth: number; open: boolean; hasKids: boolean; selected: boolean; coding: boolean; broken: boolean; onToggle: () => void; onSelect: () => void }) {
  const { node, status } = item;
  const removed = status === "removed";
  const StatusIcon = STATUS_ICON[node.status];
  const badgeText = coding ? "Yazılıyor" : broken && !removed ? "Bozuldu" : status === "added" ? "Yeni" : status === "modified" ? "Değişti" : removed ? "Silinecek" : "";
  const ring = status === "added" ? "var(--color-added)" : status === "modified" ? "var(--color-modified)" : removed ? "var(--color-removed)" : "var(--color-edge)";
  return (
    <div className="flex items-stretch gap-1" style={{ marginLeft: Math.min(depth, MAX_LEVEL) * INDENT }}>
      {hasKids ? (
        <button type="button" aria-expanded={open} aria-label={`${node.title}: alt düğümler`} onClick={onToggle} className="flex h-auto min-h-14 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-muted hover:bg-panel2 hover:text-fg">
          <ChevronDown aria-hidden className={clsx("h-5 w-5 transition-transform", !open && "-rotate-90")} />
        </button>
      ) : (
        <span aria-hidden className="w-11 shrink-0" />
      )}
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={clsx(
          "relative flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 overflow-hidden rounded-[14px] bg-panel py-2 pl-4 pr-3 text-left transition-colors hover:bg-panel2",
          selected && "bg-panel2 shadow-[0_0_0_2px_var(--color-accent)]",
          removed && "opacity-70"
        )}
        style={{ border: `${status === "unchanged" ? 1 : 2}px ${removed ? "dashed" : "solid"} ${ring}` }}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: `var(--type-${node.type.replace("_", "-")})` }} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium leading-[18px] text-muted">{TYPE_LABEL[node.type]}</span>
          <span className="line-clamp-2 block text-base font-semibold leading-6">{node.title}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {badgeText && (coding ? <Badge tone="accent" icon={<Spinner className="h-3 w-3" />}>{badgeText}</Badge> : <Badge tone={badgeText === "Yeni" ? "added" : badgeText === "Değişti" ? "modified" : "removed"}>{badgeText}</Badge>)}
          {!removed && (
            <span className="inline-flex items-center gap-1 text-[13px] font-medium leading-[18px] text-muted">
              <StatusIcon aria-hidden className="h-3.5 w-3.5" />
              {STATUS_TEXT[node.status]}
            </span>
          )}
        </span>
      </button>
    </div>
  );
}
