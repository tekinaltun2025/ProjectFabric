import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, newId, now } from "../api-utils";
import { buildChildEnv, resolveCommand, splitArgs } from "../agents/exec";
import { getAdapter, stdinPayload, type AgentAdapter } from "../agents";
import { commandOverrideFor, getAgentConfig, unknownAgentNotice, type AgentConfig } from "../agents/settings";
import { getProfileRow } from "../agents/profiles";
import { preflightProfile, preflightSummary } from "../agents/preflight";
import { getLatestVersion, getProjectRow } from "../projects";
import { normalizeStructure, type Structure, type StructureNode } from "../types";
import { dirtyPaths, headCommit } from "./git";
import { readJUnitFile } from "./junit";
import { readTailLines } from "./log";
import { runsDir } from "./paths";
import { killGroup, launchSupervised, memoryWrap, note, wrapWithMemoryLimit, type ProcOutcome, type SupervisedProc } from "./process";
import { recordManualChecks, recordNodeTests } from "./records";
import { FINISHED, activePlanRow, getPlanRow, getRunRow, latestRunRow, markInterrupted, parseSteps, planHasUndecidedRun, planStructures, runDto, updateRun, type RunDto, type RunStatus } from "./store";
import { testRunDto, updateTestRun, type StoredResult, type TestRunDto, type TestStatus } from "./test-store";
import { buildFixTaskText, buildStepTaskText, buildTaskText, parseResultBlock } from "./task";
import { validateWorkspacePath } from "./workspace";

/**
 * K-02 çalıştırıcı + T-03 test çalıştırma + T-05 düzeltme turları. Aynı anda TEK etkin iş (tüm uygulama genelinde):
 * ajan süreci, uygulamanın test komutu ya da bunların zinciri. Kilit zincir boyunca (ajan -> test -> düzeltme ajanı -> test ...)
 * kesintisiz elde tutulur; panel durumlar arasında "boşta" görmez.
 * Ajanı tanımaz: yalnız bağdaştırıcının verdiği komut/argüman/görev aktarma biçimini kullanır.
 * Güvenlik: shell:false, ortam izinli listeden, görev metni argümana gömülmez, süreç grubu ayrı (detached); hepsi process.ts'te.
 */

export { wrapWithMemoryLimit };

interface Active {
  projectId: string;
  /** Etkin (ya da test aşamasındaki) ajan çalıştırması; bağımsız test çalıştırmasında null. */
  runId: string | null;
  testRunId: string | null;
  proc: SupervisedProc | null;
  /** Kullanıcı "Durdur" dedi: zincir yeni tur başlatmaz. */
  chainStopped: boolean;
}

const g = globalThis as unknown as { __activeRun?: Active | null; __runStarting?: boolean; __shuttingDown?: boolean };

export const getActiveRun = (): { runId: string | null; projectId: string; testRunId: string | null } | null =>
  g.__activeRun ? { runId: g.__activeRun.runId, projectId: g.__activeRun.projectId, testRunId: g.__activeRun.testRunId } : null;

const release = (a: Active) => {
  if (g.__activeRun === a) g.__activeRun = null;
};

export function recoverInterruptedRuns(): number {
  const n = markInterrupted(g.__activeRun?.runId ?? null, g.__activeRun?.testRunId ?? null);
  try {
    for (const f of fs.readdirSync(runsDir())) {
      if (f.endsWith(".task.md") && f.slice(0, -8) !== g.__activeRun?.runId) fs.rmSync(path.join(runsDir(), f), { force: true });
    }
  } catch {
    // klasör henüz yok
  }
  return n;
}

/** Sunucu kapanırken: çalışan sürecin süreç grubunu hemen öldür (öksüz süreç kalmasın). */
export function killActiveRunNow(): void {
  const a = g.__activeRun;
  if (!a?.proc) return;
  killGroup(a.proc.pid, "SIGKILL");
}

/**
 * Kapanış (SIGTERM/SIGINT): etkin süreç grubu öldürülür, "çalışıyor" kayıtları hemen "yarıda kesildi" olur.
 * Bayrak kalkmaz: ölen sürecin bitiş işleyicileri kaydı "başarısız" diye ezmez, yeni çalıştırma başlamaz. Tekrar çağrılabilir.
 */
export function shutdownRuns(): void {
  g.__shuttingDown = true;
  killActiveRunNow();
  try {
    markInterrupted(null, null, true);
  } catch {
    // kapanışta hata yutulur; açılış kurtarması aynı işi yapar
  }
}

/**
 * "Durdur": o an çalışan süreç (ajan ya da test) durdurulur VE zincir biter (yeni düzeltme turu başlamaz).
 * `target`: ajan çalıştırması (runId) ya da bağımsız test çalıştırması (testRunId).
 */
export function stopActive(projectId: string, target: { runId?: string; testRunId?: string }): void {
  const a = g.__activeRun;
  const match = a && a.projectId === projectId && ((target.runId && a.runId === target.runId) || (target.testRunId && a.testRunId === target.testRunId));
  if (!a || !match) throw new ApiError("Bu çalıştırma şu an çalışmıyor.", 409);
  a.chainStopped = true;
  a.proc?.stop("stopped", "Kullanıcı durdurdu.");
}
export const stopActiveRun = (projectId: string, runId: string) => stopActive(projectId, { runId });

/* ---------------- ortak bağlam ---------------- */

interface TestCtx {
  projectId: string;
  projectTitle: string;
  cwd: string;
  cfg: AgentConfig;
  testCommand: string | null;
  resultFile: string | null;
}

interface AgentCtx extends TestCtx {
  agentId: string;
  adapter: AgentAdapter;
  /** Projede kayıtlı usta artık yoksa genel ustaya düşüldüğünü anlatan not (run log'una yazılır). */
  agentNotice?: string;
  detPath: string;
  customArgs?: string[];
  profile: { baseUrl: string; modelName: string; apiKey: string } | null;
  /** Bu zincirde izin verilen en çok düzeltme turu (test komutu yoksa 0). */
  maxFix: number;
}

type WsRow = typeof schema.projectWorkspaces.$inferSelect;

async function loadTestCtx(projectId: string, userId: string): Promise<TestCtx & { ws: WsRow }> {
  const project = getProjectRow(projectId, userId);
  const ws = getDb().select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).get();
  if (!ws) throw new ApiError("Önce projenin çalışma klasörünü tanımlayın.", 400);
  const cwd = await validateWorkspacePath(ws.path);
  return { projectId, projectTitle: project.title, cwd, cfg: getAgentConfig(userId), testCommand: ws.testCommand?.trim() || null, resultFile: ws.testResultFile?.trim() || null, ws };
}

async function loadAgentCtx(projectId: string, userId: string): Promise<AgentCtx & { ws: WsRow }> {
  const base = await loadTestCtx(projectId, userId);
  const { ws, cfg } = base;
  // Projede kayıtlı usta artık yoksa (ör. kaldırılan "gemini") genel ustaya düşülür; çökme ya da sessiz başarısızlık yok.
  const staleAgent = ws.agentId && !getAdapter(ws.agentId) ? ws.agentId : null;
  const agentId = staleAgent ? cfg.defaultAgentId : ws.agentId ?? cfg.defaultAgentId;
  const adapter = getAdapter(agentId);
  if (!adapter) throw new ApiError(`Bilinmeyen kod ajanı: ${agentId}`, 400);
  const det = await adapter.detect(commandOverrideFor(cfg, agentId));
  if (!det.installed || !det.path) throw new ApiError(`${adapter.label} bu bilgisayarda bulunamadı. ${det.hint ?? ""}`.trim(), 400);
  let customArgs: string[] | undefined;
  if (adapter.id === "custom") {
    try {
      customArgs = splitArgs(cfg.customArgs);
    } catch (e) {
      throw new ApiError(`Özel komut argümanları geçersiz: ${(e as Error).message}`, 400);
    }
  }
  // K-02b: seçili model bağlantısı. Ajan desteklemiyorsa çalıştırma başlamaz (ücretsiz yol beklenirken sessizce başka yola gidilmez).
  const profileRow = ws.modelProfileId ? getProfileRow(userId, ws.modelProfileId) : null;
  if (profileRow && !adapter.supportsCustomModel) {
    throw new ApiError(`${adapter.label} özel model bağlantısını desteklemiyor. Projeden model bağlantısını kaldırın ya da başka bir ajan seçin.`, 400);
  }
  const profile = profileRow ? { baseUrl: profileRow.baseUrl, modelName: profileRow.modelName, apiKey: profileRow.apiKey } : null;
  if (profileRow && profile) {
    // K-02b ön denetim: adres yanıt veriyor mu, model listede mi, araç çağrısı destekleniyor mu. Biri başarısızsa başlamaz.
    const pre = await preflightProfile(profile);
    if (!pre.ok) throw new ApiError(`Model bağlantısı ön denetimi başarısız ("${profileRow.label}"). ${preflightSummary(pre)}`, 400);
  }
  return { ...base, agentId, adapter, agentNotice: staleAgent ? unknownAgentNotice(staleAgent, "proje") : undefined, detPath: det.path, customArgs, profile, maxFix: base.testCommand ? cfg.fixRounds : 0 };
}

/* ---------------- ajan turu ---------------- */

interface Prepared {
  runId: string;
  taskFile: string;
  fd: number;
  logPath: string;
  exec: { command: string; args: string[] };
  env: NodeJS.ProcessEnv;
  /** Ajanın istediği stdin kipi (yoksa stdin kapalı). */
  stdin: "task" | "task-json" | undefined;
  taskText: string;
  taskNodeIds: string[];
}

function cleanupFiles(taskFile: string | null, fd: number | null) {
  if (taskFile) fs.rmSync(taskFile, { force: true });
  if (fd !== null) {
    try {
      fs.closeSync(fd);
    } catch {
      // zaten kapalı
    }
  }
}

/** Görev dosyasını yazar, log'u açar, komutu ve ortamı kurar. Çalıştırma kaydı HENÜZ yazılmaz (commitAgentLaunch). */
async function prepareAgentLaunch(ctx: AgentCtx, task: { text: string; nodeIds: string[] }): Promise<Prepared> {
  const { adapter, cfg } = ctx;
  const runId = newId();
  const dir = runsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const logPath = path.join(dir, `${runId}.log`);
  const taskFile = path.join(dir, `${runId}.task.md`);
  fs.writeFileSync(taskFile, task.text, { mode: 0o600, flag: "wx" });
  const fd = fs.openSync(logPath, "a", 0o600);
  try {
    if (ctx.agentNotice) note(fd, ctx.agentNotice);
    // Ajanın sunmadığı izin düzeyi (ör. başka ajana geçilmiş) varsayılana düşer; asla daha geniş izne.
    const permission = adapter.permissionOptions.some((o) => o.id === cfg.permission) ? cfg.permission : "varsayilan";
    const inv = adapter.buildInvocation({ cwd: ctx.cwd, taskFile, command: ctx.detPath, permission, customArgs: ctx.customArgs, allowedCommands: cfg.allowedCommands });
    const extraEnv: Record<string, string> = { ...(inv.env ?? {}) };
    const applied = ctx.profile && adapter.applyModelProfile ? adapter.applyModelProfile(ctx.profile) : null;
    if (applied) Object.assign(extraEnv, applied.env);
    const exec = await memoryWrap({ command: inv.command, args: [...inv.args, ...(applied?.args ?? [])] }, cfg.memoryLimitEnabled, cfg.memoryMax, extraEnv);
    // Model bağlantısı seçiliyse ana bilgisayarın sağlayıcı anahtarları da aktarılmaz: çocukta yalnız o profilin anahtarı olur.
    const env = buildChildEnv(extraEnv, applied ? [] : adapter.envPassThrough);
    return { runId, taskFile, fd, logPath, exec, env, stdin: inv.stdin, taskText: task.text, taskNodeIds: task.nodeIds };
  } catch (e) {
    cleanupFiles(taskFile, fd);
    throw e;
  }
}

interface RoundMeta {
  parentRunId: string | null;
  round: number;
  startCommit: string;
  fromVersionId: string | null;
  toVersionId: string | null;
  /** Adım adım kodlama: bağlı plan ve adım (düzeltme turları üst turdan devralır). */
  planId: string | null;
  stepIndex: number | null;
}

/**
 * Çalıştırma kaydını yazar ve süreci başlatır (eşzamanlı; await yok). `active` verilirse (düzeltme turu) kilit devredilir.
 * Süreç başlatılamazsa kayıt "kaldı" olur ve kilit bırakılır.
 */
function commitAgentLaunch(ctx: AgentCtx, p: Prepared, meta: RoundMeta, active: Active | null): RunDto {
  const db = getDb();
  db.insert(schema.agentRuns)
    .values({
      id: p.runId,
      projectId: ctx.projectId,
      agentId: ctx.agentId,
      fromVersionId: meta.fromVersionId,
      toVersionId: meta.toVersionId,
      status: "running",
      startedAt: now(),
      startCommit: meta.startCommit,
      logPath: p.logPath,
      cwd: ctx.cwd,
      taskNodeIdsJson: JSON.stringify(p.taskNodeIds),
      parentRunId: meta.parentRunId,
      round: meta.round,
      maxFixRounds: ctx.maxFix,
      planId: meta.planId,
      stepIndex: meta.stepIndex,
    })
    .run();
  const a: Active = active ?? { projectId: ctx.projectId, runId: null, testRunId: null, proc: null, chainStopped: false };
  a.runId = p.runId;
  a.testRunId = null;
  g.__activeRun = a;
  try {
    a.proc = launchSupervised({
      exec: p.exec,
      cwd: ctx.cwd,
      env: p.env,
      stdinText: p.stdin ? stdinPayload(p.stdin, p.taskText) : undefined,
      logFd: p.fd,
      maxBytes: ctx.cfg.maxLogMb * 1024 * 1024,
      maxMbLabel: ctx.cfg.maxLogMb,
      timeoutSeconds: ctx.cfg.timeoutSeconds,
      onEnd: (o) => onAgentEnd(ctx, a, p, o),
    });
  } catch (e) {
    updateRun(p.runId, { status: "failed", endedAt: now(), errorMessage: `Süreç başlatılamadı: ${(e as Error).message}` });
    cleanupFiles(p.taskFile, p.fd);
    release(a);
    throw new ApiError(`Süreç başlatılamadı: ${(e as Error).message}`, 500);
  }
  return runDto(db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, p.runId)).get()!);
}

export async function startRun(projectId: string, userId: string, opts: { planId?: string } = {}): Promise<RunDto> {
  if (g.__shuttingDown) throw new ApiError("Sunucu kapanıyor.", 503);
  if (g.__activeRun || g.__runStarting) throw new ApiError("Başka bir kodlama ya da test çalıştırması sürüyor. Bitmesini bekleyin ya da durdurun.", 409);
  g.__runStarting = true;
  try {
    recoverInterruptedRuns();
    const db = getDb();
    getProjectRow(projectId, userId);
    const active = activePlanRow(projectId);
    if (!opts.planId && active) {
      throw new ApiError(`Bu projede adım adım kodlama sürüyor (Adım ${active.currentStep + 1}/${parseSteps(active).length}). Oradan devam et ya da adım adım kodlamayı bırak.`, 409);
    }
    const plan = opts.planId ? getPlanRow(projectId, opts.planId) : null;
    if (plan && plan.status !== "active") throw new ApiError("Bu adım planı artık etkin değil.", 409);
    if (plan && planHasUndecidedRun(projectId, plan.id)) throw new ApiError("Önce son çalıştırmayı onayla ya da geri al.", 409);
    const { ws, ...ctx } = await loadAgentCtx(projectId, userId);
    let task: ReturnType<typeof buildTaskText>;
    let fromVersionId: string | null;
    let toVersionId: string;
    if (plan) {
      const { prev, next } = planStructures(plan, ctx.projectTitle);
      task = buildStepTaskText(prev, next, ctx.projectTitle, parseSteps(plan), plan.currentStep);
      fromVersionId = plan.fromVersionId;
      toVersionId = plan.toVersionId;
    } else {
      const latest = getLatestVersion(projectId);
      if (!latest) throw new ApiError("Kodlamak için önce projede bir sürüm olmalı.", 400);
      const lastCoded = ws.lastCodedVersionId ? db.select().from(schema.projectVersions).where(eq(schema.projectVersions.id, ws.lastCodedVersionId)).get() : undefined;
      const next = normalizeStructure(JSON.parse(latest.structureJson) as Structure, ctx.projectTitle);
      const prev = lastCoded ? (JSON.parse(lastCoded.structureJson) as Structure) : null;
      task = buildTaskText(prev, next, ctx.projectTitle);
      fromVersionId = lastCoded?.id ?? null;
      toVersionId = latest.id;
    }
    if (task.empty) throw new ApiError("Son kodlanan sürümden bu yana planda değişiklik yok; kodlanacak iş yok.", 400);

    const head = await headCommit(ctx.cwd);
    if (!head) throw new ApiError("Depoda hiç commit yok. Geri alma güvenliği için önce en az bir commit atın.", 400);
    const dirty = await dirtyPaths(ctx.cwd);
    if (dirty.length > 0) {
      const shown = dirty.slice(0, 10).join(", ");
      throw new ApiError(`Çalışma klasöründe kaydedilmemiş değişiklikler var (${dirty.length} dosya): ${shown}${dirty.length > 10 ? ", …" : ""}. Önce commit edin ya da geri alın.`, 409);
    }
    const prepared = await prepareAgentLaunch(ctx, task);
    return commitAgentLaunch(ctx, prepared, { parentRunId: null, round: 1, startCommit: head, fromVersionId, toVersionId, planId: plan?.id ?? null, stepIndex: plan?.currentStep ?? null }, null);
  } finally {
    g.__runStarting = false;
  }
}

/** Ajan süreci bitti: kaydı kapat, sonuç bloğunu işle, gerekirse testi başlat. */
async function onAgentEnd(ctx: AgentCtx, a: Active, p: Prepared, o: ProcOutcome): Promise<void> {
  if (g.__shuttingDown) return; // kayıt kapanışta zaten "yarıda kesildi" yapıldı
  let willTest = false;
  try {
    let endCommit: string | null = null;
    try {
      endCommit = await headCommit(ctx.cwd);
    } catch {
      // git yok/bozuk
    }
    let reported: ReturnType<typeof parseResultBlock> = { found: false, done: [], notes: "", tests: {}, manual: [] };
    try {
      const lines = await readTailLines(p.logPath);
      const plain = lines
        .map((l) => {
          const ev = ctx.adapter.parseLine?.(l) ?? null;
          return ev ? ev.text : l;
        })
        .join("\n");
      reported = parseResultBlock(plain, p.taskNodeIds);
    } catch {
      // okunamadı: boş liste
    }
    let status: RunStatus;
    let message: string | null = null;
    if (o.spawnError) {
      status = "failed";
      message = o.spawnError;
    } else if (o.stopReason === "stopped") status = "stopped";
    else if (o.stopReason === "timeout") {
      status = "timeout";
      message = `Süre sınırı (${ctx.cfg.timeoutSeconds} sn) aşıldı.`;
    } else if (o.stopReason === "output-limit") {
      status = "stopped";
      message = `Çıktı boyutu sınırı (${ctx.cfg.maxLogMb} MB) aşıldı.`;
    } else if (o.code === 0) status = "done";
    else {
      status = "failed";
      message = o.code === null ? `Süreç ${o.signal ?? "sinyal"} ile sonlandı.` : `Çıkış kodu ${o.code}.`;
    }
    cleanupFiles(p.taskFile, p.fd);
    willTest = status === "done" && ctx.testCommand !== null && !a.chainStopped;
    updateRun(p.runId, {
      status: willTest ? "testing" : status,
      endedAt: now(),
      endCommit,
      exitCode: o.code,
      errorMessage: message,
      reportedDoneJson: JSON.stringify(reported.done),
      reportedNotes: reported.notes,
    });
    recordReported(ctx, p, reported);
  } catch (e) {
    console.error("[studio-runner] ajan sonu işlenemedi", e);
    updateRun(p.runId, { status: "failed", endedAt: now(), errorMessage: "Çalıştırma sonucu işlenemedi." });
    willTest = false;
  }
  a.proc = null;
  if (willTest) await runTestPhase(ctx, a, p.runId, { chain: ctx, restoreStatus: "done" });
  else release(a);
}

/** T-02/T-06/T-08: sonuç bloğundaki test eşlemesi ve elle maddeler kalıcı kaydedilir. Hata çalıştırmayı bozmaz. */
function recordReported(ctx: AgentCtx, p: Prepared, r: ReturnType<typeof parseResultBlock>): void {
  try {
    const run = getRunRow(ctx.projectId, p.runId);
    if (Object.keys(r.tests).length > 0) recordNodeTests(ctx.projectId, p.runId, r.tests);
    if (run.toVersionId) {
      const v = getDb().select().from(schema.projectVersions).where(eq(schema.projectVersions.id, run.toVersionId)).get();
      const nodes = v ? (JSON.parse(v.structureJson) as Structure).nodes.filter((n) => p.taskNodeIds.includes(n.id)) : [];
      recordManualChecks(ctx.projectId, run.toVersionId, r.manual, nodes);
    }
  } catch (e) {
    console.error("[studio-runner] test eşlemesi/elle liste kaydedilemedi", e);
  }
}

/* ---------------- test aşaması ---------------- */

/** Test komutunun ilk sözcüğü: mutlak yol, PATH'te çıplak ad ya da çalışma klasörü İÇİNDE `./göreli` yol. */
async function resolveTestExecutable(cmd: string, cwd: string): Promise<string | null> {
  if (cmd.startsWith("./")) {
    try {
      const real = fs.realpathSync(path.resolve(cwd, cmd));
      const base = fs.realpathSync(cwd);
      if (!real.startsWith(base + path.sep)) return null;
      return await resolveCommand(real);
    } catch {
      return null;
    }
  }
  return resolveCommand(cmd);
}

interface TestPhaseOpts {
  /** Dolu ise (otomatik zincir) test kalınca düzeltme turu denenir. */
  chain: AgentCtx | null;
  /** Bağlı ajan çalıştırmasının test bitince döneceği durum ("done" ya da önceki durumu). */
  restoreStatus: RunStatus | null;
}

/**
 * Test komutunu çalıştırır (kabuk yok; argümanlar splitArgs ile; temiz ortam; aynı süreç/bellek/süre mantığı). Süreç başlatıldığında
 * test kaydının kimliğini döndürür; bitiş `finishTest` ile ele alınır. Hata durumlarında da kayıt (status "error") yazılır; kilit bırakılır.
 */
async function runTestPhase(ctx: TestCtx, a: Active, runId: string | null, o: TestPhaseOpts): Promise<string> {
  const id = newId();
  const dir = runsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const logPath = path.join(dir, `${id}.test.log`);
  const fd = fs.openSync(logPath, "a", 0o600);
  const startedAt = now();
  getDb().insert(schema.testRuns).values({ id, agentRunId: runId, projectId: ctx.projectId, status: "running", logPath, command: ctx.testCommand ?? "", startedAt, createdAt: startedAt }).run();
  a.testRunId = id;
  const fail = (status: TestStatus, message: string) => {
    try {
      fs.writeSync(fd, `[studio] ${message}\n`);
      fs.closeSync(fd);
    } catch {
      // log kapanmış
    }
    updateTestRun(id, { status, endedAt: now(), durationMs: now() - startedAt, errorMessage: message });
    if (runId && o.restoreStatus) updateRun(runId, { status: o.restoreStatus });
    release(a);
    return id;
  };
  try {
    if (a.chainStopped) return fail("stopped", "Kullanıcı durdurdu.");
    let argv: string[];
    try {
      argv = splitArgs(ctx.testCommand ?? "");
    } catch (e) {
      return fail("error", `Test komutu geçersiz: ${(e as Error).message}`);
    }
    if (argv.length === 0) return fail("error", "Test komutu boş.");
    const command = await resolveTestExecutable(argv[0], ctx.cwd);
    if (!command) return fail("error", `Test komutu bulunamadı ya da çalıştırılabilir değil: ${argv[0]}`);
    const extraEnv: Record<string, string> = {};
    const exec = await memoryWrap({ command, args: argv.slice(1) }, ctx.cfg.memoryLimitEnabled, ctx.cfg.memoryMax, extraEnv);
    if (a.chainStopped) return fail("stopped", "Kullanıcı durdurdu.");
    try {
      a.proc = launchSupervised({
        exec,
        cwd: ctx.cwd,
        env: buildChildEnv(extraEnv), // temiz ortam: yalnız izinli liste (+ bellek sarmalı oturum değişkenleri)
        logFd: fd,
        maxBytes: ctx.cfg.maxLogMb * 1024 * 1024,
        maxMbLabel: ctx.cfg.maxLogMb,
        timeoutSeconds: ctx.cfg.testTimeoutSeconds,
        onEnd: (r) => finishTest(ctx, a, runId, id, fd, startedAt, o, r),
      });
    } catch (e) {
      return fail("error", `Test başlatılamadı: ${(e as Error).message}`);
    }
    return id;
  } catch (e) {
    console.error("[studio-runner] test aşaması", e);
    return fail("error", "Test aşaması beklenmedik biçimde başarısız oldu.");
  }
}

async function finishTest(ctx: TestCtx, a: Active, runId: string | null, testRunId: string, fd: number, startedAt: number, o: TestPhaseOpts, r: ProcOutcome): Promise<void> {
  a.proc = null;
  if (g.__shuttingDown) return;
  let status: TestStatus;
  let message: string | null = null;
  // Sonuç YALNIZ çıkış kodundan: 0 = geçti. Ajanın ya da çıktının "geçti" demesi sayılmaz.
  if (r.spawnError) {
    status = "error";
    message = r.spawnError;
  } else if (r.stopReason === "stopped") status = "stopped";
  else if (r.stopReason === "timeout") {
    status = "timeout";
    message = `Test süre sınırı (${ctx.cfg.testTimeoutSeconds} sn) aşıldı.`;
  } else if (r.stopReason === "output-limit") {
    status = "failed";
    message = `Çıktı boyutu sınırı (${ctx.cfg.maxLogMb} MB) aşıldı.`;
  } else if (r.code === 0) status = "passed";
  else {
    status = "failed";
    message = r.code === null ? `Test süreci ${r.signal ?? "sinyal"} ile sonlandı.` : null;
  }
  try {
    fs.closeSync(fd);
  } catch {
    // zaten kapalı
  }
  let stored: StoredResult | null = null;
  if (ctx.resultFile && (status === "passed" || status === "failed" || status === "timeout")) {
    const jr = readJUnitFile(ctx.cwd, ctx.resultFile, startedAt);
    stored = jr.ok ? { junit: jr.result, note: null } : { junit: null, note: jr.reason };
  }
  updateTestRun(testRunId, { status, exitCode: r.code, endedAt: now(), durationMs: now() - startedAt, errorMessage: message, resultJson: stored ? JSON.stringify(stored) : null });

  // T-05: kalan test -> düzeltme turu (yalnız otomatik zincirde, kullanıcı durdurmadıysa, hak varsa)
  let prepared: { p: Prepared; meta: RoundMeta; parentId: string } | null = null;
  if (o.chain && runId && (status === "failed" || status === "timeout") && !a.chainStopped) {
    try {
      const parent = getRunRow(ctx.projectId, runId);
      if (parent.round - 1 < o.chain.maxFix) prepared = await prepareFixRound(o.chain, parent, testRunId);
    } catch (e) {
      console.error("[studio-runner] düzeltme turu hazırlanamadı", e);
      prepared = null;
    }
  }
  if (prepared && !a.chainStopped) {
    // Eşzamanlı geçiş: önceki tur kesinleşir, yeni tur kaydı ve süreci başlar (panel arada "boşta" görmez).
    updateRun(prepared.parentId, { status: "done" });
    try {
      commitAgentLaunch(o.chain!, prepared.p, prepared.meta, a);
    } catch (e) {
      console.error("[studio-runner] düzeltme turu başlatılamadı", e);
    }
    return;
  }
  if (prepared) cleanupFiles(prepared.p.taskFile, prepared.p.fd); // hazırlandı ama kullanıcı durdurdu
  if (runId && o.restoreStatus) updateRun(runId, { status: o.restoreStatus });
  release(a);
}

async function prepareFixRound(ctx: AgentCtx, parent: ReturnType<typeof getRunRow>, testRunId: string): Promise<{ p: Prepared; meta: RoundMeta; parentId: string }> {
  const db = getDb();
  const test = db.select().from(schema.testRuns).where(eq(schema.testRuns.id, testRunId)).get()!;
  const lines = (await readTailLines(test.logPath)).filter((l, i, all) => !(i === all.length - 1 && l === ""));
  const taskNodeIds = JSON.parse(parent.taskNodeIdsJson) as string[];
  let nodes: StructureNode[] = [];
  if (parent.toVersionId) {
    const v = db.select().from(schema.projectVersions).where(eq(schema.projectVersions.id, parent.toVersionId)).get();
    if (v) nodes = (JSON.parse(v.structureJson) as Structure).nodes.filter((n) => taskNodeIds.includes(n.id));
  }
  const round = parent.round + 1;
  const text = buildFixTaskText({
    projectTitle: ctx.projectTitle,
    fixRound: round - 1,
    maxFixRounds: ctx.maxFix,
    nodes,
    testCommand: ctx.testCommand ?? "",
    statusLabel: test.status === "timeout" ? "zaman aşımı" : "kaldı",
    exitCode: test.exitCode,
    tailLines: lines.slice(-ctx.cfg.fixTailLines),
  });
  const p = await prepareAgentLaunch(ctx, { text, nodeIds: taskNodeIds });
  // Başlangıç commit'i İLK çalıştırmanınki kalır: "Geri al" tüm turları geri alır.
  return { p, parentId: parent.id, meta: { parentRunId: parent.id, round, startCommit: parent.startCommit, fromVersionId: parent.fromVersionId, toVersionId: parent.toVersionId, planId: parent.planId, stepIndex: parent.stepIndex } };
}

/**
 * Elle test çalıştırması (zincirsiz). `runId` verilirse o (bitmiş, karara bağlanmamış, en son) ajan çalıştırmasına bağlanır ve
 * "Kabul et" bu sonuca bakar; verilmezse bağımsızdır (ör. eskiler bozuldu mu kontrolü).
 */
export async function startTestRun(projectId: string, userId: string, runId?: string): Promise<TestRunDto> {
  if (g.__activeRun || g.__runStarting) throw new ApiError("Başka bir kodlama ya da test çalıştırması sürüyor. Bitmesini bekleyin ya da durdurun.", 409);
  g.__runStarting = true;
  try {
    recoverInterruptedRuns();
    const ctx = await loadTestCtx(projectId, userId);
    if (!ctx.testCommand) throw new ApiError("Bu proje için test komutu tanımlı değil.", 400);
    let restore: RunStatus | null = null;
    if (runId) {
      const run = getRunRow(projectId, runId);
      if (!FINISHED.includes(run.status as RunStatus) || latestRunRow(projectId)?.id !== run.id) {
        throw new ApiError("Test yalnız projenin bitmiş, karara bağlanmamış son çalıştırmasına bağlanabilir.", 409);
      }
      restore = run.status as RunStatus;
      updateRun(runId, { status: "testing" });
    }
    const a: Active = { projectId, runId: runId ?? null, testRunId: null, proc: null, chainStopped: false };
    g.__activeRun = a;
    const id = await runTestPhase(ctx, a, runId ?? null, { chain: null, restoreStatus: restore });
    return testRunDto(getDb().select().from(schema.testRuns).where(eq(schema.testRuns.id, id)).get()!);
  } finally {
    g.__runStarting = false;
  }
}
