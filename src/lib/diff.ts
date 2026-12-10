import { acceptanceOf, type Structure, type StructureNode, type StructureEdge, type TechDecision } from "./types";

/**
 * Deterministik proje farkı.
 * LLM'e DEĞİL, koda bırakılır: düğüm ID'leri korunduğu sürece
 * eklenen/değişen/kaldırılan öğeler %100 kesinlikle hesaplanır.
 */

export interface DiffBucket {
  nodes: string[];
  edges: string[];
  techDecisions: string[];
}

export interface ProjectDiff {
  added: DiffBucket;
  modified: DiffBucket;
  removed: DiffBucket;
  /** Düğüm değişimlerinden etkilenen bağlantı (kenar) ID'leri. */
  impactedConnections: string[];
  overviewChanged: boolean;
  counts: { added: number; modified: number; removed: number };
}

export type DiffStatus = "added" | "modified" | "removed" | "unchanged";

/**
 * T-01: `acceptance` alanı eski sürümlerde yoktur; eksik alan ile `[]` AYNI parmak izini verir, böylece eski bir
 * sürümle karşılaştırmada tüm düğümler "değişti" görünmez. Boş ölçüt dizisi parmak izine hiç girmez.
 */
export function nodeFingerprint(n: StructureNode): string {
  const base: unknown[] = [n.parentId, n.type, n.title, n.description, n.priority, n.status];
  const acc = acceptanceOf(n);
  return JSON.stringify(acc.length > 0 ? [...base, acc] : base);
}
function edgeFingerprint(e: StructureEdge): string {
  return JSON.stringify([e.source, e.target, e.label]);
}
function tdFingerprint(t: TechDecision): string {
  return JSON.stringify([t.title, t.rationale]);
}

function diffById<T extends { id: string }>(
  prev: T[],
  next: T[],
  fingerprint: (item: T) => string
): { added: string[]; modified: string[]; removed: string[] } {
  const prevMap = new Map(prev.map((p) => [p.id, p]));
  const nextMap = new Map(next.map((n) => [n.id, n]));
  const added: string[] = [];
  const modified: string[] = [];
  const removed: string[] = [];
  for (const [id, item] of nextMap) {
    const old = prevMap.get(id);
    if (!old) added.push(id);
    else if (fingerprint(old) !== fingerprint(item)) modified.push(id);
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) removed.push(id);
  }
  return { added, modified, removed };
}

export function computeProjectDiff(prev: Structure | null, next: Structure): ProjectDiff {
  const p: Structure = prev ?? {
    overview: { summary: "", problem: "", targetAudience: "" },
    nodes: [],
    edges: [],
    techDecisions: [],
  };
  const nd = diffById(p.nodes, next.nodes, nodeFingerprint);
  const ed = diffById(p.edges, next.edges, edgeFingerprint);
  const td = diffById(p.techDecisions, next.techDecisions, tdFingerprint);

  const changedNodeIds = new Set([...nd.added, ...nd.modified, ...nd.removed]);
  const impacted = new Set<string>();
  for (const e of next.edges) {
    if (changedNodeIds.has(e.source) || changedNodeIds.has(e.target)) impacted.add(e.id);
  }
  // Kaldırılan kenarlar da etkilenen bağlantılardır.
  for (const id of ed.removed) impacted.add(id);

  const overviewChanged =
    p.overview.summary !== next.overview.summary ||
    p.overview.problem !== next.overview.problem ||
    p.overview.targetAudience !== next.overview.targetAudience;

  const sum = (b: DiffBucket) => b.nodes.length + b.edges.length + b.techDecisions.length;
  const addedBucket = { nodes: nd.added, edges: ed.added, techDecisions: td.added };
  const modifiedBucket = { nodes: nd.modified, edges: ed.modified, techDecisions: td.modified };
  const removedBucket = { nodes: nd.removed, edges: ed.removed, techDecisions: td.removed };

  return {
    added: addedBucket,
    modified: modifiedBucket,
    removed: removedBucket,
    impactedConnections: [...impacted],
    overviewChanged,
    counts: {
      added: sum(addedBucket),
      modified: sum(modifiedBucket),
      removed: sum(removedBucket),
    },
  };
}

/** Bir düğüm/kenar/teknik kararın diff durumunu döndürür (UI rozetleri için). */
export function statusOf(diff: ProjectDiff | null, kind: keyof DiffBucket, id: string): DiffStatus {
  if (!diff) return "unchanged";
  if (diff.added[kind].includes(id)) return "added";
  if (diff.modified[kind].includes(id)) return "modified";
  if (diff.removed[kind].includes(id)) return "removed";
  return "unchanged";
}

/** Diff'i kısa Türkçe özet metnine çevirir (zaman çizelgesi rozetleri için). */
export function diffCounts(diff: ProjectDiff): { added: number; modified: number; removed: number } {
  const sum = (b: DiffBucket) => b.nodes.length + b.edges.length + b.techDecisions.length;
  return { added: sum(diff.added), modified: sum(diff.modified), removed: sum(diff.removed) };
}
