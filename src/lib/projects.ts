import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "./db";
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
import { chatCompletion, LlmError } from "./llm/client";
import { chatJson } from "./llm/json";
import {
  buildIterateMessages,
  buildAnalyzeMessages,
  buildSuggestMessages,
  buildPromptMessages,
} from "./llm/prompts";
import { newId, now } from "./api-utils";
import { getActiveClarify } from "./clarify-store";
import type {
  ProjectDto,
  VersionDto,
  AnalysisDto,
  SuggestionDto,
  PromptDto,
  ProjectDetailDto,
} from "./dto";

const iso = (ms: number) => new Date(ms).toISOString();

function requireModel() {
  const cfg = getSettings();
  if (!cfg.modelName) {
    throw new LlmError("Model adı tanımlı değil. Ayarlar'dan bir model seçin (Ayarlar ikonu).");
  }
  return cfg;
}

function projectDto(p: typeof schema.projects.$inferSelect): ProjectDto {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    currentVersionNumber: p.currentVersionNumber,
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

export function listProjects(q?: string): ProjectDto[] {
  const db = getDb();
  const rows = db.select().from(schema.projects).orderBy(desc(schema.projects.updatedAt)).all();
  const filtered = q
    ? rows.filter(
        (p) =>
          p.title.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr")) ||
          p.description.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr"))
      )
    : rows;
  return filtered.map(projectDto);
}

export function createProject(title: string, description: string): ProjectDto {
  const db = getDb();
  const t = now();
  const row = {
    id: newId(),
    title: title.trim(),
    description: description.trim(),
    createdAt: t,
    updatedAt: t,
    currentVersionNumber: 0,
  };
  db.insert(schema.projects).values(row).run();
  return projectDto(row);
}

export function getProjectRow(id: string) {
  const db = getDb();
  const p = db.select().from(schema.projects).where(eq(schema.projects.id, id)).get();
  if (!p) throw new LlmError("Proje bulunamadı.", 404);
  return p;
}

export function renameProject(id: string, title: string, description?: string): ProjectDto {
  const db = getDb();
  const p = getProjectRow(id);
  const values = {
    title: title.trim() || p.title,
    description: description !== undefined ? description.trim() : p.description,
    updatedAt: now(),
  };
  db.update(schema.projects).set(values).where(eq(schema.projects.id, id)).run();
  return projectDto({ ...p, ...values });
}

export function deleteProject(id: string): void {
  const db = getDb();
  getProjectRow(id);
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

export function getProjectDetail(id: string): ProjectDetailDto {
  const db = getDb();
  const p = getProjectRow(id);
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

/** Çekirdek akış: yeni ekleme -> LLM -> Zod doğrulama -> deterministik diff -> yeni versiyon. */
export async function iterateProject(projectId: string, userInput: string): Promise<VersionDto> {
  const db = getDb();
  const p = getProjectRow(projectId);
  const input = userInput.trim();
  if (!input) throw new LlmError("Ekleme metni boş olamaz.");
  const cfg = requireModel();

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
  const versionNumber = p.currentVersionNumber + 1;
  const row = {
    id: newId(),
    projectId,
    versionNumber,
    userInput: input,
    structureJson: JSON.stringify(structure),
    diffJson: JSON.stringify(diff),
    changeSummary: result.changeSummary,
    createdAt: now(),
  };
  db.insert(schema.projectVersions).values(row).run();
  db.update(schema.projects)
    .set({ currentVersionNumber: versionNumber, updatedAt: now() })
    .where(eq(schema.projects.id, projectId))
    .run();
  return versionDto(row);
}

export async function analyzeProject(projectId: string): Promise<AnalysisDto> {
  const db = getDb();
  const p = getProjectRow(projectId);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new LlmError("Analiz için önce projeye bir ekleme yapıp v1'i oluşturun.");
  const cfg = requireModel();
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

export async function suggestProject(projectId: string): Promise<SuggestionDto[]> {
  const db = getDb();
  const p = getProjectRow(projectId);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new LlmError("Öneri için önce projeye bir ekleme yapıp v1'i oluşturun.");
  const cfg = requireModel();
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

export async function applySuggestion(projectId: string, suggestionId: string): Promise<VersionDto> {
  const db = getDb();
  getProjectRow(projectId);
  const s = db
    .select()
    .from(schema.aiSuggestions)
    .where(and(eq(schema.aiSuggestions.id, suggestionId), eq(schema.aiSuggestions.projectId, projectId)))
    .get();
  if (!s) throw new LlmError("Öneri bulunamadı.", 404);
  if (s.status === "applied") throw new LlmError("Bu öneri zaten uygulanmış.");
  const version = await iterateProject(
    projectId,
    `[Otomatik öneri] ${s.title}\n${s.description}`
  );
  db.update(schema.aiSuggestions)
    .set({ status: "applied" })
    .where(eq(schema.aiSuggestions.id, suggestionId))
    .run();
  return version;
}

export function setSuggestionStatus(
  projectId: string,
  suggestionId: string,
  status: "dismissed" | "pending"
): void {
  const db = getDb();
  const s = db
    .select()
    .from(schema.aiSuggestions)
    .where(and(eq(schema.aiSuggestions.id, suggestionId), eq(schema.aiSuggestions.projectId, projectId)))
    .get();
  if (!s) throw new LlmError("Öneri bulunamadı.", 404);
  db.update(schema.aiSuggestions).set({ status }).where(eq(schema.aiSuggestions.id, suggestionId)).run();
}

export async function generatePrompt(projectId: string, format: PromptFormat): Promise<PromptDto> {
  const db = getDb();
  const p = getProjectRow(projectId);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new LlmError("Prompt üretmek için önce projeye bir ekleme yapıp v1'i oluşturun.");
  const cfg = requireModel();
  const structure = JSON.parse(latest.structureJson) as Structure;
  let content = await chatCompletion(cfg, buildPromptMessages(p.title, structure, format), {
    maxTokens: 12000,
    timeoutMs: 900_000,
  });
  content = content.trim();
  // Model tüm çıktıyı tek kod çitine sardıysa çiti kaldır.
  const fence = content.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/);
  if (fence) content = fence[1].trim();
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
