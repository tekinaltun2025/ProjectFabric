import { z } from "zod";
import { and, eq } from "drizzle-orm";
import type { Db } from "./db";
import { schema } from "./db";
import { analysisReportSchema, structureSchema, PROMPT_FORMATS, SUGGESTION_CATEGORIES } from "./types";
import { ApiError, newId } from "./api-utils";

/**
 * G-05 proje dışa/içe aktarma. Dosya yalnız o projeyi taşır: proje, sürümler, analizler, öneriler, promptlar.
 * auth_credentials, app_settings, users, pending_versions, clarify_sessions DIŞARI ÇIKMAZ.
 * Yapılar (structure_json, diff_json) olduğu gibi (ayrıştırılmış JSON) taşınır; içe aktarmada yeniden
 * serileştirilir, böylece sürümlerin içeriği birebir korunur.
 */

export const EXPORT_FORMAT_VERSION = 1;
export const EXPORT_APP = "proje-evrim-studyo";
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

const ms = z.number().int().nonnegative();
const exportSchema = z.object({
  app: z.literal(EXPORT_APP),
  formatVersion: z.literal(EXPORT_FORMAT_VERSION),
  exportedAt: ms,
  project: z.object({ title: z.string().min(1), description: z.string(), createdAt: ms, updatedAt: ms }),
  versions: z
    .array(
      z.object({
        id: z.string().min(1),
        versionNumber: z.number().int().min(1),
        userInput: z.string(),
        structure: z.unknown(),
        diff: z.unknown(),
        changeSummary: z.string(),
        createdAt: ms,
      })
    )
    .max(5000),
  analyses: z.array(z.object({ id: z.string().min(1), versionId: z.string().min(1), report: z.unknown(), readinessScore: z.number().int().min(0).max(100), createdAt: ms })).max(20000),
  suggestions: z
    .array(
      z.object({
        id: z.string().min(1),
        versionId: z.string().min(1),
        category: z.enum(SUGGESTION_CATEGORIES),
        title: z.string(),
        description: z.string(),
        impact: z.string(),
        status: z.enum(["pending", "applied", "dismissed"]),
        createdAt: ms,
      })
    )
    .max(20000),
  prompts: z
    .array(
      z.object({
        id: z.string().min(1),
        versionId: z.string().min(1),
        fromVersionId: z.string().min(1).nullable(),
        format: z.enum(PROMPT_FORMATS),
        contentMarkdown: z.string(),
        createdAt: ms,
      })
    )
    .max(20000),
});
export type ProjectExport = z.infer<typeof exportSchema>;

const diffSchema = z.object({
  added: z.object({ nodes: z.array(z.string()), edges: z.array(z.string()), techDecisions: z.array(z.string()) }),
  modified: z.object({ nodes: z.array(z.string()), edges: z.array(z.string()), techDecisions: z.array(z.string()) }),
  removed: z.object({ nodes: z.array(z.string()), edges: z.array(z.string()), techDecisions: z.array(z.string()) }),
  impactedConnections: z.array(z.string()),
  overviewChanged: z.boolean(),
  counts: z.object({ added: z.number(), modified: z.number(), removed: z.number() }),
});

export function exportProject(db: Db, projectId: string, userId: string): ProjectExport {
  const p = db.select().from(schema.projects).where(and(eq(schema.projects.id, projectId), eq(schema.projects.userId, userId))).get();
  if (!p) throw new ApiError("Proje bulunamadı.", 404);
  const versions = db.select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId, projectId)).orderBy(schema.projectVersions.versionNumber).all();
  const analyses = db.select().from(schema.aiAnalyses).where(eq(schema.aiAnalyses.projectId, projectId)).orderBy(schema.aiAnalyses.createdAt).all();
  const suggestions = db.select().from(schema.aiSuggestions).where(eq(schema.aiSuggestions.projectId, projectId)).orderBy(schema.aiSuggestions.createdAt).all();
  const prompts = db.select().from(schema.generatedPrompts).where(eq(schema.generatedPrompts.projectId, projectId)).orderBy(schema.generatedPrompts.createdAt).all();
  return {
    app: EXPORT_APP,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: Date.now(),
    project: { title: p.title, description: p.description, createdAt: p.createdAt, updatedAt: p.updatedAt },
    versions: versions.map((v) => ({
      id: v.id,
      versionNumber: v.versionNumber,
      userInput: v.userInput,
      structure: JSON.parse(v.structureJson),
      diff: JSON.parse(v.diffJson),
      changeSummary: v.changeSummary,
      createdAt: v.createdAt,
    })),
    analyses: analyses.map((a) => ({ id: a.id, versionId: a.versionId, report: JSON.parse(a.reportJson), readinessScore: a.readinessScore, createdAt: a.createdAt })),
    suggestions: suggestions.map((s) => ({
      id: s.id,
      versionId: s.versionId,
      category: s.category as ProjectExport["suggestions"][number]["category"],
      title: s.title,
      description: s.description,
      impact: s.impact,
      status: s.status as "pending" | "applied" | "dismissed",
      createdAt: s.createdAt,
    })),
    prompts: prompts.map((g) => ({
      id: g.id,
      versionId: g.versionId,
      fromVersionId: g.fromVersionId ?? null,
      format: g.format as ProjectExport["prompts"][number]["format"],
      contentMarkdown: g.contentMarkdown,
      createdAt: g.createdAt,
    })),
  };
}

/** Ham metni tam doğrular (Zod; yapılar structureSchema ile). Hata iletisi kullanıcıya gösterilebilir. */
export function parseExport(text: string): ProjectExport {
  if (text.length > MAX_IMPORT_BYTES) throw new ApiError("Dosya çok büyük (en fazla 20 MB).", 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError("Dosya geçerli bir JSON değil.", 400);
  }
  const head = raw as { app?: unknown; formatVersion?: unknown };
  if (head && typeof head === "object" && head.app === EXPORT_APP && typeof head.formatVersion === "number" && head.formatVersion !== EXPORT_FORMAT_VERSION) {
    throw new ApiError(`Desteklenmeyen dosya biçimi sürümü: ${head.formatVersion}.`, 400);
  }
  const r = exportSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new ApiError(`Geçersiz dışa aktarma dosyası: ${i.path.join(".") || "(kök)"}: ${i.message}`, 400);
  }
  const d = r.data;
  const bad = (msg: string): never => {
    throw new ApiError(`Geçersiz dışa aktarma dosyası: ${msg}`, 400);
  };
  const ids = new Set<string>();
  const numbers = new Set<number>();
  d.versions.forEach((v, i) => {
    if (ids.has(v.id)) bad(`versions.${i}.id yinelenen kimlik`);
    ids.add(v.id);
    if (numbers.has(v.versionNumber)) bad(`versions.${i}.versionNumber yinelenen sürüm numarası`);
    numbers.add(v.versionNumber);
    const s = structureSchema.safeParse(v.structure);
    if (!s.success) bad(`versions.${i}.structure: ${s.error.issues[0].path.join(".")}: ${s.error.issues[0].message}`);
    if (!diffSchema.safeParse(v.diff).success) bad(`versions.${i}.diff geçersiz`);
  });
  d.analyses.forEach((a, i) => {
    if (!ids.has(a.versionId)) bad(`analyses.${i}.versionId dosyada olmayan bir sürüme işaret ediyor`);
    if (!analysisReportSchema.safeParse(a.report).success) bad(`analyses.${i}.report geçersiz`);
  });
  d.suggestions.forEach((s, i) => {
    if (!ids.has(s.versionId)) bad(`suggestions.${i}.versionId dosyada olmayan bir sürüme işaret ediyor`);
  });
  d.prompts.forEach((g, i) => {
    if (!ids.has(g.versionId)) bad(`prompts.${i}.versionId dosyada olmayan bir sürüme işaret ediyor`);
    if (g.fromVersionId && !ids.has(g.fromVersionId)) bad(`prompts.${i}.fromVersionId dosyada olmayan bir sürüme işaret ediyor`);
  });
  return d;
}

/**
 * Yeni kimliklerle, `userId`'ye ait YENİ proje olarak ekler. Mevcut hiçbir satır değişmez; tek transaction.
 * Sürüm numaraları, diff_json ve tarihler korunur; analiz/öneri/prompt sürüm kimlikleri yenilerine eşlenir.
 */
export function importProject(db: Db, data: ProjectExport, userId: string): { id: string; title: string; versions: number } {
  const projectId = newId();
  const title = `${data.project.title.trim()} (içe aktarıldı)`;
  const vmap = new Map(data.versions.map((v) => [v.id, newId()]));
  const maxNo = data.versions.reduce((m, v) => Math.max(m, v.versionNumber), 0);
  db.transaction((tx) => {
    tx.insert(schema.projects)
      .values({ id: projectId, userId, title, description: data.project.description, createdAt: data.project.createdAt, updatedAt: data.project.updatedAt, currentVersionNumber: maxNo })
      .run();
    for (const v of data.versions) {
      tx.insert(schema.projectVersions)
        .values({ id: vmap.get(v.id)!, projectId, versionNumber: v.versionNumber, userInput: v.userInput, structureJson: JSON.stringify(v.structure), diffJson: JSON.stringify(v.diff), changeSummary: v.changeSummary, createdAt: v.createdAt })
        .run();
    }
    for (const a of data.analyses) {
      tx.insert(schema.aiAnalyses).values({ id: newId(), projectId, versionId: vmap.get(a.versionId)!, reportJson: JSON.stringify(a.report), readinessScore: a.readinessScore, createdAt: a.createdAt }).run();
    }
    for (const s of data.suggestions) {
      tx.insert(schema.aiSuggestions)
        .values({ id: newId(), projectId, versionId: vmap.get(s.versionId)!, category: s.category, title: s.title, description: s.description, impact: s.impact, status: s.status, createdAt: s.createdAt })
        .run();
    }
    for (const g of data.prompts) {
      tx.insert(schema.generatedPrompts)
        .values({ id: newId(), projectId, versionId: vmap.get(g.versionId)!, fromVersionId: g.fromVersionId ? vmap.get(g.fromVersionId)! : null, format: g.format, contentMarkdown: g.contentMarkdown, createdAt: g.createdAt })
        .run();
    }
  });
  return { id: projectId, title, versions: data.versions.length };
}
