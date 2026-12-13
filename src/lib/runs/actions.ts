import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, now } from "../api-utils";
import { getAdapter } from "../agents";
import { unknownAgentNotice } from "../agents/settings";
import { getProfileRow } from "../agents/profiles";
import { editProject, getLatestVersion, getProjectRow } from "../projects";
import type { Op } from "../ops";
import { acceptanceOf, normalizeStructure, type Structure } from "../types";
import { buildTaskText } from "./task";
import type { VersionDto } from "../dto";
import { changedFiles, dirtyPaths, fileDiff, headCommit, isAncestorOfHead, repoToplevel, resetToCommit, runGit, safeRepoRelative, type ChangedFile } from "./git";
import { splitArgs } from "../agents/exec";
import { validateResultFileSetting } from "./junit";
import { nodesWithOpenManual } from "./records";
import { getActiveRun } from "./runner";
import { latestTestForRun } from "./test-store";
import { FINISHED, getPlanRow, getRunRow, latestRunRow, parseSteps, runDto, updateRun, type RunDto } from "./store";
import { stepPlanDto, type StepPlanDto } from "./step-plans";
import { validateWorkspacePath } from "./workspace";

/** Kodlanacak işin özeti: son kodlanan sürümden en son sürüme (K-06 "Hazır" durumu). */
export interface WorkPlanDto {
  fromVersionNumber: number | null;
  toVersionNumber: number | null;
  added: number;
  modified: number;
  removed: number;
  /** true ise "Kodla" çalışmaz (planda yeni iş yok ya da sürüm yok). */
  empty: boolean;
}

export interface WorkspaceDto {
  path: string;
  /** Kayıtlı usta artık yoksa null (genel ayar); nedeni agentNotice'te. */
  agentId: string | null;
  /** Projede kayıtlı usta kaldırılmışsa kullanıcıya gösterilecek not. */
  agentNotice: string | null;
  /** K-02b: seçili model bağlantısı (agent_model_profiles.id) ya da null. */
  modelProfileId: string | null;
  lastCodedVersionId: string | null;
  /** T-03: uygulamanın çalıştıracağı test komutu ("" = test aşaması yok). */
  testCommand: string;
  /** T-06: isteğe bağlı JUnit XML yolu (çalışma klasörüne göreli); "" = yok. */
  testResultFile: string;
  plan: WorkPlanDto;
}

function workPlan(projectId: string, lastCodedVersionId: string | null, title: string): WorkPlanDto {
  const db = getDb();
  const latest = getLatestVersion(projectId);
  if (!latest) return { fromVersionNumber: null, toVersionNumber: null, added: 0, modified: 0, removed: 0, empty: true };
  const lastCoded = lastCodedVersionId ? db.select().from(schema.projectVersions).where(eq(schema.projectVersions.id, lastCodedVersionId)).get() : undefined;
  const next = normalizeStructure(JSON.parse(latest.structureJson) as Structure, title);
  const t = buildTaskText(lastCoded ? (JSON.parse(lastCoded.structureJson) as Structure) : null, next, title);
  return { fromVersionNumber: lastCoded?.versionNumber ?? null, toVersionNumber: latest.versionNumber, ...t.counts, empty: t.empty };
}

export function getWorkspace(projectId: string, userId: string): WorkspaceDto | null {
  const project = getProjectRow(projectId, userId);
  const w = getDb().select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).get();
  const stale = w?.agentId && !getAdapter(w.agentId) ? w.agentId : null;
  return w
    ? {
        path: w.path,
        agentId: stale ? null : w.agentId,
        agentNotice: stale ? unknownAgentNotice(stale, "proje") : null,
        modelProfileId: w.modelProfileId,
        lastCodedVersionId: w.lastCodedVersionId,
        testCommand: w.testCommand ?? "",
        testResultFile: w.testResultFile ?? "",
        plan: workPlan(projectId, w.lastCodedVersionId, project.title),
      }
    : null;
}

/** Çalışma klasörünü tanımlar/günceller. `path` verilirse doğrulanır; `agentId: null` genel ayara döner. */
export async function setWorkspace(
  projectId: string,
  userId: string,
  input: { path?: string; agentId?: string | null; modelProfileId?: string | null; testCommand?: string | null; testResultFile?: string | null }
): Promise<WorkspaceDto> {
  getProjectRow(projectId, userId);
  if (getActiveRun()?.projectId === projectId) throw new ApiError("Çalıştırma sürerken çalışma klasörü değiştirilemez.", 409);
  const db = getDb();
  const cur = db.select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).get();
  if (input.agentId && !getAdapter(input.agentId)) throw new ApiError(`Bilinmeyen kod ajanı: ${input.agentId}`, 400);
  if (input.modelProfileId) getProfileRow(userId, input.modelProfileId); // yoksa / başkasınınsa 404
  if (!cur && input.path === undefined) throw new ApiError("Çalışma klasörü yolu gerekli.", 400);
  // T-03/T-06: komut kabuksuz bölünebilmeli (kayıtta doğrulanır, çalıştırmada aynı kural); sonuç dosyası göreli ve ".." içermez.
  let testCommand: string | undefined;
  if (input.testCommand !== undefined) {
    testCommand = (input.testCommand ?? "").trim();
    if (testCommand.length > 1000 || testCommand.includes("\0")) throw new ApiError("Test komutu geçersiz (en fazla 1000 karakter).", 400);
    try {
      splitArgs(testCommand);
    } catch (e) {
      throw new ApiError(`Test komutu: ${(e as Error).message}`, 400);
    }
  }
  let testResultFile: string | undefined;
  if (input.testResultFile !== undefined) {
    try {
      testResultFile = validateResultFileSetting(input.testResultFile ?? "");
    } catch (e) {
      throw new ApiError((e as Error).message, 400);
    }
  }
  const t = now();
  if (!cur) {
    const p = await validateWorkspacePath(input.path);
    db.insert(schema.projectWorkspaces).values({ projectId, path: p, lastCodedVersionId: null, agentId: input.agentId ?? null, modelProfileId: input.modelProfileId ?? null, testCommand: testCommand || null, testResultFile: testResultFile || null, createdAt: t, updatedAt: t }).run();
  } else {
    const set: Partial<typeof cur> = { updatedAt: t };
    if (input.path !== undefined) {
      const p = await validateWorkspacePath(input.path);
      if (p !== cur.path) {
        set.path = p;
        set.lastCodedVersionId = null; // başka klasör: kodlanmış durum bilinmiyor
      }
    }
    if (input.agentId !== undefined) set.agentId = input.agentId;
    if (input.modelProfileId !== undefined) set.modelProfileId = input.modelProfileId;
    if (testCommand !== undefined) set.testCommand = testCommand || null;
    if (testResultFile !== undefined) set.testResultFile = testResultFile || null;
    db.update(schema.projectWorkspaces).set(set).where(eq(schema.projectWorkspaces.projectId, projectId)).run();
  }
  return getWorkspace(projectId, userId)!;
}

export function clearWorkspace(projectId: string, userId: string): void {
  getProjectRow(projectId, userId);
  if (getActiveRun()?.projectId === projectId) throw new ApiError("Çalıştırma sürerken çalışma klasörü kaldırılamaz.", 409);
  getDb().delete(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).run();
}

async function runCwd(projectId: string, runId: string, userId: string) {
  getProjectRow(projectId, userId);
  const run = getRunRow(projectId, runId);
  return { run, cwd: await validateWorkspacePath(run.cwd) };
}

/** Değişen dosyalar: ajan çıktısından değil `git diff <başlangıç>` ile. */
export async function runFiles(projectId: string, runId: string, userId: string): Promise<ChangedFile[]> {
  const { run, cwd } = await runCwd(projectId, runId, userId);
  return changedFiles(cwd, run.startCommit);
}

export async function runFileDiff(projectId: string, runId: string, userId: string, userPath: string) {
  const { run, cwd } = await runCwd(projectId, runId, userId);
  let rel: string;
  try {
    rel = await safeRepoRelative(cwd, userPath);
  } catch (e) {
    throw new ApiError((e as Error).message, 400);
  }
  return { path: rel, ...(await fileDiff(cwd, run.startCommit, rel)) };
}

export interface AcceptResult {
  run: RunDto;
  version: VersionDto | null;
  /** Düğümlerin işlendiği durum: testler geçtiyse "verified", aksi hâlde "done". */
  mode: "verified" | "done";
  /** "Doğrulandı" olamayıp "Tamamlandı" yapılan düğümler ve nedeni (T-08). */
  downgraded: { nodeId: string; reason: string }[];
  /** Adım adım kodlamada kabulden sonraki plan; klasik çalıştırmada null. */
  stepPlan: StepPlanDto | null;
}

/** Adım kabulü: değişiklikleri tek commit yapar (temizse atmaz). Depoda kimlik yoksa yalnız bu commit için yedek kimlik kullanılır. */
async function commitStep(cwd: string, message: string): Promise<void> {
  if ((await repoToplevel(cwd)) !== cwd) throw new ApiError("Çalışma klasörü artık bir git deposu kökü değil.", 409);
  if ((await dirtyPaths(cwd)).length === 0) return;
  const added = await runGit(cwd, ["add", "-A"]);
  if (added.code !== 0) throw new ApiError(`Adımın değişiklikleri commit için hazırlanamadı: ${added.stderr.trim().slice(0, 300)}`, 500);
  const has = async (key: string) => (await runGit(cwd, ["config", key])).stdout.trim() !== "";
  const identity = (await has("user.name")) && (await has("user.email")) ? [] : ["-c", "user.name=Proje Evrim", "-c", "user.email=proje-evrim@localhost"];
  const r = await runGit(cwd, [...identity, "commit", "-m", message.replace(/[\r\n]+/g, " ").trim().slice(0, 200)]);
  if (r.code !== 0) throw new ApiError(`Adımın değişiklikleri commit edilemedi: ${(r.stderr || r.stdout).trim().slice(0, 300)}`, 500);
}

/**
 * K-07 "Kabul et": seçilen düğümler LLM'siz tek yeni sürümde işlenir (editProject), son kodlanan sürüm güncellenir.
 * Test komutu tanımlıysa (T-03): yalnız bu çalıştırmanın SON test çalıştırması geçtiyse kabul edilir ve düğümler `verified` olur;
 * `force` ("Yine de kabul et") ile düğümler `done` olur. Düğümün elle test maddeleri varsa hepsi işaretli olmalı, değilse o düğüm `done` olur (T-08).
 * Test komutu yoksa Faz 4 akışı: `done`. `nodeIds` verilmezse zincirin bildirdikleri kullanılır.
 */
export async function acceptRun(projectId: string, runId: string, userId: string, nodeIds?: string[], opts: { force?: boolean } = {}): Promise<AcceptResult> {
  getProjectRow(projectId, userId);
  const run = getRunRow(projectId, runId);
  if (!FINISHED.includes(run.status as never)) throw new ApiError("Yalnız bitmiş ve karara bağlanmamış çalıştırmalar kabul edilebilir.", 409);
  if (latestRunRow(projectId)?.id !== runId) throw new ApiError("Yalnız projenin en son çalıştırması kabul edilebilir.", 409);
  const ws = getDb().select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).get();
  let mode: "verified" | "done" = "done";
  if (ws?.testCommand?.trim()) {
    const passed = latestTestForRun(runId)?.status === "passed";
    if (!passed && !opts.force) throw new ApiError("Testler geçmedi (ya da hiç çalışmadı). Önce testleri geçirin; istersen \"Yine de kabul et\" düğümleri yalnız \"Tamamlandı\" yapar.", 409);
    if (passed) mode = "verified";
  }
  const latest = getLatestVersion(projectId);
  if (!latest) throw new ApiError("Projede sürüm yok.", 400);
  const structure = JSON.parse(latest.structureJson) as Structure;
  const byId = new Map(structure.nodes.map((n) => [n.id, n]));
  const ids = [...new Set(nodeIds ?? runDto(run).chainReportedDone)];
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length) throw new ApiError(`Planda olmayan düğüm kimlikleri: ${unknown.slice(0, 5).join(", ")}`, 400);
  const plan = run.planId ? getPlanRow(projectId, run.planId) : null;
  const steps = plan ? parseSteps(plan) : [];
  const step = plan ? steps[run.stepIndex ?? -1] : undefined;
  if (plan) {
    if (plan.status !== "active" || plan.currentStep !== run.stepIndex || !step) throw new ApiError("Bu çalıştırmanın adımı artık planın geçerli adımı değil.", 409);
    const outside = ids.filter((id) => !step.nodeIds.includes(id));
    if (outside.length) throw new ApiError(`Bu adımın dışında düğüm kimlikleri: ${outside.slice(0, 5).join(", ")}`, 400);
    await commitStep(await validateWorkspacePath(run.cwd), `Adım ${plan.currentStep + 1}/${steps.length}: ${step.title}`);
  }
  const open = mode === "verified" && run.toVersionId ? nodesWithOpenManual(projectId, run.toVersionId) : new Set<string>();
  const downgraded: AcceptResult["downgraded"] = [];
  const ops: Op[] = [];
  for (const id of ids) {
    let want: "verified" | "done" = mode;
    if (want === "verified" && acceptanceOf(byId.get(id)!).length === 0) {
      want = "done";
      downgraded.push({ nodeId: id, reason: "Kabul ölçütü yok; \"Doğrulandı\" için en az bir kabul ölçütü gerekir." });
    } else if (want === "verified" && open.has(id)) {
      want = "done";
      downgraded.push({ nodeId: id, reason: "Elle test maddeleri işaretlenmedi; \"Doğrulandı\" için hepsi işaretli olmalı." });
    }
    if (byId.get(id)!.status !== want) ops.push({ op: "update", kind: "node", id, changes: { status: want } } as Op);
  }
  let version: VersionDto | null = null;
  if (ops.length > 0) version = await editProject(projectId, ops, undefined, userId, { allowVerified: true });
  let stepPlan: StepPlanDto | null = null;
  if (plan && step) {
    // Sürüm yazıldıysa ve plan arada değişmediyse ucu yeni sürüme taşı; aksi hâlde uç sabit kalır.
    const tip = version && latest.id === plan.tipVersionId ? version.id : plan.tipVersionId;
    const left = step.nodeIds.filter((id) => !ids.includes(id));
    // Kabul edilmeyen düğüm varsa kalanlar adımı HER ZAMAN eklenir; başlığa "(kalanlar)" ikinci kez eklenmez.
    if (left.length > 0) steps.splice(plan.currentStep + 1, 0, { title: step.title.endsWith("(kalanlar)") ? step.title : `${step.title} (kalanlar)`, nodeIds: left, removedIds: [] });
    const nextStep = plan.currentStep + 1;
    const finished = nextStep >= steps.length;
    getDb().update(schema.stepPlans).set({ stepsJson: JSON.stringify(steps), currentStep: nextStep, tipVersionId: tip, status: finished ? "done" : "active", updatedAt: now() }).where(eq(schema.stepPlans.id, plan.id)).run();
    if (finished) getDb().update(schema.projectWorkspaces).set({ lastCodedVersionId: tip, updatedAt: now() }).where(eq(schema.projectWorkspaces.projectId, projectId)).run();
    stepPlan = stepPlanDto(getPlanRow(projectId, plan.id));
  } else {
    // Kodlama sürerken plan değişmediyse yeni (durumları işlenmiş) sürüm "kodlanmış" sayılır; aksi hâlde görev sürümü.
    const lastCoded = latest.id === run.toVersionId && version ? version.id : run.toVersionId;
    getDb().update(schema.projectWorkspaces).set({ lastCodedVersionId: lastCoded, updatedAt: now() }).where(eq(schema.projectWorkspaces.projectId, projectId)).run();
  }
  updateRun(runId, { status: "accepted" });
  return { run: runDto(getRunRow(projectId, runId)), version, mode, downgraded, stepPlan };
}

/**
 * K-03 "Geri al": çalışma klasörü kayıtlı başlangıç commit'ine döner (reset --hard + clean -fd). Sürüm yazılmaz.
 * Yalnız projenin en son, bitmiş ve karara bağlanmamış çalıştırması için; başlangıç commit'i depo geçmişinde olmalı.
 * Adım çalıştırmasında başlangıç commit'i o adımın başlangıcıdır (önceki adımın commit'i); plan aynı adımda kalır.
 */
export async function revertRun(projectId: string, runId: string, userId: string): Promise<RunDto> {
  const { run, cwd } = await runCwd(projectId, runId, userId);
  if (getActiveRun()) throw new ApiError("Bir çalıştırma sürerken geri alma yapılamaz.", 409);
  if (!FINISHED.includes(run.status as never)) throw new ApiError("Bu çalıştırma geri alınamaz (kabul edilmiş, geri alınmış ya da sürüyor).", 409);
  if (latestRunRow(projectId)?.id !== runId) throw new ApiError("Yalnız projenin en son çalıştırması geri alınabilir.", 409);
  if ((await repoToplevel(cwd)) !== cwd) throw new ApiError("Çalışma klasörü artık bir git deposu kökü değil.", 409);
  if (!(await isAncestorOfHead(cwd, run.startCommit))) throw new ApiError("Başlangıç commit'i bu deponun geçmişinde değil; geri alma yapılamaz.", 409);
  await resetToCommit(cwd, run.startCommit);
  updateRun(runId, { status: "reverted", endCommit: await headCommit(cwd) });
  return runDto(getRunRow(projectId, runId));
}
