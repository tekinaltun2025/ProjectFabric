import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema, type Db } from "./db";
import { computeProjectDiff } from "./diff";
import {
  emptyStructure,
  normalizeStructure,
  analysisReportSchema,
  suggestionListSchema,
  type Structure,
  type PromptFormat,
  type OverviewPatch,
} from "./types";
import { getSettings } from "./settings";
import { GUEST_USER_ID } from "./users";
import { chatCompletion, LlmError } from "./llm/client";
import { chatJson } from "./llm/json";
import { reportStage, runWithStageReporter } from "./llm/stage";
import { patchResultSchema, validatePatch, missingCriteriaProblems, resolveStructure, removalsOf, removalKey, applyOps, OpsError, type Op, type StoredPatch } from "./ops";
import { demoteVerified, editSummary } from "./edit-ops";
import { projectsWithFailingTests, testHealth } from "./runs/test-store";
import { buildDeltaInput } from "./delta";
import {
  buildIterateMessages,
  buildAnalyzeMessages,
  buildSuggestMessages,
  buildPromptMessages,
  buildDeltaMessages,
} from "./llm/prompts";
import type { ChatMessage } from "./llm/client";
import { ApiError, newId, now } from "./api-utils";
import { getActiveClarify } from "./clarify-store";
import { getDraft, getDraftRow, draftRowToDto } from "./draft-store";
import { FORMAT_LABEL } from "./node-meta";
import type {
  ProjectDto,
  VersionDto,
  AnalysisDto,
  SuggestionDto,
  PromptDto,
  ProjectDetailDto,
  DraftDto,
  DraftSource,
} from "./dto";

const iso = (ms: number) => new Date(ms).toISOString();

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Proje başına aynı anda tek üretim (LLM) isteği: bellek içi kilit. Kilit doluyken gelen
 * ikinci istek beklemeden 409 alır. Süreç yeniden başlayınca kilitler kendiliğinden temizlenir.
 * Kilit sürerken işin aşaması (C-07) bellekte tutulur; arayüz getProgress ile okur.
 */
const globalLocks = globalThis as unknown as {
  __projectLocks?: Set<string>;
  __projectProgress?: Map<string, { stage: string; startedAt: number }>;
};
export async function withProjectLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalLocks.__projectLocks ??= new Set());
  const progress = (globalLocks.__projectProgress ??= new Map());
  if (locks.has(projectId)) throw new ApiError("Bu proje için başka bir üretim işlemi sürüyor. Bitmesini bekleyin.", 409);
  locks.add(projectId);
  const entry = { stage: "Model yanıtı bekleniyor", startedAt: Date.now() };
  progress.set(projectId, entry);
  try {
    return await runWithStageReporter((stage) => { entry.stage = stage; }, fn);
  } finally {
    locks.delete(projectId);
    progress.delete(projectId);
  }
}

/** Projede sürmekte olan üretim işi var mı, hangi aşamada (yoksa busy=false). */
export function getProgress(projectId: string): { busy: boolean; stage?: string; elapsedMs?: number } {
  const e = globalLocks.__projectProgress?.get(projectId);
  return e ? { busy: true, stage: e.stage, elapsedMs: Date.now() - e.startedAt } : { busy: false };
}

export const DRAFT_PENDING_MESSAGE = "Önce bekleyen taslağı kabul edin ya da reddedin.";

/** Projede bekleyen taslak varken yeni üretim isteği 409 alır. */
export function assertNoDraft(projectId: string): void {
  if (getDraftRow(projectId)) throw new ApiError(DRAFT_PENDING_MESSAGE, 409);
}

function requireModel(userId: string = GUEST_USER_ID) {
  const cfg = getSettings(userId);
  if (!cfg.modelName) {
    throw new LlmError("Model adı tanımlı değil. Ayarlar'dan bir model seçin (Ayarlar ikonu).");
  }
  return cfg;
}

function projectDto(p: typeof schema.projects.$inferSelect, latestScore: number | null = null, scoreTrend: ProjectDto["scoreTrend"] = [], testsFailing = false): ProjectDto {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    currentVersionNumber: p.currentVersionNumber,
    latestScore,
    scoreTrend,
    testsFailing,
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
  // U-03: sürüm başına skor (aynı sürümde birden çok analiz varsa en günceli).
  const trendRows = db
    .select({ projectId: schema.aiAnalyses.projectId, version: schema.projectVersions.versionNumber, score: schema.aiAnalyses.readinessScore })
    .from(schema.aiAnalyses)
    .innerJoin(schema.projectVersions, eq(schema.aiAnalyses.versionId, schema.projectVersions.id))
    .orderBy(schema.aiAnalyses.createdAt)
    .all();
  const trend = new Map<string, Map<number, number>>();
  for (const r of trendRows) {
    if (!trend.has(r.projectId)) trend.set(r.projectId, new Map());
    trend.get(r.projectId)!.set(r.version, r.score);
  }
  const trendOf = (id: string) => [...(trend.get(id) ?? [])].map(([version, score]) => ({ version, score })).sort((a, b) => a.version - b.version);
  const failing = projectsWithFailingTests(filtered.map((p) => p.id));
  return filtered.map((p) => projectDto(p, latestScore.get(p.id) ?? null, trendOf(p.id), failing.has(p.id)));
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
      fromVersionNumber: g.fromVersionId ? versionNumberById.get(g.fromVersionId) ?? null : null,
      format: g.format as PromptFormat,
      contentMarkdown: g.contentMarkdown,
      createdAt: iso(g.createdAt),
    }));
  const latestStructure = versions.length ? versions[versions.length - 1].structure : null;
  return {
    project: projectDto(p),
    versions,
    analyses,
    suggestions,
    prompts,
    clarify: getActiveClarify(id),
    draft: getDraft(id),
    testHealth: testHealth(id, latestStructure),
  };
}

/** Sürüm satırını ve proje sayacını tek transaction içinde yazar (numara: max+1, sayaç geride kalsa da doğru). */
function insertVersion(
  tx: Tx,
  v: { projectId: string; userInput: string; structure: Structure; diff: ReturnType<typeof computeProjectDiff>; changeSummary: string }
) {
  const max = tx
    .select({ m: sql<number>`coalesce(max(${schema.projectVersions.versionNumber}), 0)` })
    .from(schema.projectVersions)
    .where(eq(schema.projectVersions.projectId, v.projectId))
    .get();
  const versionNumber = (max?.m ?? 0) + 1;
  const row = {
    id: newId(),
    projectId: v.projectId,
    versionNumber,
    userInput: v.userInput,
    structureJson: JSON.stringify(v.structure),
    diffJson: JSON.stringify(v.diff),
    changeSummary: v.changeSummary,
    createdAt: now(),
  };
  tx.insert(schema.projectVersions).values(row).run();
  const upd = tx
    .update(schema.projects)
    .set({ currentVersionNumber: versionNumber, updatedAt: now() })
    .where(eq(schema.projects.id, v.projectId))
    .run();
  if (upd.changes === 0) throw new LlmError("Proje bulunamadı.", 404);
  return row;
}

/**
 * Çekirdek akış: yeni ekleme -> LLM (yama/ops) -> Zod + anlamsal doğrulama -> TASLAK.
 * Sürüm burada yazılmaz; kullanıcı taslağı kabul edince acceptDraft yazar (C-03).
 * `source`, taslak kabul edilince hangi kaydın (öneri / netleştirme oturumu) durumunun değişeceğini belirler.
 */
export function iterateProject(
  projectId: string,
  userInput: string,
  userId: string = GUEST_USER_ID,
  source: DraftSource = { type: "iterate" }
): Promise<DraftDto> {
  return withProjectLock(projectId, () => iterateUnlocked(projectId, userInput, userId, source));
}

async function iterateUnlocked(projectId: string, userInput: string, userId: string, source: DraftSource): Promise<DraftDto> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const input = userInput.trim();
  if (!input) throw new LlmError("Ekleme metni boş olamaz.");
  assertNoDraft(projectId);
  const cfg = requireModel(userId);

  const latest = getLatestVersion(projectId);
  const prevStructure: Structure | null = latest ? (JSON.parse(latest.structureJson) as Structure) : null;
  const base = prevStructure ?? emptyStructure(p.title);

  // Ölçüt eksikliği için EN ÇOK BİR onarım turu; sonra ölçütsüz kabul edilir (başka hatalar 2 onarım turunu korur).
  let criteriaAsked = false;
  const result = await chatJson(
    cfg,
    buildIterateMessages(p.title, base, input),
    patchResultSchema,
    { maxTokens: 16000, timeoutMs: 900_000 },
    (r) => {
      const requireCriteria = !criteriaAsked;
      if (requireCriteria && missingCriteriaProblems(r.ops).length) criteriaAsked = true;
      validatePatch(base, r, { requireCriteria });
    }
  );

  // Taslağın varsayılan hâli: silmeler uygulanmadan. Fark yine KOD tarafından hesaplanır.
  const patch: StoredPatch = { overview: result.overview, ops: result.ops };
  const structure = resolveStructure(base, patch, new Set(), p.title);
  const diff = computeProjectDiff(prevStructure, structure);

  // LLM beklenirken proje değişmiş olamaz (kilit); yine de yazmadan hemen önce doğrula.
  if ((getLatestVersion(projectId)?.id ?? "") !== (latest?.id ?? "")) throw new ApiError("Proje üretim sürerken değişti. Eklemeyi yeniden yapın.", 409);
  assertNoDraft(projectId);
  const row = {
    id: newId(),
    projectId,
    baseVersionId: latest?.id ?? "",
    userInput: input,
    structureJson: JSON.stringify(structure),
    diffJson: JSON.stringify(diff),
    changeSummary: result.changeSummary,
    opsJson: JSON.stringify(patch),
    sourceJson: JSON.stringify(source),
    createdAt: now(),
  };
  db.insert(schema.pendingVersions).values(row).run();
  return draftRowToDto(row);
}

/**
 * "Kabul et": taslak, onaylanan silmelerle birlikte yeni sürüme dönüşür. Sürüm yazımı, kaynağın durum
 * güncellemesi (öneriler "applied", netleştirme oturumu "completed") ve taslağın silinmesi TEK transaction'da.
 * Eşzamanlılık: işlev eşzamanlı (await yok) olduğundan tek iş parçacığında bölünemez; proje kilidi gerekmez.
 */
export function acceptDraft(projectId: string, approvedRemovals: string[], userId: string = GUEST_USER_ID): VersionDto {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const row = getDraftRow(projectId);
  if (!row) throw new ApiError("Bekleyen taslak yok.", 404);
  const latest = getLatestVersion(projectId);
  if ((latest?.id ?? "") !== row.baseVersionId) {
    db.delete(schema.pendingVersions).where(eq(schema.pendingVersions.id, row.id)).run();
    throw new ApiError("Taslak eski bir sürüme dayanıyordu; geçersiz sayıldı ve silindi. Eklemeyi yeniden yapın.", 409);
  }
  const patch = JSON.parse(row.opsJson) as StoredPatch;
  const valid = new Set(removalsOf(patch.ops).map((o) => removalKey(o.kind, o.id)));
  const approved = new Set(approvedRemovals);
  for (const k of approved) if (!valid.has(k)) throw new ApiError(`Taslakta böyle bir silme yok: ${k}`, 400);

  const prevStructure: Structure | null = latest ? (JSON.parse(latest.structureJson) as Structure) : null;
  const structure = resolveStructure(prevStructure ?? emptyStructure(p.title), patch, approved, p.title);
  const diff = computeProjectDiff(prevStructure, structure);
  const source = JSON.parse(row.sourceJson) as DraftSource;

  const v = db.transaction((tx) => {
    const v = insertVersion(tx, { projectId, userInput: row.userInput, structure, diff, changeSummary: row.changeSummary });
    if (source.type === "clarify") {
      tx.update(schema.clarifySessions).set({ status: "completed", updatedAt: now() }).where(eq(schema.clarifySessions.id, source.sessionId)).run();
    } else if (source.type === "suggestions" && source.suggestionIds.length > 0) {
      tx.update(schema.aiSuggestions)
        .set({ status: "applied" })
        .where(and(eq(schema.aiSuggestions.projectId, projectId), inArray(schema.aiSuggestions.id, source.suggestionIds)))
        .run();
    }
    tx.delete(schema.pendingVersions).where(eq(schema.pendingVersions.id, row.id)).run();
    return v;
  });
  return versionDto(v);
}

/** "Reddet": taslak silinir. Öneriler "pending", netleştirme oturumu "active" kalır; sürüm yazılmaz. */
export function rejectDraft(projectId: string, userId: string = GUEST_USER_ID): void {
  const db = getDb();
  getProjectRow(projectId, userId);
  const row = getDraftRow(projectId);
  if (!row) throw new ApiError("Bekleyen taslak yok.", 404);
  db.delete(schema.pendingVersions).where(eq(schema.pendingVersions.id, row.id)).run();
}

/**
 * C-04 "Bu sürüme dön": seçilen sürümün yapısı yeni sürüm olarak kopyalanır. LLM yok, geçmiş silinmez.
 * Fark, mevcut son sürüme göre hesaplanır.
 */
export function revertToVersion(projectId: string, versionNumber: number, userId: string = GUEST_USER_ID): Promise<VersionDto> {
  return withProjectLock(projectId, async () => {
    const db = getDb();
    getProjectRow(projectId, userId);
    assertNoDraft(projectId);
    const target = db
      .select()
      .from(schema.projectVersions)
      .where(and(eq(schema.projectVersions.projectId, projectId), eq(schema.projectVersions.versionNumber, versionNumber)))
      .get();
    if (!target) throw new ApiError(`v${versionNumber} bulunamadı.`, 404);
    const latest = getLatestVersion(projectId);
    if (!latest || latest.versionNumber === target.versionNumber) throw new ApiError("Bu zaten son sürüm.", 400);
    const structure = JSON.parse(target.structureJson) as Structure;
    const diff = computeProjectDiff(JSON.parse(latest.structureJson) as Structure, structure);
    const row = db.transaction((tx) =>
      insertVersion(tx, {
        projectId,
        userInput: `[Geri dönüş] v${target.versionNumber}`,
        structure,
        diff,
        changeSummary: `v${target.versionNumber} sürümüne geri dönüldü.`,
      })
    );
    return versionDto(row);
  });
}

/**
 * U-01 elle düzenleme: kullanıcının yaması (applyOps) LLM'siz, taslaksız tek yeni sürüm olur.
 * Kullanıcının kendi silmesi doğrudan uygulanır (silme koruması yalnız model içindir).
 */
export function editProject(
  projectId: string,
  ops: Op[],
  overview: OverviewPatch | undefined,
  userId: string = GUEST_USER_ID,
  opts: { allowVerified?: boolean } = {}
): Promise<VersionDto> {
  return withProjectLock(projectId, async () => {
    const db = getDb();
    const p = getProjectRow(projectId, userId);
    assertNoDraft(projectId);
    const latest = getLatestVersion(projectId);
    if (!latest) throw new ApiError("Düzenlemek için önce projede bir sürüm olmalı.", 400);
    const prev = JSON.parse(latest.structureJson) as Structure;
    // T-04: "Doğrulandı" yalnız testler geçince uygulama tarafından atanır; elle (ya da HTTP ile) seçilemez.
    if (!opts.allowVerified) {
      const bad = ops.some((o) => o.kind === "node" && ((o.op === "add" && o.item.status === "verified") || (o.op === "update" && o.changes.status === "verified")));
      if (bad) throw new ApiError("Durum \"Doğrulandı\" elle seçilemez; yalnız testler geçince atanır.", 400);
    }
    let structure: Structure;
    try {
      structure = normalizeStructure(applyOps(prev, demoteVerified(prev, ops), overview), p.title);
    } catch (err) {
      if (err instanceof OpsError) throw new ApiError(err.message, 400);
      throw err;
    }
    const diff = computeProjectDiff(prev, structure);
    if (diff.counts.added + diff.counts.modified + diff.counts.removed === 0 && !diff.overviewChanged) {
      throw new ApiError("Yapıda bir değişiklik yok.", 400);
    }
    const summary = editSummary({ added: diff.added.nodes.length, modified: diff.modified.nodes.length, removed: diff.removed.nodes.length });
    const row = db.transaction((tx) =>
      insertVersion(tx, { projectId, userInput: `[Elle düzenleme] ${summary}`, structure, diff, changeSummary: `${summary}.` })
    );
    return versionDto(row);
  });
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

/** Öneriyi uygular: sürüm değil TASLAK üretir; öneri, taslak kabul edilince "applied" olur. */
export async function applySuggestion(projectId: string, suggestionId: string, userId: string = GUEST_USER_ID): Promise<DraftDto> {
  const db = getDb();
  getProjectRow(projectId, userId);
  const s = db
    .select()
    .from(schema.aiSuggestions)
    .where(and(eq(schema.aiSuggestions.id, suggestionId), eq(schema.aiSuggestions.projectId, projectId)))
    .get();
  if (!s) throw new LlmError("Öneri bulunamadı.", 404);
  if (s.status === "applied") throw new LlmError("Bu öneri zaten uygulanmış.");
  return iterateProject(projectId, `[Otomatik öneri] ${s.title}\n${s.description}`, userId, { type: "suggestions", suggestionIds: [suggestionId] });
}

/** Toplu uygulama: seçilen bekleyen önerileri TEK iterasyonda tek TASLAĞA işler (kabulde tek yeni versiyon). */
export async function applySuggestions(
  projectId: string,
  suggestionIds: string[],
  userId: string = GUEST_USER_ID
): Promise<DraftDto> {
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
  return iterateProject(projectId, input, userId, { type: "suggestions", suggestionIds: pending.map((s) => s.id) });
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

export const DELTA_NEEDS_TWO_VERSIONS = "Fark promptu için en az iki sürüm gerekir; tam prompt için Tek Parça Ana Prompt'u kullanın.";

export const generatePrompt = (projectId: string, format: PromptFormat, userId: string = GUEST_USER_ID, range: { fromVersion?: number; toVersion?: number } = {}) =>
  withProjectLock(projectId, () => generatePromptUnlocked(projectId, format, userId, range));

async function generatePromptUnlocked(projectId: string, format: PromptFormat, userId: string, range: { fromVersion?: number; toVersion?: number }): Promise<PromptDto> {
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
  // Bölüm üretimi: bağlantı katmanının 3 denemesi bittikten sonra geçici hatada bölüm bir kez daha denenir.
  const section = async (f: Exclude<PromptFormat, "all">, messages?: ChatMessage[]): Promise<string> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return stripFence(await chatCompletion(cfg, messages ?? buildPromptMessages(p.title, structure, f as Exclude<PromptFormat, "all" | "delta">), opts));
      } catch (err) {
        const transient = err instanceof LlmError && !err.timeout && (err.status === undefined || err.status === 429 || err.status >= 500);
        if (attempt >= 2 || !transient) throw err;
        reportStage(`${FORMAT_LABEL[f]} yeniden deneniyor`);
      }
    }
  };
  const insertPrompt = (f: PromptFormat, markdown: string): PromptDto => {
    const r = { id: newId(), projectId, versionId: latest.id, format: f, contentMarkdown: markdown, createdAt: now() };
    db.insert(schema.generatedPrompts).values(r).run();
    return { ...r, versionNumber: latest.versionNumber, fromVersionNumber: null, format: f, createdAt: iso(r.createdAt) };
  };
  if (format === "delta") {
    // U-04: fromVersion verilmezse toVersion-1, toVersion verilmezse son sürüm.
    const toNo = range.toVersion ?? latest.versionNumber;
    const fromNo = range.fromVersion ?? toNo - 1;
    if (fromNo < 1 || latest.versionNumber < 2) throw new ApiError(DELTA_NEEDS_TWO_VERSIONS, 400);
    if (fromNo >= toNo) throw new ApiError("Başlangıç sürümü, bitiş sürümünden küçük olmalı.", 400);
    const find = (n: number) =>
      db.select().from(schema.projectVersions).where(and(eq(schema.projectVersions.projectId, projectId), eq(schema.projectVersions.versionNumber, n))).get();
    const [vFrom, vTo] = [find(fromNo), find(toNo)];
    if (!vFrom) throw new ApiError(`v${fromNo} bulunamadı.`, 404);
    if (!vTo) throw new ApiError(`v${toNo} bulunamadı.`, 404);
    const delta = buildDeltaInput(JSON.parse(vFrom.structureJson) as Structure, JSON.parse(vTo.structureJson) as Structure);
    const md = await section("delta", buildDeltaMessages(p.title, fromNo, toNo, delta));
    const r = { id: newId(), projectId, versionId: vTo.id, fromVersionId: vFrom.id, format: "delta", contentMarkdown: md, createdAt: now() };
    db.insert(schema.generatedPrompts).values(r).run();
    return { id: r.id, projectId, versionId: vTo.id, versionNumber: toNo, fromVersionNumber: fromNo, format: "delta", contentMarkdown: md, createdAt: iso(r.createdAt) };
  }
  if (format !== "all") return insertPrompt(format, await section(format));

  // "Herşey": üç formatın gerçek çıktısını tek belgede birleştir. Bir bölüm tükenirse tamamlananlar
  // kendi biçim adlarıyla ayrı kayıt olarak saklanır ve eksik bölüm kullanıcıya bildirilir.
  type Part = Exclude<PromptFormat, "all" | "delta">;
  const done: { f: Part; text: string }[] = [];
  const failed: { f: Part; err: unknown }[] = [];
  const parts = ["master", "phased", "docs"] as const;
  for (const [i, f] of parts.entries()) {
    reportStage(`Bölüm ${i + 1}/${parts.length}: ${FORMAT_LABEL[f]}`);
    try {
      done.push({ f, text: await section(f) });
    } catch (err) {
      failed.push({ f, err });
    }
  }
  if (failed.length === 0) {
    return insertPrompt("all", done.map((d) => `# BÖLÜM: ${FORMAT_LABEL[d.f]}\n\n${d.text}`).join("\n\n---\n\n"));
  }
  if (done.length === 0) throw failed[0].err;
  for (const d of done) insertPrompt(d.f, d.text);
  const names = (l: { f: Part }[]) => l.map((x) => FORMAT_LABEL[x.f]).join(", ");
  const reason = failed[0].err instanceof Error ? ` (${failed[0].err.message.slice(0, 200)})` : "";
  throw new LlmError(
    `"Herşey" tamamlanamadı. Eksik kalan bölüm: ${names(failed)}${reason}. Tamamlanan bölümler ayrı prompt olarak kaydedildi: ${names(done)}.`
  );
}
