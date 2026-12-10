import { z } from "zod";

/** Yapısal şema (structureJson) — LLM çıktıları her zaman bununla doğrulanır. */

export const NODE_TYPES = [
  "module",
  "feature",
  "data_model",
  "integration",
  "rule",
  "screen",
] as const;

export const nodeTypeSchema = z.enum(NODE_TYPES);
export type NodeType = z.infer<typeof nodeTypeSchema>;

export const prioritySchema = z.enum(["low", "medium", "high"]);
export type Priority = z.infer<typeof prioritySchema>;

export const nodeStatusSchema = z.enum(["planned", "in_progress", "done", "verified"]);
export type NodeStatus = z.infer<typeof nodeStatusSchema>;

export const structureNodeSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable(),
  type: nodeTypeSchema,
  title: z.string().min(1),
  description: z.string().default(""),
  priority: prioritySchema.default("medium"),
  status: nodeStatusSchema.default("planned"),
  /** T-01: kabul ölçütleri (sınanabilir maddeler). Eski sürümlerde alan yoktur; okurken `acceptanceOf` kullanın. */
  acceptance: z.array(z.string()).default([]),
});
/**
 * `acceptance` bilerek isteğe bağlı: eski sürümlerin kayıtlı JSON'unda alan yoktur (kayıtlar yeniden yazılmaz).
 * Zod ile ayrıştırılan veride her zaman vardır (varsayılan []); okurken `acceptanceOf` kullanın.
 */
export type StructureNode = Omit<z.infer<typeof structureNodeSchema>, "acceptance"> & { acceptance?: string[] };

export const structureEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  label: z.string().default(""),
});
export type StructureEdge = z.infer<typeof structureEdgeSchema>;

export const techDecisionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  rationale: z.string().default(""),
});
export type TechDecision = z.infer<typeof techDecisionSchema>;

export const overviewSchema = z.object({
  summary: z.string().default(""),
  problem: z.string().default(""),
  targetAudience: z.string().default(""),
});
export type Overview = z.infer<typeof overviewSchema>;

export const structureSchema = z.object({
  overview: overviewSchema,
  nodes: z.array(structureNodeSchema),
  edges: z.array(structureEdgeSchema).default([]),
  techDecisions: z.array(techDecisionSchema).default([]),
});
export type Structure = Omit<z.infer<typeof structureSchema>, "nodes"> & { nodes: StructureNode[] };

export const ROOT_ID = "root";

/** Düğümün kabul ölçütleri; eski sürümlerde alan yoksa boş dizi (JSON.parse ile okunan ham veri güvenli). */
export const acceptanceOf = (n: { acceptance?: string[] }): string[] => n.acceptance ?? [];

/** İlk versiyon öncesi boş yapı: yalnızca kök proje düğümü. */
export function emptyStructure(projectTitle: string): Structure {
  return {
    overview: { summary: "", problem: "", targetAudience: "" },
    nodes: [
      {
        id: ROOT_ID,
        parentId: null,
        type: "module",
        title: projectTitle,
        description: "Proje kökü",
        priority: "high",
        status: "planned",
        acceptance: [],
      },
    ],
    edges: [],
    techDecisions: [],
  };
}

/**
 * LLM çıktısını güvenli hale getirir:
 * - Kök düğüm yoksa ekler, birden fazlaysa teke indirir.
 * - Yinelenen ID'leri temizler.
 * - Var olmayan düğümlere bağlanan kenarları ve parentId'leri düşürür.
 * Böylece diff her zaman geçerli bir yapı üzerinde hesaplanır.
 */
export function normalizeStructure(s: Structure, projectTitle: string): Structure {
  const seen = new Set<string>();
  const nodes: StructureNode[] = [];
  for (const n of s.nodes) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    nodes.push(n);
  }
  let root = nodes.find((n) => n.id === ROOT_ID);
  if (!root) {
    root = {
      id: ROOT_ID,
      parentId: null,
      type: "module",
      title: projectTitle,
      description: "Proje kökü",
      priority: "high",
      status: "planned",
      acceptance: [],
    };
    nodes.unshift(root);
    seen.add(ROOT_ID);
  }
  root.parentId = null;
  // Kök dışındaki düğümlerin parentId'si geçerli olmalı; değilse köke bağla.
  for (const n of nodes) {
    if (n.id === ROOT_ID) continue;
    if (!n.parentId || !seen.has(n.parentId) || n.parentId === n.id) {
      n.parentId = ROOT_ID;
    }
  }
  // Döngüsel ebeveynlik zincirlerini kır (kendi kendine döngü vb.).
  for (const n of nodes) {
    const chain = new Set<string>([n.id]);
    let cur = n.parentId;
    while (cur) {
      if (chain.has(cur)) {
        n.parentId = ROOT_ID;
        break;
      }
      chain.add(cur);
      cur = nodes.find((x) => x.id === cur)?.parentId ?? null;
    }
  }
  const edgeSeen = new Set<string>();
  const edges: StructureEdge[] = [];
  for (const e of s.edges) {
    if (edgeSeen.has(e.id)) continue;
    if (!seen.has(e.source) || !seen.has(e.target) || e.source === e.target) continue;
    edgeSeen.add(e.id);
    edges.push(e);
  }
  const tdSeen = new Set<string>();
  const techDecisions: TechDecision[] = [];
  for (const t of s.techDecisions) {
    if (tdSeen.has(t.id)) continue;
    tdSeen.add(t.id);
    techDecisions.push(t);
  }
  return { overview: s.overview, nodes, edges, techDecisions };
}

/** Analiz raporu şeması ("Analiz Et" çıktısı). */
export const analysisReportSchema = z.object({
  strengths: z.array(z.string()).default([]),
  gaps: z.array(z.string()).default([]),
  contradictions: z.array(z.string()).default([]),
  risks: z.array(z.string()).default([]),
  scores: z.object({
    scope: z.number().min(0).max(100),
    architectureClarity: z.number().min(0).max(100),
    feasibility: z.number().min(0).max(100),
    overall: z.number().min(0).max(100),
  }),
});
export type AnalysisReport = z.infer<typeof analysisReportSchema>;

/** Öneri şeması ("Öner" çıktısı). */
export const SUGGESTION_CATEGORIES = ["feature", "architecture", "ux", "quick_win"] as const;
export const suggestionSchema = z.object({
  category: z.enum(SUGGESTION_CATEGORIES),
  title: z.string().min(1),
  description: z.string().min(1),
  impact: z.string().default(""),
});
export type SuggestionPayload = z.infer<typeof suggestionSchema>;

export const suggestionListSchema = z.object({
  suggestions: z.array(suggestionSchema).min(1),
});

/**
 * İterasyon çıktısı (yama): model yapının tamamını değil, yalnız değişiklikleri (ops) döndürür.
 * Op ayrıntıları ve anlamsal doğrulama ops.ts içinde; fark yine KOD tarafından hesaplanır.
 */
export const overviewPatchSchema = overviewSchema.partial();
export type OverviewPatch = z.infer<typeof overviewPatchSchema>;

/** Netleştirme sorusu (interaktif ekleme akışı). */
export const clarifyQuestionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  options: z.array(z.string()).default([]),
});
export type ClarifyQuestion = z.infer<typeof clarifyQuestionSchema>;

/** Modelin netleştirme turu çıktısı: ya soru sorar ya da "yeterince net" der. */
export const clarifyResponseSchema = z.object({
  done: z.boolean(),
  questions: z.array(clarifyQuestionSchema).default([]),
});
export type ClarifyResponse = z.infer<typeof clarifyResponseSchema>;

export const PROMPT_FORMATS = ["master", "phased", "steps", "docs", "all", "delta"] as const;
export type PromptFormat = (typeof PROMPT_FORMATS)[number];

export const PROVIDERS = ["openai", "gemini", "anthropic", "custom"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const settingsSchema = z.object({
  provider: z.enum(PROVIDERS),
  baseUrl: z.string().min(1),
  apiKey: z.string().default(""),
  modelName: z.string().min(1),
  temperature: z.number().min(0).max(2).default(0.3),
});
export type Settings = z.infer<typeof settingsSchema>;
