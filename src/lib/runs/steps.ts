import { buildDeltaInput } from "../delta";
import { emptyStructure, type Structure, type StructureNode } from "../types";

/**
 * Adım adım kodlama: iki sürüm arasındaki işi küçük adımlara böler. LLM'siz, saf, deterministik.
 * Gruplama: düğümün kök altındaki en üst atası (modül). Büyük gruplar dengeli bölünür, küçükler birleşir.
 */

export interface Step {
  title: string;
  nodeIds: string[];
  removedIds: string[];
}

/** Bir adımdaki en çok düğüm. */
export const MAX_STEP_NODES = 5;

const ROOT_KEY = "__root";
const TYPE_ORDER: Record<string, number> = { module: 0, data_model: 1, integration: 2, rule: 3, feature: 4, screen: 5 };

/** Kök altındaki en üst ata (kökün kendisi için ROOT_KEY). Döngü ya da kopuk zincirde düğümün kendi kimliği. */
function groupKey(n: StructureNode, byId: Map<string, StructureNode>): string {
  let cur = n;
  let below: StructureNode | null = null;
  for (let i = 0; i <= byId.size; i++) {
    const parent = cur.parentId ? byId.get(cur.parentId) : undefined;
    if (!parent) return below ? below.id : ROOT_KEY; // cur kök
    below = cur;
    cur = parent;
  }
  return n.id; // döngü
}

export function buildStepPlan(prev: Structure | null, next: Structure, projectTitle: string): { steps: Step[]; skippedDone: number } {
  const d = buildDeltaInput(prev ?? emptyStructure(projectTitle), next);
  const isDone = (n: StructureNode) => n.status === "done" || n.status === "verified";
  const addedTodo = d.added.nodes.filter((n) => !isDone(n));
  const skippedDone = d.added.nodes.length - addedTodo.length;
  const workIds = new Set([...addedTodo.map((n) => n.id), ...d.modified.nodes.map((c) => c.after.id)]);

  const order = new Map(next.nodes.map((n, i) => [n.id, i]));
  const byId = new Map(next.nodes.map((n) => [n.id, n]));
  const work = next.nodes.filter((n) => workIds.has(n.id));

  const groups = new Map<string, StructureNode[]>();
  for (const n of work) {
    const k = groupKey(n, byId);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(n);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    if (a === ROOT_KEY || b === ROOT_KEY) return a === ROOT_KEY ? (b === ROOT_KEY ? 0 : -1) : 1;
    return (order.get(a) ?? 0) - (order.get(b) ?? 0);
  });

  type Piece = { title: string; ids: string[]; split: boolean };
  const pieces: Piece[] = [];
  for (const k of keys) {
    const title = k === ROOT_KEY ? "Proje temeli" : byId.get(k)!.title;
    const ids = groups
      .get(k)!
      .slice()
      .sort((a, b) => (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) || order.get(a.id)! - order.get(b.id)!)
      .map((n) => n.id);
    if (ids.length <= MAX_STEP_NODES) {
      pieces.push({ title, ids, split: false });
      continue;
    }
    const parts = Math.ceil(ids.length / MAX_STEP_NODES);
    const size = Math.ceil(ids.length / parts);
    for (let p = 0; p < parts; p++) pieces.push({ title: `${title} (${p + 1}/${parts})`, ids: ids.slice(p * size, (p + 1) * size), split: true });
  }

  // Art arda gelen küçük gruplar toplamı MAX_STEP_NODES'u aşmadıkça tek adımda birleşir (sıra bozulmaz).
  const steps: Step[] = [];
  let bundle: Piece[] = [];
  const flush = () => {
    if (bundle.length === 0) return;
    const title = bundle.length === 1 ? bundle[0].title : bundle.length === 2 ? `${bundle[0].title} + ${bundle[1].title}` : `${bundle[0].title} ve ${bundle.length - 1} bölüm daha`;
    steps.push({ title, nodeIds: bundle.flatMap((b) => b.ids), removedIds: [] });
    bundle = [];
  };
  for (const p of pieces) {
    const total = bundle.reduce((s, b) => s + b.ids.length, 0);
    if (p.split || total + p.ids.length > MAX_STEP_NODES) flush();
    bundle.push(p);
    if (p.split) flush();
  }
  flush();

  if (d.removed.nodes.length) steps.push({ title: "Kaldırılanlar", nodeIds: [], removedIds: d.removed.nodes.map((n) => n.id) });
  return { steps, skippedDone };
}
