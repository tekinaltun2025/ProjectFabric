import { z } from "zod";
import {
  normalizeStructure,
  nodeTypeSchema,
  prioritySchema,
  nodeStatusSchema,
  structureNodeSchema,
  structureEdgeSchema,
  techDecisionSchema,
  overviewPatchSchema,
  ROOT_ID,
  type Structure,
  type StructureNode,
  type StructureEdge,
  type TechDecision,
  type OverviewPatch,
} from "./types";

/**
 * Yama (ops) modeli: model yapının tamamını değil yalnız değişiklikleri döndürür.
 * `applyOps` saf bir işlevdir (girdiyi değiştirmez); sunucu, istemci ve elle düzenleme (U-01) aynı işlevi kullanır.
 * Sonuç her zaman normalizeStructure -> computeProjectDiff hattından geçirilmelidir.
 */

export type OpKind = "node" | "edge" | "techDecision";

export type Op =
  | { op: "add"; kind: "node"; item: StructureNode }
  | { op: "add"; kind: "edge"; item: StructureEdge }
  | { op: "add"; kind: "techDecision"; item: TechDecision }
  | { op: "update"; kind: "node"; id: string; changes: Partial<Omit<StructureNode, "id">> }
  | { op: "update"; kind: "edge"; id: string; changes: Partial<Omit<StructureEdge, "id">> }
  | { op: "update"; kind: "techDecision"; id: string; changes: Partial<Omit<TechDecision, "id">> }
  | { op: "remove"; kind: OpKind; id: string };

export type RemoveOp = Extract<Op, { op: "remove" }>;

const KIND_LABEL: Record<OpKind, string> = { node: "düğüm", edge: "kenar", techDecision: "teknik karar" };

const ITEM_SCHEMA: Record<OpKind, z.ZodTypeAny> = {
  node: structureNodeSchema,
  edge: structureEdgeSchema,
  techDecision: techDecisionSchema,
};

// `update` yalnız değişen alanları taşır: tümü isteğe bağlı, varsayılan değer yok.
const CHANGES_SCHEMA: Record<OpKind, z.ZodTypeAny> = {
  node: z.object({
    parentId: z.string().nullable().optional(),
    type: nodeTypeSchema.optional(),
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    priority: prioritySchema.optional(),
    status: nodeStatusSchema.optional(),
    /** Tam liste olarak değişir (kısmi ekleme/çıkarma yok). */
    acceptance: z.array(z.string()).optional(),
  }),
  edge: z.object({
    source: z.string().min(1).optional(),
    target: z.string().min(1).optional(),
    label: z.string().optional(),
  }),
  techDecision: z.object({
    title: z.string().min(1).optional(),
    rationale: z.string().optional(),
  }),
};

const isKind = (v: unknown): v is OpKind => v === "node" || v === "edge" || v === "techDecision";

/**
 * Ham diziyi Op[]'e çevirir; hata iletileri modelin onarım turunda işine yarayacak kadar açık
 * ("ops.3.item.title: ..." gibi yol + ileti).
 */
export const opsSchema = z.array(z.unknown()).transform((arr, ctx): Op[] => {
  const out: Op[] = [];
  const bad = (i: number, message: string, rest: (string | number)[] = []) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, ...rest], message });
  arr.forEach((raw, i) => {
    if (typeof raw !== "object" || raw === null) return bad(i, "işlem bir nesne olmalı");
    const o = raw as Record<string, unknown>;
    if (o.op !== "add" && o.op !== "update" && o.op !== "remove") return bad(i, 'op "add" | "update" | "remove" olmalı');
    if (!isKind(o.kind)) return bad(i, 'kind "node" | "edge" | "techDecision" olmalı');
    const kind = o.kind;
    if (o.op === "add") {
      const r = ITEM_SCHEMA[kind].safeParse(o.item);
      if (!r.success) return r.error.issues.forEach((is) => bad(i, is.message, ["item", ...is.path]));
      out.push({ op: "add", kind, item: r.data } as Op);
      return;
    }
    if (typeof o.id !== "string" || o.id === "") return bad(i, "id zorunlu (string)", ["id"]);
    if (o.op === "remove") {
      out.push({ op: "remove", kind, id: o.id });
      return;
    }
    const r = CHANGES_SCHEMA[kind].safeParse(o.changes);
    if (!r.success) return r.error.issues.forEach((is) => bad(i, is.message, ["changes", ...is.path]));
    if (Object.keys(r.data as object).length === 0) return bad(i, "update en az bir değişen alan taşımalı", ["changes"]);
    out.push({ op: "update", kind, id: o.id, changes: r.data } as Op);
  });
  return out;
});

/** Modelin iterasyon çıktısı. */
export const patchResultSchema = z.object({
  changeSummary: z.string().min(1),
  overview: overviewPatchSchema.optional(),
  ops: opsSchema,
});
export type PatchResult = z.infer<typeof patchResultSchema>;

/** Taslakta saklanan yama (changeSummary ayrı sütunda). */
export interface StoredPatch {
  overview?: OverviewPatch;
  ops: Op[];
}

/** Anlamsal doğrulama hatası: Zod'dan geçse bile geçersiz olan işlemler. */
export class OpsError extends Error {
  constructor(public problems: string[]) {
    super(`Geçersiz işlemler: ${problems.slice(0, 8).join("; ")}${problems.length > 8 ? ` (+${problems.length - 8} hata daha)` : ""}`);
    this.name = "OpsError";
  }
}

export const opId = (o: Op): string => (o.op === "add" ? o.item.id : o.id);
export const removalKey = (kind: OpKind, id: string) => `${kind}:${id}`;

/**
 * `prev` yapısına işlemleri uygular ve yeni yapıyı döndürür; `prev` değişmez.
 * Hatalar (bilinmeyen ID'ye update/remove, var olan ID'ye add, aynı öğeye çakışan işlemler, kök silme,
 * var olmayan düğüme bağlanan kenar/ebeveyn) toplanıp tek OpsError olarak fırlatılır.
 * Sonuç henüz normalize edilmemiştir.
 */
export function applyOps(prev: Structure, ops: Op[], overview?: OverviewPatch): Structure {
  const problems: string[] = [];
  const nodes = new Map(prev.nodes.map((n) => [n.id, { ...n }]));
  const edges = new Map(prev.edges.map((e) => [e.id, { ...e }]));
  const decisions = new Map(prev.techDecisions.map((t) => [t.id, { ...t }]));
  const store = { node: nodes, edge: edges, techDecision: decisions } as Record<OpKind, Map<string, any>>;

  const touched = new Set<string>();
  ops.forEach((o, i) => {
    const id = opId(o);
    const label = `ops[${i}] ${KIND_LABEL[o.kind]} "${id}"`;
    const key = removalKey(o.kind, id);
    if (touched.has(key)) problems.push(`${label}: aynı öğeye birden fazla işlem var (çakışma)`);
    touched.add(key);
    const exists = store[o.kind].has(id);
    if (o.op === "add" && exists) problems.push(`${label}: bu ID zaten var; add yerine update kullan`);
    if (o.op !== "add" && !exists) problems.push(`${label}: bilinmeyen ID (${o.op})`);
    if (o.op === "remove" && o.kind === "node" && id === ROOT_ID) problems.push(`${label}: kök düğüm silinemez`);
  });
  if (problems.length) throw new OpsError(problems);

  for (const o of ops) {
    if (o.op === "update") Object.assign(store[o.kind].get(o.id), o.changes);
  }
  for (const o of ops) {
    if (o.op === "remove") store[o.kind].delete(o.id);
  }
  for (const o of ops) {
    if (o.op === "add") store[o.kind].set(o.item.id, { ...o.item });
  }

  // Dokunulan alanların referansları son yapıda geçerli olmalı (var olan verinin kusurları bu denetime girmez).
  ops.forEach((o, i) => {
    if (o.op === "remove") return;
    const id = opId(o);
    const label = `ops[${i}] ${KIND_LABEL[o.kind]} "${id}"`;
    const item = store[o.kind].get(id);
    const fields = o.op === "add" ? item : o.changes; // add: tüm alanlar, update: yalnız değişenler
    if (o.kind === "node") {
      if ("parentId" in fields && item.parentId) {
        if (!nodes.has(item.parentId)) problems.push(`${label}: parentId "${item.parentId}" yapıda yok`);
        if (item.parentId === id) problems.push(`${label}: parentId kendisi olamaz`);
      }
    } else if (o.kind === "edge") {
      for (const end of ["source", "target"] as const) {
        if (end in fields && !nodes.has(item[end])) problems.push(`${label}: ${end} "${item[end]}" yapıda yok`);
      }
      if (("source" in fields || "target" in fields) && item.source === item.target) problems.push(`${label}: kenar kendine dönemez`);
    }
  });
  if (problems.length) throw new OpsError(problems);

  return {
    overview: overview ? { ...prev.overview, ...stripUndefined(overview) } : { ...prev.overview },
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    techDecisions: [...decisions.values()],
  };
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** T-01: bu türlerde yeni eklenen düğümler 2-4 somut kabul ölçütüyle gelmelidir. */
export const ACCEPTANCE_REQUIRED_TYPES = ["feature", "rule", "screen"] as const;
export const MIN_CRITERIA = 2;
const MIN_CRITERION_LEN = 8;

/** Yeni eklenen feature/rule/screen düğümlerinden ölçütü eksik olanların hata iletileri (boş: eksik yok). */
export function missingCriteriaProblems(ops: Op[]): string[] {
  const problems: string[] = [];
  ops.forEach((o, i) => {
    if (o.kind !== "node" || o.op !== "add" || !(ACCEPTANCE_REQUIRED_TYPES as readonly string[]).includes(o.item.type)) return;
    const good = (o.item.acceptance ?? []).filter((c) => c.trim().length >= MIN_CRITERION_LEN);
    if (good.length < MIN_CRITERIA) problems.push(`ops[${i}] düğüm "${opId(o)}": ${o.item.type} düğümü en az ${MIN_CRITERIA} somut kabul ölçütüyle (acceptance dizisi; girdi/koşul ve beklenen sonuç) eklenmeli`);
  });
  return problems;
}

/**
 * Modelin işlemlerini `base` üzerinde dener; geçersizse hata fırlatır (chatJson onarım turuna döner).
 * Ek kurallar (yalnız modele uygulanır, elle düzenlemeye değil): model `verified` durumunu atayamaz (yalnız test geçince
 * uygulama atar); feature/rule/screen eklerken en az 2 ölçüt (boş ya da çok kısa madde sayılmaz) istenir.
 * `requireCriteria: false` ise ölçüt eksikliği hata sayılmaz (çekirdek döngü ölçüt yüzünden kırılmasın diye
 * çağıran, ölçüt için tek onarım turundan sonra bunu kapatır).
 */
export function validatePatch(base: Structure, patch: Pick<PatchResult, "ops" | "overview">, opts: { requireCriteria?: boolean } = {}): void {
  const hasOverview = !!patch.overview && Object.values(patch.overview).some((v) => v !== undefined);
  if (patch.ops.length === 0 && !hasOverview) throw new Error("ops boş ve overview yok: hiçbir değişiklik üretilmedi");
  const problems: string[] = [];
  patch.ops.forEach((o, i) => {
    if (o.kind !== "node" || o.op === "remove") return;
    const label = `ops[${i}] düğüm "${opId(o)}"`;
    const status = o.op === "add" ? o.item.status : o.changes.status;
    if (status === "verified") problems.push(`${label}: "verified" durumunu sen atayamazsın (yalnız testler geçince uygulama atar)`);
  });
  if (opts.requireCriteria !== false) problems.push(...missingCriteriaProblems(patch.ops));
  if (problems.length) throw new OpsError(problems);
  applyOps(base, patch.ops, patch.overview);
}

/** Yamadaki silme işlemleri (varsayılan olarak uygulanmaz). */
export const removalsOf = (ops: Op[]): RemoveOp[] => ops.filter((o): o is RemoveOp => o.op === "remove");

/**
 * Taslağın nihai yapısı: silmeler hariç tüm işlemler + yalnız onaylanan silmeler (anahtar: "node:id").
 * Sunucu (kabul) ve istemci (önizleme) aynı işlevi kullanır.
 */
export function resolveStructure(base: Structure, patch: StoredPatch, approved: ReadonlySet<string>, projectTitle: string): Structure {
  const ops = patch.ops.filter((o) => o.op !== "remove" || approved.has(removalKey(o.kind, o.id)));
  return normalizeStructure(applyOps(base, ops, patch.overview), projectTitle);
}
