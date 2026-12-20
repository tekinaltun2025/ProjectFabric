"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { Background, BackgroundVariant, Handle, Position, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Edge, type NodeProps, type ReactFlowInstance } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Boxes, CheckCircle2, Circle, Database, Loader, Maximize2, Monitor, Plug, Plus, Minus, Puzzle, Scale, ShieldCheck } from "lucide-react";
import clsx from "clsx";
import type { VersionDto } from "@/lib/dto";
import type { NodeType } from "@/lib/types";
import type { DiffStatus } from "@/lib/diff";
import { buildFlowLayout, type StudioFlowNode, type StudioNodeData } from "../flow-layout";
import { themeById } from "@/lib/themes";
import { useDesign } from "../design-provider";
import { Badge, IconButton, Spinner } from "./ui";
import { STATUS_TEXT, TYPE_LABEL } from "./format";

const TYPE_ICON: Record<NodeType, typeof Boxes> = { module: Boxes, feature: Puzzle, data_model: Database, integration: Plug, rule: Scale, screen: Monitor };
const STATUS_ICON = { planned: Circle, in_progress: Loader, done: CheckCircle2, verified: ShieldCheck } as const;

// Tasarım belgesi 6.4: kart 240 genişlik, en az 72 yükseklik. Yerleşim için sabit yükseklik kullanılır.
const NODE_W = 240;
const NODE_H = 112;

const DIFF_VAR: Record<Exclude<DiffStatus, "unchanged">, string> = { added: "var(--color-added)", modified: "var(--color-modified)", removed: "var(--color-removed)" };

function NodeCard({ data }: NodeProps) {
  const { snode, status, isSelected, coding, broken } = data as unknown as StudioNodeData;
  const Icon = TYPE_ICON[snode.type];
  const StatusIcon = STATUS_ICON[snode.status];
  const removed = status === "removed";
  const ring = status === "unchanged" ? undefined : DIFF_VAR[status];
  const statusLabel = removed ? "" : STATUS_TEXT[snode.status];
  const badgeText = coding ? "Yazılıyor" : broken && !removed ? "Bozuldu" : status === "added" ? "Yeni" : status === "modified" ? "Değişti" : status === "removed" ? "Silinecek" : "";
  const badge = !badgeText ? null : coding ? (
    <Badge tone="accent" icon={<Spinner className="h-3 w-3" />}>{badgeText}</Badge>
  ) : (
    <Badge tone={badgeText === "Yeni" ? "added" : badgeText === "Değişti" ? "modified" : "removed"}>{badgeText}</Badge>
  );
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={[snode.title, TYPE_LABEL[snode.type], statusLabel, badgeText].filter(Boolean).join(", ")}
      className={clsx("relative flex cursor-pointer flex-col overflow-hidden rounded-[14px] bg-panel py-2.5 pl-4 pr-3 text-fg", removed && "opacity-70")}
      style={{
        width: NODE_W,
        height: NODE_H,
        border: `${ring ? 2 : 1}px ${removed ? "dashed" : "solid"} ${ring ?? "var(--color-edge)"}`,
        boxShadow: isSelected ? "0 0 0 2px var(--color-accent)" : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} style={{ opacity: 0, width: 6, height: 6 }} />
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: `var(--type-${snode.type.replace("_", "-")})` }} />
      <div className="flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-muted">
        <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{TYPE_LABEL[snode.type]}</span>
        <span className="ml-auto shrink-0">{badge}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-[15px] font-semibold leading-5">{snode.title}</p>
      <div className="mt-auto flex items-center justify-end gap-1 text-[13px] font-medium leading-[18px] text-muted">
        {!removed && (
          <>
            <StatusIcon aria-hidden className="h-3.5 w-3.5" />
            {statusLabel}
          </>
        )}
      </div>
      <Handle type="source" position={Position.Right} style={{ opacity: 0, width: 6, height: 6 }} />
    </div>
  );
}

const nodeTypes = { studio: NodeCard };
const PALETTE = { added: DIFF_VAR.added, modified: DIFF_VAR.modified, removed: DIFF_VAR.removed, hierarchy: "var(--color-edge-strong)", relation: "var(--color-edge-strong)" };

interface Props {
  version: VersionDto;
  prevVersion: VersionDto | null;
  selectedNodeId: string | null;
  codingIds: string[];
  brokenIds: string[];
  /** Taslak gösteriliyorsa: başlangıç görünümü değişen düğümlere odaklanır. */
  focusChanged?: boolean;
  /** Haritanın altında fikir kutusu gibi yüzen şeylerin kapladığı yükseklik (px): sığdırma bu payı düşer, son düğümler kutunun üstünde kalır. */
  bottomReserve?: number;
  onSelectNode: (id: string) => void;
}

/** Yeni tasarımın haritası: yerleşim mantığı klasikle ortak (flow-layout.ts), kart yeniden çizilmiş. Gösterge ve mini harita yok; sağ altta üç küçük gezinme düğmesi var (yakınlaştır, uzaklaştır, tümünü göster). */
export default function PlanMap(p: Props) {
  return (
    <ReactFlowProvider>
      <PlanMapInner {...p} />
    </ReactFlowProvider>
  );
}

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function PlanMapInner(p: Props) {
  const rf = useReactFlow<StudioFlowNode, Edge>();
  const reserve = p.bottomReserve ?? 0;
  const reserveRef = useRef(reserve);
  reserveRef.current = reserve;
  const { theme } = useDesign();
  const codingSet = useMemo(() => new Set(p.codingIds), [p.codingIds]);
  const brokenSet = useMemo(() => new Set(p.brokenIds), [p.brokenIds]);
  const layout = useMemo(
    () => buildFlowLayout({ version: p.version, prevVersion: p.prevVersion, showRemoved: true, selectedNodeId: p.selectedNodeId, codingSet, brokenSet, nodeW: NODE_W, nodeH: NODE_H, palette: PALETTE, rankdir: "LR", nodesep: 20, ranksep: 72, fixedSize: true }),
    [p.version, p.prevVersion, p.selectedNodeId, codingSet, brokenSet]
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<StudioFlowNode>(layout.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(layout.edges);
  useEffect(() => {
    setNodes(layout.nodes);
    setEdges(layout.edges);
  }, [layout, setNodes, setEdges]);

  // Haritanın sınırları (düğüm kutularının kapsadığı alan).
  const bounds = useMemo(() => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of layout.nodes) {
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + NODE_W);
      maxY = Math.max(maxY, n.position.y + NODE_H);
    }
    return { minX, minY, w: maxX - minX, h: maxY - minY };
  }, [layout.nodes]);

  const wrap = useRef<HTMLDivElement>(null);
  const PAD = 32;
  /** Tümünü göster: bütün düğümler görünür kutuya (alttaki yüzen payı düşülmüş) sığar; en çok %100, en az harita sınırı. */
  const fitAll = useCallback(
    (animate: boolean) => {
      const box = wrap.current?.getBoundingClientRect();
      if (!box || layout.nodes.length === 0) return;
      const h0 = Math.max(160, box.height - reserveRef.current);
      const zoom = Math.min(1, Math.max(0.15, Math.min((box.width - 2 * PAD) / bounds.w, (h0 - 2 * PAD) / bounds.h)));
      void rf.setViewport(
        { zoom, x: (box.width - bounds.w * zoom) / 2 - bounds.minX * zoom, y: (h0 - bounds.h * zoom) / 2 - bounds.minY * zoom },
        animate && !reduceMotion() ? { duration: 200 } : undefined
      );
    },
    [rf, layout.nodes.length, bounds]
  );

  // Başlangıç görünümü: harita ekrana okunur boyda (en az %60) sığıyorsa ortalanır; sığmıyorsa %80 yakınlıkta sol üstten başlar.
  const initView = useCallback(
    (inst: ReactFlowInstance<StudioFlowNode, Edge>) => {
      const box = wrap.current?.getBoundingClientRect();
      if (!box || layout.nodes.length === 0) return;
      const h0 = Math.max(160, box.height - reserveRef.current);
      const changed = p.focusChanged ? layout.nodes.filter((n) => n.data.status === "added" || n.data.status === "modified") : [];
      if (changed.length > 0) {
        // Taslakta eklenen ya da değişen ilk düğümü görünür alanın ortasına getir (harita büyükse görünmeyebilir).
        const first = changed.reduce((a, b) => (b.position.y < a.position.y ? b : a));
        const zoom = 0.8;
        inst.setViewport({ zoom, x: box.width / 2 - (first.position.x + NODE_W / 2) * zoom, y: h0 / 2 - (first.position.y + NODE_H / 2) * zoom });
        return;
      }
      const fit = Math.min((box.width - 2 * PAD) / bounds.w, (h0 - 2 * PAD) / bounds.h);
      if (fit >= 0.6) {
        const zoom = Math.min(fit, 1);
        inst.setViewport({ zoom, x: (box.width - bounds.w * zoom) / 2 - bounds.minX * zoom, y: (h0 - bounds.h * zoom) / 2 - bounds.minY * zoom });
      } else {
        // Sığmıyor: en az iki sütun (kök + çocukları) görünsün; geniş ekranda %80, telefonda ~%60.
        // Kök kartı sütunun ortasında kalıyor ve ilk bakışta boş görünüyor; bu yüzden kökün çocuklarının sütunu sol üste hizalanır.
        const zoom = Math.min(0.8, Math.max(0.4, (box.width - 2 * PAD) / (2 * NODE_W + 72)));
        const rest = layout.nodes.filter((n) => n.data.snode.parentId);
        const ax = rest.length > 0 ? Math.min(...rest.map((n) => n.position.x)) : bounds.minX;
        const ay = rest.length > 0 ? Math.min(...rest.map((n) => n.position.y)) : bounds.minY;
        inst.setViewport({ zoom, x: PAD - ax * zoom, y: PAD - ay * zoom });
      }
    },
    [layout, bounds, p.focusChanged]
  );

  const onSelect = p.onSelectNode;
  return (
    <div ref={wrap} className="relative h-full w-full" data-testid="plan-map">
      <ReactFlow
        key={p.version.id}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        onInit={initView}
        panOnScroll
        zoomOnDoubleClick={false}
        minZoom={0.15}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        nodesFocusable={false}
        edgesFocusable={false}
        onNodeClick={(_, node) => onSelect(node.id)}
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        onKeyDownCapture={(e) => {
          // Klavye: odaktaki kartta Enter / Boşluk düğmeyi seçer (kart role="button").
          const el = (e.target as HTMLElement).closest(".react-flow__node");
          if (el && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onSelect(el.getAttribute("data-id") ?? "");
          }
        }}
      >
        {theme === "pafta-pro" ? (
          <Background variant={BackgroundVariant.Lines} gap={22} lineWidth={1} color={themeById(theme).tokens.edge} />
        ) : (
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color={themeById(theme).tokens.edge} />
        )}
      </ReactFlow>
      {/* Gezinme düğmeleri: sağ altta, fikir kutusunun üstünde (kutunun yüksekliği --dock-h, çekmece açıkken sağ kenar --map-right ile kayar). Telefonda yalnız "Tümünü göster". */}
      <div
        className="absolute z-10 flex flex-col gap-2"
        style={{ bottom: "calc(var(--dock-h, 0px) + 16px)", right: "var(--map-right, 16px)" }}
      >
        <IconButton aria-label="Yakınlaştır" title="Yakınlaştır" onClick={() => void rf.zoomIn(reduceMotion() ? undefined : { duration: 150 })} className="border border-edge-strong bg-panel text-fg max-[899px]:hidden">
          <Plus aria-hidden className="h-5 w-5" />
        </IconButton>
        <IconButton aria-label="Uzaklaştır" title="Uzaklaştır" onClick={() => void rf.zoomOut(reduceMotion() ? undefined : { duration: 150 })} className="border border-edge-strong bg-panel text-fg max-[899px]:hidden">
          <Minus aria-hidden className="h-5 w-5" />
        </IconButton>
        <IconButton aria-label="Tümünü göster" title="Tümünü göster" onClick={() => fitAll(true)} className="border border-edge-strong bg-panel text-fg">
          <Maximize2 aria-hidden className="h-5 w-5" />
        </IconButton>
      </div>
    </div>
  );
}
