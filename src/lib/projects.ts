import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema, type Db } from "./db";
import { computeProjectDiff } from "./diff";
import {
  emptyStructure,
  normalizeStructure,
  iterationResultSchema,
  analysisReportSchema,
  suggestionListSchema,
  type Structure,
  type PromptFormat,
} from "./types";
import { getSettings } from "./settings";
import { GUEST_USER_ID } from "./users";
import { chatCompletion, LlmError } from "./llm/client";
import { chatJson } from "./llm/json";
import {
  buildIterateMessages,
  buildAnalyzeMessages,
  buildSuggestMessages,
  buildPromptMessages,
} from "./llm/prompts";
import { ApiError, newId, now } from "./api-utils";
import { getActiveClarify } from "./clarify-store";
import { FORMAT_LABEL } from "./node-meta";
import type {
  ProjectDto,
  VersionDto,
  AnalysisDto,
  SuggestionDto,
  PromptDto,
  ProjectDetailDto,
} from "./dto";

const iso = (ms: number) => new Date(ms).toISOString();

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Proje başına aynı anda tek üretim (LLM) isteği: bellek içi kilit. Kilit doluyken gelen
 * ikinci istek beklemeden 409 alır. Süreç yeniden başlayınca kilitler kendiliğinden temizlenir.
 */
const globalLocks = globalThis as unknown as { __projectLocks?: Set<string> };
export async function withProjectLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalLocks.__projectLocks ??= new Set());
  if (locks.has(projectId)) throw new ApiError("Bu proje için başka bir üretim işlemi sürüyor. Bitmesini bekleyin.", 409);
  locks.add(projectId);
  try {
    return await fn();
  } finally {
    locks.delete(projectId);
  }
}

function requireModel(userId: string = GUEST_USER_ID) {
  const cfg = getSettings(userId);
  if (!cfg.modelName) {
    throw new LlmError("Model adı tanımlı değil. Ayarlar'dan bir model seçin (Ayarlar ikonu).");
  }
  return cfg;
}

function projectDto(p: typeof schema.projects.$inferSelect, latestScore: number | null = null): ProjectDto {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    currentVersionNumber: p.currentVersionNumber,
    latestScore,
  };
}

function versionDto(v: typeof schema.projectVersions.$inferSelect): VersionDto {
  return {
    id: v.id,
    projectId: v.projectId,
    versionNumber: v.versionNumber,
    userInput: v.userInput,
    structure: JSON.parse(v.structureJson) as Structure,
    diff: JSON.parse(v.diffJson),
    changeSummary: v.changeSummary,
    createdAt: iso(v.createdAt),
  };
}

export function listProjects(q?: string, userId: string = GUEST_USER_ID): ProjectDto[] {
  const db = getDb();
  const rows = db.select().from(schema.projects).where(eq(schema.projects.userId, userId)).orderBy(desc(schema.projects.updatedAt)).all();
  const filtered = q
    ? rows.filter(
        (p) =>
          p.title.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr")) ||
          p.description.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr"))
      )
    : rows;
  // Proje başına en güncel analizin hazırlık skoru (createdAt desc → ilk görülen).
  const analyses = db
    .select({ projectId: schema.aiAnalyses.projectId, readinessScore: schema.aiAnalyses.readinessScore })
    .from(schema.aiAnalyses)
    .orderBy(desc(schema.aiAnalyses.createdAt))
    .all();
  const latestScore = new Map<string, number>();
  for (const a of analyses) if (!latestScore.has(a.projectId)) latestScore.set(a.projectId, a.readinessScore);
  return filtered.map((p) => projectDto(p, latestScore.get(p.id) ?? null));
}

export function createProject(title: string, description: string, userId: string = GUEST_USER_ID): ProjectDto {
  const db = getDb();
  const t = now();
  const row = {
    id: newId(),
    userId,
    title: title.trim(),
    description: description.trim(),
    createdAt: t,
    updatedAt: t,
    currentVersionNumber: 0,
  };
  db.insert(schema.projects).values(row).run();
  return projectDto(row);
}

export function getProjectRow(id: string, userId: string = GUEST_USER_ID) {
  const db = getDb();
  const p = db.select().from(schema.projects).where(and(eq(schema.projects.id, id), eq(schema.projects.userId, userId))).get();
  if (!p) throw new LlmError("Proje bulunamadı.", 404);
  return p;
}

export function renameProject(id: string, title: string, description?: string, userId: string = GUEST_USER_ID): ProjectDto {
  const db = getDb();
  const p = getProjectRow(id, userId);
  const values = {
    title: title.trim() || p.title,
    description: description !== undefined ? description.trim() : p.description,
    updatedAt: now(),
  };
  db.update(schema.projects).set(values).where(eq(schema.projects.id, id)).run();
  return projectDto({ ...p, ...values });
}

export function deleteProject(id: string, userId: string = GUEST_USER_ID): void {
  const db = getDb();
  getProjectRow(id, userId);
  // foreign_keys ON + CASCADE: ilişkili tüm kayıtlar temizlenir.
  db.delete(schema.projects).where(eq(schema.projects.id, id)).run();
}

export function getVersions(projectId: string): VersionDto[] {
  const db = getDb();
  return db
    .select()
    .from(schema.projectVersions)
    .where(eq(schema.projectVersions.projectId, projectId))
    .orderBy(schema.projectVersions.versionNumber)
    .all()
    .map(versionDto);
}

export function getLatestVersion(projectId: string) {
  const db = getDb();
  return db
    .select()
    .from(schema.projectVersions)
    .where(eq(schema.projectVersions.projectId, projectId))
    .orderBy(desc(schema.projectVersions.versionNumber))
    .get();
}

export function getProjectDetail(id: string, userId: string = GUEST_USER_ID): ProjectDetailDto {
  const db = getDb();
  const p = getProjectRow(id, userId);
  const versions = getVersions(id);
  const versionNumberById = new Map(versions.map((v) => [v.id, v.versionNumber]));
  const analyses: AnalysisDto[] = db
    .select()
    .from(schema.aiAnalyses)
    .where(eq(schema.aiAnalyses.projectId, id))
    .orderBy(desc(schema.aiAnalyses.createdAt))
    .all()
    .map((a) => ({
      id: a.id,
      projectId: a.projectId,
      versionId: a.versionId,
      versionNumber: versionNumberById.get(a.versionId) ?? 0,
      report: JSON.parse(a.reportJson),
      readinessScore: a.readinessScore,
      createdAt: iso(a.createdAt),
    }));
  const suggestions: SuggestionDto[] = db
    .select()
    .from(schema.aiSuggestions)
    .where(eq(schema.aiSuggestions.projectId, id))
    .orderBy(desc(schema.aiSuggestions.createdAt))
    .all()
    .map((s) => ({
      id: s.id,
      projectId: s.projectId,
      versionId: s.versionId,
      versionNumber: versionNumberById.get(s.versionId) ?? 0,
      category: s.category as SuggestionDto["category"],
      title: s.title,
      description: s.description,
      impact: s.impact,
      status: s.status as SuggestionDto["status"],
      createdAt: iso(s.createdAt),
    }));
  const prompts: PromptDto[] = db
    .select()
    .from(schema.generatedPrompts)
    .where(eq(schema.generatedPrompts.projectId, id))
    .orderBy(desc(schema.generatedPrompts.createdAt))
    .all()
    .map((g) => ({
      id: g.id,
      projectId: g.projectId,
      versionId: g.versionId,
      versionNumber: versionNumberById.get(g.versionId) ?? 0,
      format: g.format as PromptFormat,
      contentMarkdown: g.contentMarkdown,
      createdAt: iso(g.createdAt),
    }));
  return { project: projectDto(p), versions, analyses, suggestions, prompts, clarify: getActiveClarify(id) };
}

/**
 * Çekirdek akış: yeni ekleme -> LLM -> Zod doğrulama -> deterministik diff -> yeni versiyon.
 * `onCommit`, sürümü yazan transaction'ın içinde çalışır (örn. önerinin "uygulandı" işareti):
 * sürüm ile bu güncelleme ya birlikte yazılır ya hiç yazılmaz.
 */
export function iterateProject(
  projectId: string,
  userInput: string,
  userId: string = GUEST_USER_ID,
  onCommit?: (tx: Tx) => void
): Promise<VersionDto> {
  return withProjectLock(projectId, () => iterateUnlocked(projectId, userInput, userId, onCommit));
}

async function iterateUnlocked(projectId: string, userInput: string, userId: string, onCommit?: (tx: Tx) => void): Promise<VersionDto> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const input = userInput.trim();
  if (!input) throw new LlmError("Ekleme metni boş olamaz.");
  const cfg = requireModel(userId);

  const latest = getLatestVersion(projectId);
  const prevStructure: Structure | null = latest
    ? (JSON.parse(latest.structureJson) as Structure)
    : null;

  const result = await chatJson(
    cfg,
    buildIterateMessages(p.title, prevStructure ?? emptyStructure(p.title), input),
    iterationResultSchema,
    { maxTokens: 16000, timeoutMs: 900_000 }
  );

  const structure = normalizeStructure(result.structure, p.title);
  const diff = computeProjectDiff(prevStructure, structure);
  // Numara LLM çağrısından SONRA, tek transaction içinde hesaplanır (sayaç geride kalsa da doğru çıkar).
  const row = db.transaction((tx) => {
    const max = tx
      .select({ m: sql<number>`coalesce(max(${schema.projectVersions.versionNumber}), 0)` })
      .from(schema.projectVersions)
      .where(eq(schema.projectVersions.projectId, projectId))
      .get();
    const versionNumber = (max?.m ?? 0) + 1;
    const v = {
      id: newId(),
      projectId,
      versionNumber,
      userInput: input,
      structureJson: JSON.stringify(structure),
      diffJson: JSON.stringify(diff),
      changeSummary: result.changeSummary,
      createdAt: now(),
    };
    tx.insert(schema.projectVersions).values(v).run();
    const upd = tx
      .update(schema.projects)
      .set({ currentVersionNumber: versionNumber, updatedAt: now() })
      .where(eq(schema.projects.id, projectId))
      .run();
    if (upd.changes === 0) throw new LlmError("Proje bulunamadı.", 404);
    onCommit?.(tx);
    return v;
  });
  return versionDto(row);
}

export const analyzeProject = (projectId: string, userId: string = GUEST_USER_ID) =>
  withProjectLock(projectId, () => analyzeUnlocked(projectId, userId));

async function analyzeUnlocked(projectId: string, userId: string): Promise<AnalysisDto> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new LlmError("Analiz için önce projeye bir ekleme yapıp v1'i oluşturun.");
  const cfg = requireModel(userId);
  const structure = JSON.parse(latest.structureJson) as Structure;
  const report = await chatJson(cfg, buildAnalyzeMessages(p.title, structure), analysisReportSchema, {
    maxTokens: 12000,
    timeoutMs: 900_000,
  });
  const row = {
    id: newId(),
    projectId,
    versionId: latest.id,
    reportJson: JSON.stringify(report),
    readinessScore: Math.round(report.scores.overall),
    createdAt: now(),
  };
  db.insert(schema.aiAnalyses).values(row).run();
  return {
    id: row.id,
    projectId,
    versionId: latest.id,
    versionNumber: latest.versionNumber,
    report,
    readinessScore: row.readinessScore,
    createdAt: iso(row.createdAt),
  };
}

export const suggestProject = (projectId: string, userId: string = GUEST_USER_ID) =>
  withProjectLock(projectId, () => suggestUnlocked(projectId, userId));

async function suggestUnlocked(projectId: string, userId: string): Promise<SuggestionDto[]> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new LlmError("Öneri için önce projeye bir ekleme yapıp v1'i oluşturun.");
  const cfg = requireModel(userId);
  const structure = JSON.parse(latest.structureJson) as Structure;
  const result = await chatJson(cfg, buildSuggestMessages(p.title, structure), suggestionListSchema, {
    maxTokens: 12000,
    timeoutMs: 900_000,
  });
  // Aynı versiyon için bekleyen eski önerileri temizle (tekrar çalıştırmada yığılmasın).
  db.delete(schema.aiSuggestions)
    .where(
      and(
        eq(schema.aiSuggestions.projectId, projectId),
        eq(schema.aiSuggestions.versionId, latest.id),
        eq(schema.aiSuggestions.status, "pending")
      )
    )
    .run();
  const t = now();
  const rows = result.suggestions.map((s) => ({
    id: newId(),
    projectId,
    versionId: latest.id,
    category: s.category,
    title: s.title,
    description: s.description,
    impact: s.impact,
    status: "pending",
    createdAt: t,
  }));
  for (const row of rows) db.insert(schema.aiSuggestions).values(row).run();
  return rows.map((s) => ({
    ...s,
    versionNumber: latest.versionNumber,
    status: "pending" as const,
    createdAt: iso(s.createdAt),
  }));
}

export async function applySuggestion(projectId: string, suggestionId: string, userId: string = GUEST_USER_ID): Promise<VersionDto> {
  const db = getDb();
  getProjectRow(projectId, userId);
  const s = db
    .select()
    .from(schema.aiSuggestions)
    .where(and(eq(schema.aiSuggestions.id, suggestionId), eq(schema.aiSuggestions.projectId, projectId)))
    .get();
  if (!s) throw new LlmError("Öneri bulunamadı.", 404);
  if (s.status === "applied") throw new LlmError("Bu öneri zaten uygulanmış.");
  return iterateProject(projectId, `[Otomatik öneri] ${s.title}\n${s.description}`, userId, (tx) => {
    tx.update(schema.aiSuggestions).set({ status: "applied" }).where(eq(schema.aiSuggestions.id, suggestionId)).run();
  });
}

/** Toplu uygulama: seçilen bekleyen önerileri TEK iterasyonda tek yeni versiyona işler. */
export async function applySuggestions(
  projectId: string,
  suggestionIds: string[],
  userId: string = GUEST_USER_ID
): Promise<VersionDto> {
  const db = getDb();
  getProjectRow(projectId, userId);
  const ids = [...new Set(suggestionIds)].filter(Boolean);
  if (ids.length === 0) throw new LlmError("Uygulanacak öneri seçilmedi.");
  const rows = db
    .select()
    .from(schema.aiSuggestions)
    .where(and(eq(schema.aiSuggestions.projectId, projectId), inArray(schema.aiSuggestions.id, ids)))
    .all();
  const pending = rows.filter((s) => s.status === "pending");
  if (pending.length === 0) throw new LlmError("Seçilen öneriler zaten uygulanmış veya reddedilmiş.");
  const input =
    "[Otomatik öneriler — toplu uygulama]\n" +
    pending.map((s, i) => `${i + 1}. ${s.title}\n${s.description}`).join("\n\n");
  return iterateProject(projectId, input, userId, (tx) => {
    tx.update(schema.aiSuggestions)
      .set({ status: "applied" })
      .where(inArray(schema.aiSuggestions.id, pending.map((s) => s.id)))
      .run();
  });
}

export function setSuggestionStatus(
  projectId: string,
  suggestionId: string,
  status: "dismissed" | "pending",
  userId: string = GUEST_USER_ID
): void {
  const db = getDb();
  getProjectRow(projectId, userId);
  const s = db
    .select()
    .from(schema.aiSuggestions)
    .where(and(eq(schema.aiSuggestions.id, suggestionId), eq(schema.aiSuggestions.projectId, projectId)))
    .get();
  if (!s) throw new LlmError("Öneri bulunamadı.", 404);
  db.update(schema.aiSuggestions).set({ status }).where(eq(schema.aiSuggestions.id, suggestionId)).run();
}

export const generatePrompt = (projectId: string, format: PromptFormat, userId: string = GUEST_USER_ID) =>
  withProjectLock(projectId, () => generatePromptUnlocked(projectId, format, userId));

async function generatePromptUnlocked(projectId: string, format: PromptFormat, userId: string): Promise<PromptDto> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new LlmError("Prompt üretmek için önce projeye bir ekleme yapıp v1'i oluşturun.");
  const cfg = requireModel(userId);
  const structure = JSON.parse(latest.structureJson) as Structure;
  const stripFence = (text: string) => {
    const t = text.trim();
    const fence = t.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/);
    return fence ? fence[1].trim() : t;
  };
  const opts = { maxTokens: 12000, timeoutMs: 900_000 };
  let content: string;
  if (format === "all") {
    // "Herşey": üç formatın gerçek çıktısını tek belgede birleştir.
    const parts: string[] = [];
    for (const f of ["master", "phased", "docs"] as const) {
      const raw = await chatCompletion(cfg, buildPromptMessages(p.title, structure, f), opts);
      parts.push(`# BÖLÜM: ${FORMAT_LABEL[f]}\n\n${stripFence(raw)}`);
    }
    content = parts.join("\n\n---\n\n");
  } else {
    content = stripFence(await chatCompletion(cfg, buildPromptMessages(p.title, structure, format), opts));
  }
  const row = {
    id: newId(),
    projectId,
    versionId: latest.id,
    format,
    contentMarkdown: content,
    createdAt: now(),
  };
  db.insert(schema.generatedPrompts).values(row).run();
  return {
    id: row.id,
    projectId,
    versionId: latest.id,
    versionNumber: latest.versionNumber,
    format,
    contentMarkdown: content,
    createdAt: iso(row.createdAt),
  };
}
