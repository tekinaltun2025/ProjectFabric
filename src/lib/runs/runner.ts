import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, newId, now } from "../api-utils";
import { buildChildEnv, resolveCommand, splitArgs } from "../agents/exec";
import { getAdapter, type AgentAdapter, type Invocation } from "../agents";
import { commandOverrideFor, getAgentConfig, type AgentConfig } from "../agents/settings";
import { getProfileRow } from "../agents/profiles";
import { preflightProfile, preflightSummary } from "../agents/preflight";
import { getLatestVersion, getProjectRow } from "../projects";
import { normalizeStructure, type Structure } from "../types";
import { dirtyPaths, headCommit } from "./git";
import { readTailLines } from "./log";
import { runsDir } from "./paths";
import { markInterrupted, runDto, updateRun, type RunDto, type RunStatus } from "./store";
import { buildTaskText, parseResultBlock } from "./task";
import { validateWorkspacePath } from "./workspace";

/**
 * K-02 çalıştırıcı. Aynı anda TEK çalıştırma (tüm uygulama genelinde). Ajanı tanımaz: yalnız
 * bağdaştırıcının verdiği komut/argüman/görev aktarma biçimini kullanır.
 * Güvenlik: shell:false, ortam izinli listeden, görev metni argümana gömülmez, süreç grubu ayrı (detached).
 */

interface Active {
  runId: string;
  projectId: string;
  child: ChildProcess;
  pid: number;
  stopReason: null | "stopped" | "timeout" | "output-limit";
  killTimer: NodeJS.Timeout | null;
}

const g = globalThis as unknown as { __activeRun?: Active | null; __runStarting?: boolean };

export const getActiveRun = (): { runId: string; projectId: string } | null => (g.__activeRun ? { runId: g.__activeRun.runId, projectId: g.__activeRun.projectId } : null);

/** Süreç grubuna sinyal gönderir. Geçersiz pid (-1, 0, 1) asla gruba çevrilmez. */
function killGroup(pid: number, sig: NodeJS.Signals) {
  if (!Number.isInteger(pid) || pid <= 1) return;
  try {
    process.kill(-pid, sig);
  } catch {
    // grup yok / bitmiş
  }
}

const graceMs = () => Number(process.env.STUDIO_KILL_GRACE_MS) || 3000;

/** systemd-run varsa komutu bellek sınırlı bir scope içine sarar (saf; argüman dizisi testlenir). */
export function wrapWithMemoryLimit(systemdRun: string, inv: Pick<Invocation, "command" | "args">, memoryMax: string): { command: string; args: string[] } {
  return { command: systemdRun, args: ["--user", "--scope", "-q", "-p", `MemoryMax=${memoryMax}`, "--", inv.command, ...inv.args] };
}

export function recoverInterruptedRuns(): number {
  const n = markInterrupted(g.__activeRun?.runId ?? null);
  try {
    for (const f of fs.readdirSync(runsDir())) {
      if (f.endsWith(".task.md") && f.slice(0, -8) !== g.__activeRun?.runId) fs.rmSync(path.join(runsDir(), f), { force: true });
    }
  } catch {
    // klasör henüz yok
  }
  return n;
}

/** Sunucu kapanırken: çalışan ajanın süreç grubunu hemen öldür (öksüz ajan kalmasın). */
export function killActiveRunNow(): void {
  const a = g.__activeRun;
  if (!a) return;
  killGroup(a.pid, "SIGKILL");
}

function note(fd: number, text: string) {
  try {
    fs.writeSync(fd, `\n[studio] ${text}\n`);
  } catch {
    // log kapanmış olabilir
  }
}

function terminate(a: Active, reason: NonNullable<Active["stopReason"]>, fd: number | null, message: string) {
  if (a.stopReason) return;
  a.stopReason = reason;
  if (fd !== null) note(fd, message);
  killGroup(a.pid, "SIGTERM");
  a.killTimer = setTimeout(() => killGroup(a.pid, "SIGKILL"), graceMs());
}

const fdOf = new WeakMap<Active, number>();

export function stopActiveRun(projectId: string, runId: string): void {
  const a = g.__activeRun;
  if (!a || a.runId !== runId || a.projectId !== projectId) throw new ApiError("Bu çalıştırma şu an çalışmıyor.", 409);
  terminate(a, "stopped", fdOf.get(a) ?? null, "Kullanıcı durdurdu.");
}

export async function startRun(projectId: string, userId: string): Promise<RunDto> {
  if (g.__activeRun || g.__runStarting) throw new ApiError("Başka bir kodlama çalıştırması sürüyor. Bitmesini bekleyin ya da durdurun.", 409);
  g.__runStarting = true;
  let taskFile: string | null = null;
  let fd: number | null = null;
  try {
    recoverInterruptedRuns();
    const db = getDb();
    const project = getProjectRow(projectId, userId);
    const ws = db.select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).get();
    if (!ws) throw new ApiError("Önce projenin çalışma klasörünü tanımlayın.", 400);
    const cwd = await validateWorkspacePath(ws.path);

    const cfg: AgentConfig = getAgentConfig(userId);
    const agentId = ws.agentId ?? cfg.defaultAgentId;
    const adapter: AgentAdapter | undefined = getAdapter(agentId);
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

    const latest = getLatestVersion(projectId);
    if (!latest) throw new ApiError("Kodlamak için önce projede bir sürüm olmalı.", 400);
    const lastCoded = ws.lastCodedVersionId
      ? db.select().from(schema.projectVersions).where(eq(schema.projectVersions.id, ws.lastCodedVersionId)).get()
      : undefined;
    const next = normalizeStructure(JSON.parse(latest.structureJson) as Structure, project.title);
    const prev = lastCoded ? (JSON.parse(lastCoded.structureJson) as Structure) : null;
    const task = buildTaskText(prev, next, project.title);
    if (task.empty) throw new ApiError("Son kodlanan sürümden bu yana planda değişiklik yok; kodlanacak iş yok.", 400);

    const head = await headCommit(cwd);
    if (!head) throw new ApiError("Depoda hiç commit yok. Geri alma güvenliği için önce en az bir commit atın.", 400);
    const dirty = await dirtyPaths(cwd);
    if (dirty.length > 0) {
      const shown = dirty.slice(0, 10).join(", ");
      throw new ApiError(`Çalışma klasöründe kaydedilmemiş değişiklikler var (${dirty.length} dosya): ${shown}${dirty.length > 10 ? ", …" : ""}. Önce commit edin ya da geri alın.`, 409);
    }

    // K-02b ön denetim: adres yanıt veriyor mu, model listede mi, araç çağrısı destekleniyor mu. Biri başarısızsa başlamaz.
    let profile: { baseUrl: string; modelName: string; apiKey: string } | null = null;
    if (profileRow) {
      profile = { baseUrl: profileRow.baseUrl, modelName: profileRow.modelName, apiKey: profileRow.apiKey };
      const pre = await preflightProfile(profile);
      if (!pre.ok) throw new ApiError(`Model bağlantısı ön denetimi başarısız ("${profileRow.label}"). ${preflightSummary(pre)}`, 400);
    }

    const runId = newId();
    const dir = runsDir();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const logPath = path.join(dir, `${runId}.log`);
    taskFile = path.join(dir, `${runId}.task.md`);
    fs.writeFileSync(taskFile, task.text, { mode: 0o600, flag: "wx" });
    fd = fs.openSync(logPath, "a", 0o600);

    // Ajanın sunmadığı izin düzeyi (ör. başka ajana geçilmiş) varsayılana düşer; asla daha geniş izne.
    const permission = adapter.permissionOptions.some((o) => o.id === cfg.permission) ? cfg.permission : "varsayilan";
    const inv = adapter.buildInvocation({ cwd, taskFile, command: det.path, permission, customArgs, allowedCommands: cfg.allowedCommands });
    const extraEnv: Record<string, string> = { ...(inv.env ?? {}) };
    const applied = profile && adapter.applyModelProfile ? adapter.applyModelProfile(profile) : null;
    if (applied) Object.assign(extraEnv, applied.env);
    let exec: { command: string; args: string[] } = { command: inv.command, args: [...inv.args, ...(applied?.args ?? [])] };
    if (cfg.memoryLimitEnabled) {
      const sd = await resolveCommand("systemd-run");
      if (sd) {
        exec = wrapWithMemoryLimit(sd, exec, cfg.memoryMax);
        for (const k of ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]) if (process.env[k]) extraEnv[k] = process.env[k]!;
      }
    }
    // Model bağlantısı seçiliyse ana bilgisayarın sağlayıcı anahtarları da aktarılmaz: çocukta yalnız o profilin anahtarı olur.
    const env = buildChildEnv(extraEnv, applied ? [] : adapter.envPassThrough);

    db.insert(schema.agentRuns)
      .values({
        id: runId,
        projectId,
        agentId,
        fromVersionId: lastCoded?.id ?? null,
        toVersionId: latest.id,
        status: "running",
        startedAt: now(),
        startCommit: head,
        logPath,
        cwd,
        taskNodeIdsJson: JSON.stringify(task.nodeIds),
      })
      .run();

    let child: ChildProcess;
    try {
      child = spawn(exec.command, exec.args, { shell: false, cwd, detached: true, env, stdio: [inv.stdin ? "pipe" : "ignore", "pipe", "pipe"] });
    } catch (e) {
      updateRun(runId, { status: "failed", endedAt: now(), errorMessage: `Süreç başlatılamadı: ${(e as Error).message}` });
      cleanupFiles(taskFile, fd);
      throw new ApiError(`Süreç başlatılamadı: ${(e as Error).message}`, 500);
    }
    const active: Active = { runId, projectId, child, pid: child.pid ?? -1, stopReason: null, killTimer: null };
    g.__activeRun = active;
    fdOf.set(active, fd);
    const logFd = fd;
    const tf = taskFile;
    taskFile = null;
    fd = null;
    supervise(active, { adapter, cfg, cwd, logFd, logPath, taskFile: tf, taskText: task.text, allowedIds: task.nodeIds, stdin: inv.stdin === "task" });
    return runDto(db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, runId)).get()!);
  } catch (err) {
    if (taskFile || fd !== null) cleanupFiles(taskFile, fd);
    throw err;
  } finally {
    g.__runStarting = false;
  }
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

interface SuperviseOpts {
  adapter: AgentAdapter;
  cfg: AgentConfig;
  cwd: string;
  logFd: number;
  logPath: string;
  taskFile: string;
  taskText: string;
  allowedIds: string[];
  stdin: boolean;
}

function supervise(a: Active, o: SuperviseOpts) {
  const { child } = a;
  const maxBytes = o.cfg.maxLogMb * 1024 * 1024;
  let written = 0;
  let spawnError: string | null = null;
  let finished = false;

  const append = (d: Buffer) => {
    if (a.stopReason === "output-limit") return;
    try {
      fs.writeSync(o.logFd, d);
    } catch {
      // disk dolu vb.: çalıştırma sürer, log durur
    }
    written += d.length;
    if (written > maxBytes) terminate(a, "output-limit", o.logFd, `Çıktı boyutu sınırı (${o.cfg.maxLogMb} MB) aşıldı; çalıştırma durduruluyor.`);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  if (o.stdin && child.stdin) {
    child.stdin.on("error", () => {
      // süreç stdin'i okumadan çıkarsa EPIPE olur; önemsiz
    });
    child.stdin.end(o.taskText);
  }
  const timer = setTimeout(
    () => terminate(a, "timeout", o.logFd, `Süre sınırı (${o.cfg.timeoutSeconds} sn) doldu; çalıştırma durduruluyor.`),
    o.cfg.timeoutSeconds * 1000
  );

  child.on("error", (e) => {
    spawnError = `Süreç başlatılamadı: ${e.message}`;
  });
  // Lider çıkınca artakalan torun süreçleri de bitir (grup kimliği lider çıkınca geçerli kalır).
  child.on("exit", () => {
    killGroup(a.pid, "SIGKILL");
  });
  const finalize = async (code: number | null, signal: NodeJS.Signals | null) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (a.killTimer) clearTimeout(a.killTimer);
    let endCommit: string | null = null;
    try {
      endCommit = await headCommit(o.cwd);
    } catch {
      // git yok/bozuk
    }
    let reported = { found: false, done: [] as string[], notes: "" };
    try {
      const lines = await readTailLines(o.logPath);
      const plain = lines
        .map((l) => {
          const ev = o.adapter.parseLine?.(l) ?? null;
          return ev ? ev.text : l;
        })
        .join("\n");
      reported = parseResultBlock(plain, o.allowedIds);
    } catch {
      // okunamadı: boş liste
    }
    let status: RunStatus;
    let message: string | null = null;
    if (spawnError) {
      status = "failed";
      message = spawnError;
    } else if (a.stopReason === "stopped") status = "stopped";
    else if (a.stopReason === "timeout") {
      status = "timeout";
      message = `Süre sınırı (${o.cfg.timeoutSeconds} sn) aşıldı.`;
    } else if (a.stopReason === "output-limit") {
      status = "stopped";
      message = `Çıktı boyutu sınırı (${o.cfg.maxLogMb} MB) aşıldı.`;
    } else if (code === 0) status = "done";
    else {
      status = "failed";
      message = code === null ? `Süreç ${signal ?? "sinyal"} ile sonlandı.` : `Çıkış kodu ${code}.`;
    }
    cleanupFiles(o.taskFile, o.logFd);
    updateRun(a.runId, {
      status,
      endedAt: now(),
      endCommit,
      exitCode: code,
      errorMessage: message,
      reportedDoneJson: JSON.stringify(reported.done),
      reportedNotes: reported.notes,
    });
    if (g.__activeRun === a) g.__activeRun = null;
  };
  child.on("close", (code, signal) => void finalize(code, signal));
  // 'error' olayından sonra 'close' gelmeyebilir (spawn başarısız)
  child.on("error", () => setTimeout(() => void finalize(null, null), 50));
}
