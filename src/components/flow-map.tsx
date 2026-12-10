"use client";

import { useEffect, useMemo } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import { Boxes, Puzzle, Database, Plug, Scale, Monitor } from "lucide-react";
import { Spinner } from "./ui";
import type { VersionDto } from "@/lib/dto";
import type { StructureNode, NodeType } from "@/lib/types";
import { statusOf, type DiffStatus } from "@/lib/diff";
import { NODE_TYPE_META } from "@/lib/node-meta";
import { Badge } from "./ui";

const TYPE_ICON: Record<NodeType, typeof Boxes> = {
  module: Boxes,
  feature: Puzzle,
  data_model: Database,
  integration: Plug,
  rule: Scale,
  screen: Monitor,
};

const NODE_W = 232;
const NODE_H = 88;

type StudioNodeData = {
  snode: StructureNode;
  status: DiffStatus;
  isSelected: boolean;
  /** Kod ajanı şu an bu düğümü yazıyor (Faz 4). */
  coding: boolean;
  /** T-06: daha önce doğrulanmış ama testi şimdi kalıyor (görsel katman). */
  broken: boolean;
};
type StudioFlowNode = Node<StudioNodeData, "studio">;

const DIFF_BORDER: Record<DiffStatus, string> = {
  added: "#22c55e",
  modified: "#f59e0b",
  removed: "#ef4444",
  unchanged: "#2b3348",
};

function StudioNode({ data }: NodeProps) {
  const { snode, status, isSelected, coding, broken } = data as unknown as StudioNodeData;
  const meta = NODE_TYPE_META[snode.type];
  const Icon = TYPE_ICON[snode.type];
  const border = status === "unchanged" ? (isSelected ? "#818cf8" : "#2b3348") : DIFF_BORDER[status];
  return (
    <div
      className="rounded-lg bg-panel2 px-3 py-2 shadow-lg"
      style={{
        width: NODE_W,
        minHeight: NODE_H,
        border: `2px ${status === "removed" ? "dashed" : "solid"} ${border}`,
        opacity: status === "removed" ? 0.65 : 1,
        boxShadow: isSelected ? "0 0 0 3px rgba(129,140,248,0.35)" : undefined,
      }}
    >
      <Handle type="target" position={Position.Top} style={{ background: "#4b5265", width: 6, height: 6 }} />
      <div className="flex items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: meta.color }} />
        <span className="text-[9px] font-semibold uppercase tracking-wide" style={{ color: meta.color }}>
          {meta.label}
        </span>
        <span className="ml-auto flex gap-1">
          {status === "added" && <Badge tone="added">+ Yeni</Badge>}
          {status === "modified" && <Badge tone="modified">~ Güncellendi</Badge>}
          {status === "removed" && <Badge tone="removed">- Kaldırıldı</Badge>}
          {coding && <Badge tone="accent" className="animate-pulse"><Spinner className="h-2.5 w-2.5" /> Yazılıyor</Badge>}
          {!coding && snode.status === "done" && status !== "removed" && <Badge tone="added">✓ Yapıldı</Badge>}
          {!coding && snode.status === "verified" && status !== "removed" && !broken && <Badge tone="verified">✓✓ Doğrulandı</Badge>}
          {!coding && broken && status !== "removed" && <Badge tone="removed" className="animate-pulse">⚠ Bozuldu</Badge>}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug text-fg">{snode.title}</p>
      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted">{snode.description}</p>
      <Handle type="source" position={Position.Bottom} style={{ background: "#4b5265", width: 6, height: 6 }} />
    </div>
  );
}

const nodeTypes = { studio: StudioNode };

interface Props {
  version: VersionDto;
  prevVersion: VersionDto | null;
  /** Kabul bekleyen taslak mı gösteriliyor (başlık metni değişir). */
  isDraft?: boolean;
  showRemoved: boolean;
  onToggleRemoved: () => void;
  selectedNodeId: string | null;
  /** Faz 4: kod ajanının o an yazdığı düğüm kimlikleri. */
  codingIds?: string[];
  /** T-06: "bozuldu" gösterilecek düğümler. */
  brokenIds?: string[];
  onSelectNode: (id: string) => void;
}

export default function FlowMap(p: Props) {
  const codingSet = useMemo(() => new Set(p.codingIds ?? []), [p.codingIds]);
  const brokenSet = useMemo(() => new Set(p.brokenIds ?? []), [p.brokenIds]);
  const layout = useMemo(() => {
    const structure = p.version.structure;
    const diff = p.version.diff;
    const displayNodes: { snode: StructureNode; status: DiffStatus }[] = structure.nodes.map((n) => ({
      snode: n,
      status: statusOf(diff, "nodes", n.id),
    }));
    // Kaldırılan hayalet düğümler (önceki versiyondan), toggle ile gizlenebilir.
    if (p.showRemoved && p.prevVersion) {
      const currentIds = new Set(structure.nodes.map((n) => n.id));
      for (const n of p.prevVersion.structure.nodes) {
        if (!currentIds.has(n.id)) displayNodes.push({ snode: n, status: "removed" });
      }
    }

    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: "TB", nodesep: 48, ranksep: 76, marginx: 24, marginy: 24 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const { snode } of displayNodes) g.setNode(snode.id, { width: NODE_W, height: NODE_H });

    const rfEdges: Edge[] = [];
    const displayIds = new Set(displayNodes.map((d) => d.snode.id));

    // Hiyerarşi kenarları (ebeveyn -> çocuk)
    for (const { snode, status } of displayNodes) {
      if (snode.parentId && displayIds.has(snode.parentId)) {
        g.setEdge(snode.parentId, snode.id);
        const color = status === "unchanged" ? "#3a4258" : DIFF_BORDER[status];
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
      const color = st === "added" ? "#22c55e" : st === "modified" ? "#f59e0b" : impacted ? "#f59e0b" : "#6366f1";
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
    if (p.showRemoved && p.prevVersion) {
      const currentEdgeIds = new Set(structure.edges.map((e) => e.id));
      for (const e of p.prevVersion.structure.edges) {
        if (currentEdgeIds.has(e.id)) continue;
        if (!displayIds.has(e.source) || !displayIds.has(e.target)) continue;
        g.setEdge(e.source, e.target);
        rfEdges.push({
          id: `ghost-${e.id}`,
          source: e.source,
          target: e.target,
          label: e.label || undefined,
          type: "smoothstep",
          style: { stroke: "#ef4444", strokeWidth: 1.4, strokeDasharray: "4 4", opacity: 0.6 },
        });
      }
    }

    dagre.layout(g);
    const rfNodes: StudioFlowNode[] = displayNodes.map(({ snode, status }) => {
      const pos = g.node(snode.id);
      return {
        id: snode.id,
        type: "studio",
        position: { x: pos.x - NODE_W / 2, y: pos.y - NODE_H / 2 },
        data: { snode, status, isSelected: snode.id === p.selectedNodeId, coding: codingSet.has(snode.id), broken: brokenSet.has(snode.id) },
      };
    });
    return { nodes: rfNodes, edges: rfEdges };
  }, [p.version, p.prevVersion, p.showRemoved, p.selectedNodeId, codingSet, brokenSet]);

  // Kontrollü akış: onNodesChange/onEdgesChange olmadan React Flow düğümleri
  // ölçemez (visibility:hidden kalır, kenarlar çizilmez) — xyflow#4598.
  const [nodes, setNodes, onNodesChange] = useNodesState<StudioFlowNode>(layout.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(layout.edges);
  useEffect(() => {
    setNodes(layout.nodes);
    setEdges(layout.edges);
  }, [layout, setNodes, setEdges]);

  return (
    <div className="h-full w-full">
      <ReactFlow
        key={`${p.version.id}-${p.showRemoved}`}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.15}
        maxZoom={1.75}
        proOptions={{ hideAttribution: false }}
        onNodeClick={(_, node) => p.onSelectNode(node.id)}
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#232a3b" />
        <Controls position="bottom-right" />
        <MiniMap
          position="top-right"
          pannable
          zoomable
          nodeColor={(n) => DIFF_BORDER[(n.data as StudioNodeData)?.status ?? "unchanged"]}
          maskColor="rgba(11,14,20,0.7)"
        />
      </ReactFlow>

      <div className="pointer-events-none absolute left-3 top-3 z-10 space-y-2">
        <div className="pointer-events-auto rounded-lg border border-edge bg-panel/95 px-3 py-2 text-[11px] shadow-lg">
          <p className="mb-1.5 font-semibold text-fg">
            {p.isDraft ? `Taslak (v${p.version.versionNumber} olacak)` : `v${p.version.versionNumber}`} — önceki versiyona göre fark
          </p>
          <div className="space-y-1 text-muted">
            <p><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-added" />Yeşil: yeni eklendi</p>
            <p><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-modified" />Amber: güncellendi / etkilendi</p>
            <p><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-removed" />Kırmızı kesikli: kaldırıldı</p>
          </div>
          <label className="mt-2 flex cursor-pointer items-center gap-1.5 border-t border-edge pt-1.5 text-muted">
            <input type="checkbox" checked={p.showRemoved} onChange={p.onToggleRemoved} className="accent-indigo-500" />
            Kaldırılanları göster
          </label>
        </div>
      </div>
    </div>
  );
}
