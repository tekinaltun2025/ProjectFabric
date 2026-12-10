import { computeProjectDiff } from "./diff";
import { acceptanceOf, type Structure, type StructureNode, type StructureEdge, type TechDecision, type Overview } from "./types";

/**
 * U-04: iki sürüm arasındaki fark promptunun GİRDİSİ (LLM'siz, saf). Faz 4 ("Kodla") aynı işlevi kullanır.
 * Yalnız eklenen ve değişen öğelerin tam içeriği, kaldırılanların listesi, etkilenen bağlantılar ve
 * ilgili teknik kararlar girer; değişmemiş düğümlerin açıklamaları girmez (yalnız kimlik, tür, başlık).
 */

export interface Changed<T> {
  before: T;
  after: T;
}

export interface DeltaInput {
  added: { nodes: StructureNode[]; edges: StructureEdge[]; techDecisions: TechDecision[] };
  modified: { nodes: Changed<StructureNode>[]; edges: Changed<StructureEdge>[]; techDecisions: Changed<TechDecision>[] };
  removed: { nodes: { id: string; type: string; title: string }[]; edges: StructureEdge[]; techDecisions: { id: string; title: string }[] };
  /** Değişen düğümlere dokunan ya da kaldırılan bağlantılar (hedef sürümdeki hâliyle; kaldırılanlar eski hâliyle). */
  impactedConnections: StructureEdge[];
  overview: { changed: boolean; before?: Overview; after?: Overview };
  /** Hedef sürümdeki tüm düğümler: yalnız kısa bağlam. */
  context: { id: string; type: string; title: string }[];
  counts: { added: number; modified: number; removed: number };
}

export function buildDeltaInput(from: Structure, to: Structure): DeltaInput {
  const diff = computeProjectDiff(from, to);
  // T-01: ölçütler fark girdisinde görünür; eski sürümlerde eksik alan `[]` olarak gösterilir (ikisi aynı sayılır).
  const withAcc = (n: StructureNode): StructureNode => ({ ...n, acceptance: acceptanceOf(n) });
  const fromNodes = new Map(from.nodes.map((n) => [n.id, withAcc(n)]));
  const toNodes = new Map(to.nodes.map((n) => [n.id, withAcc(n)]));
  const fromEdges = new Map(from.edges.map((e) => [e.id, e]));
  const toEdges = new Map(to.edges.map((e) => [e.id, e]));
  const fromTd = new Map(from.techDecisions.map((t) => [t.id, t]));
  const toTd = new Map(to.techDecisions.map((t) => [t.id, t]));
  const pick = <T>(m: Map<string, T>, ids: string[]) => ids.map((id) => m.get(id)!);
  const pair = <T>(a: Map<string, T>, b: Map<string, T>, ids: string[]): Changed<T>[] => ids.map((id) => ({ before: a.get(id)!, after: b.get(id)! }));

  return {
    added: { nodes: pick(toNodes, diff.added.nodes), edges: pick(toEdges, diff.added.edges), techDecisions: pick(toTd, diff.added.techDecisions) },
    modified: {
      nodes: pair(fromNodes, toNodes, diff.modified.nodes),
      edges: pair(fromEdges, toEdges, diff.modified.edges),
      techDecisions: pair(fromTd, toTd, diff.modified.techDecisions),
    },
    removed: {
      nodes: diff.removed.nodes.map((id) => ({ id, type: fromNodes.get(id)!.type, title: fromNodes.get(id)!.title })),
      edges: pick(fromEdges, diff.removed.edges),
      techDecisions: diff.removed.techDecisions.map((id) => ({ id, title: fromTd.get(id)!.title })),
    },
    impactedConnections: diff.impactedConnections.map((id) => toEdges.get(id) ?? fromEdges.get(id)!),
    overview: diff.overviewChanged ? { changed: true, before: from.overview, after: to.overview } : { changed: false },
    context: to.nodes.map((n) => ({ id: n.id, type: n.type, title: n.title })),
    counts: diff.counts,
  };
}
