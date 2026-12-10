import dagre from "@dagrejs/dagre";
import { Position, type Edge, type Node } from "@xyflow/react";
import type { VersionDto } from "@/lib/dto";
import type { StructureNode } from "@/lib/types";
import { statusOf, type DiffStatus } from "@/lib/diff";

/** Harita düğümüne taşınan veri (klasik ve yeni düğüm kartı aynı veriyi çizer). */
export type StudioNodeData = {
  snode: StructureNode;
  status: DiffStatus;
  isSelected: boolean;
  /** Kod ajanı şu an bu düğümü yazıyor (Faz 4). */
  coding: boolean;
  /** T-06: daha önce doğrulanmış ama testi şimdi kalıyor (görsel katman). */
  broken: boolean;
};
export type StudioFlowNode = Node<StudioNodeData, "studio">;

/** Kenar renkleri: klasik sabit renk, yeni tasarım CSS değişkeni verir. */
export interface FlowPalette {
  added: string;
  modified: string;
  removed: string;
  /** Değişmemiş hiyerarşi kenarı. */
  hierarchy: string;
  /** Değişmemiş ilişki kenarı. */
  relation: string;
}

export interface FlowLayoutInput {
  version: VersionDto;
  prevVersion: VersionDto | null;
  showRemoved: boolean;
  selectedNodeId: string | null;
  codingSet: Set<string>;
  brokenSet: Set<string>;
  nodeW: number;
  nodeH: number;
  palette: FlowPalette;
  /** Yerleşim yönü: klasik "TB" (yukarıdan aşağı); yeni tasarım "LR" (soldan sağa: kardeşler alt alta okunur). */
  rankdir?: "TB" | "LR";
  nodesep?: number;
  ranksep?: number;
  /** Kart boyutu sabitse düğüme width/height verilir: React Flow ölçüm beklemeden görünür kalır (seçim değişince titremez, odak kaybolmaz). */
  fixedSize?: boolean;
}

/** Düğüm ve kenar yerleşimi (dagre) + fark durumları. flow-map.tsx (klasik) ve yeni/map.tsx ortak kullanır. */
export function buildFlowLayout({ version, prevVersion, showRemoved, selectedNodeId, codingSet, brokenSet, nodeW, nodeH, palette, rankdir = "TB", nodesep = 48, ranksep = 76, fixedSize = false }: FlowLayoutInput) {
  const structure = version.structure;
  const diff = version.diff;
  const displayNodes: { snode: StructureNode; status: DiffStatus }[] = structure.nodes.map((n) => ({
    snode: n,
    status: statusOf(diff, "nodes", n.id),
  }));
  // Kaldırılan hayalet düğümler (önceki versiyondan), toggle ile gizlenebilir.
  if (showRemoved && prevVersion) {
    const currentIds = new Set(structure.nodes.map((n) => n.id));
    for (const n of prevVersion.structure.nodes) {
      if (!currentIds.has(n.id)) displayNodes.push({ snode: n, status: "removed" });
    }
  }

  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir, nodesep, ranksep, marginx: 24, marginy: 24 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const { snode } of displayNodes) g.setNode(snode.id, { width: nodeW, height: nodeH });

  const rfEdges: Edge[] = [];
  const displayIds = new Set(displayNodes.map((d) => d.snode.id));

  // Hiyerarşi kenarları (ebeveyn -> çocuk)
  for (const { snode, status } of displayNodes) {
    if (snode.parentId && displayIds.has(snode.parentId)) {
      g.setEdge(snode.parentId, snode.id);
      const color = status === "unchanged" ? palette.hierarchy : palette[status];
      rfEdges.push({
        id: `h-${snode.id}`,
        source: snode.parentId,
        target: snode.id,
        style: { stroke: color, strokeWidth: 1.6, strokeDasharray: status === "removed" ? "5 4" : undefined },
        type: "smoothstep",
      });
    }
  }
  // İlişki kenarları (structure.edges)
  for (const e of structure.edges) {
    if (!displayIds.has(e.source) || !displayIds.has(e.target)) continue;
    g.setEdge(e.source, e.target);
    const st = statusOf(diff, "edges", e.id);
    const impacted = diff.impactedConnections.includes(e.id);
    const color = st === "added" ? palette.added : st === "modified" ? palette.modified : impacted ? palette.modified : palette.relation;
    rfEdges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label || undefined,
      type: "smoothstep",
      animated: st === "added",
      style: { stroke: color, strokeWidth: 1.6, strokeDasharray: "6 4" },
    });
  }
  // Kaldırılan hayalet kenarlar
  if (showRemoved && prevVersion) {
    const currentEdgeIds = new Set(structure.edges.map((e) => e.id));
    for (const e of prevVersion.structure.edges) {
      if (currentEdgeIds.has(e.id)) continue;
      if (!displayIds.has(e.source) || !displayIds.has(e.target)) continue;
      g.setEdge(e.source, e.target);
      rfEdges.push({
        id: `ghost-${e.id}`,
        source: e.source,
        target: e.target,
        label: e.label || undefined,
        type: "smoothstep",
        style: { stroke: palette.removed, strokeWidth: 1.4, strokeDasharray: "4 4", opacity: 0.6 },
      });
    }
  }

  dagre.layout(g);
  const rfNodes: StudioFlowNode[] = displayNodes.map(({ snode, status }) => {
    const pos = g.node(snode.id);
    return {
      id: snode.id,
      type: "studio",
      position: { x: pos.x - nodeW / 2, y: pos.y - nodeH / 2 },
    ...(rankdir === "LR" ? { sourcePosition: Position.Right, targetPosition: Position.Left } : {}),
    ...(fixedSize ? { width: nodeW, height: nodeH } : {}),
      data: { snode, status, isSelected: snode.id === selectedNodeId, coding: codingSet.has(snode.id), broken: brokenSet.has(snode.id) },
    };
  });
  return { nodes: rfNodes, edges: rfEdges };
}
