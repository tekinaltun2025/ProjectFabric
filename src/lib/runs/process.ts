import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { resolveCommand } from "../agents/exec";

/**
 * Ortak süreç yönetimi: kod ajanı (runner.ts) ve uygulamanın çalıştırdığı test komutu (tests.ts) AYNI kodu kullanır.
 * shell:false, ayrı süreç grubu (detached), süre sınırı, çıktı boyutu sınırı, durdurmada grubun tamamı (SIGTERM, sonra SIGKILL),
 * isteğe bağlı systemd-run bellek sarmalı. Çağıran ortamı (temiz, izinli liste) kendisi kurar.
 */

export type StopReason = "stopped" | "timeout" | "output-limit";

/** Süreç grubuna sinyal gönderir. Geçersiz pid (-1, 0, 1) asla gruba çevrilmez. */
export function killGroup(pid: number, sig: NodeJS.Signals): void {
  if (!Number.isInteger(pid) || pid <= 1) return;
  try {
    process.kill(-pid, sig);
  } catch {
    // grup yok / bitmiş
  }
}

export const graceMs = () => Number(process.env.STUDIO_KILL_GRACE_MS) || 3000;

/** systemd-run varsa komutu bellek sınırlı bir scope içine sarar (saf; argüman dizisi testlenir). */
export function wrapWithMemoryLimit(systemdRun: string, inv: { command: string; args: string[] }, memoryMax: string): { command: string; args: string[] } {
  return { command: systemdRun, args: ["--user", "--scope", "-q", "-p", `MemoryMax=${memoryMax}`, "--", inv.command, ...inv.args] };
}

/**
 * Ayar açıksa ve systemd-run bulunursa komutu bellek sarmalına alır; sarmal için gereken oturum değişkenlerini `extraEnv`'e ekler.
 * systemd-run yoksa komut olduğu gibi döner (sessizce sınırsız çalışır; ajan ve test için aynı davranış).
 */
export async function memoryWrap(exec: { command: string; args: string[] }, enabled: boolean, memoryMax: string, extraEnv: Record<string, string>): Promise<{ command: string; args: string[] }> {
  if (!enabled) return exec;
  const sd = await resolveCommand("systemd-run");
  if (!sd) return exec;
  for (const k of ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]) if (process.env[k]) extraEnv[k] = process.env[k]!;
  return wrapWithMemoryLimit(sd, exec, memoryMax);
}

/** Log dosyasına [studio] notu düşer. */
export function note(fd: number, text: string): void {
  try {
    fs.writeSync(fd, `\n[studio] ${text}\n`);
  } catch {
    // log kapanmış olabilir
  }
}

export interface ProcOutcome {
  code: number | null;
  signal: NodeJS.Signals | null;
  stopReason: StopReason | null;
  spawnError: string | null;
}

export interface SupervisedProc {
  pid: number;
  stop(reason: StopReason, message: string): void;
  stopReason(): StopReason | null;
}

export interface LaunchOpts {
  exec: { command: string; args: string[] };
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Verilirse sürecin stdin'ine yazılıp kapatılır; verilmezse stdin kapalı (ignore). */
  stdinText?: string;
  logFd: number;
  maxBytes: number;
  maxMbLabel: number;
  timeoutSeconds: number;
  /** Çıktı log'a düşen her parçadan sonra (isteğe bağlı). */
  onEnd: (r: ProcOutcome) => void | Promise<void>;
}

/**
 * Süreci başlatır ve gözetler. `onEnd` tam bir kez çağrılır. `spawn` eşzamanlı hata fırlatırsa bu işlev de fırlatır
 * (çağıran temizliği yapar). Çıktı (stdout+stderr) `logFd`'ye yazılır; sınır aşılırsa süreç durdurulur.
 */
export function launchSupervised(o: LaunchOpts): SupervisedProc {
  const child: ChildProcess = spawn(o.exec.command, o.exec.args, {
    shell: false,
    cwd: o.cwd,
    detached: true,
    env: o.env,
    stdio: [o.stdinText !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
  });
  const pid = child.pid ?? -1;
  let stopReason: StopReason | null = null;
  let killTimer: NodeJS.Timeout | null = null;
  let written = 0;
  let spawnError: string | null = null;
  let finished = false;

  const stop = (reason: StopReason, message: string) => {
    if (stopReason) return;
    stopReason = reason;
    note(o.logFd, message);
    killGroup(pid, "SIGTERM");
    killTimer = setTimeout(() => killGroup(pid, "SIGKILL"), graceMs());
  };

  const append = (d: Buffer) => {
    if (stopReason === "output-limit") return;
    try {
      fs.writeSync(o.logFd, d);
    } catch {
      // disk dolu vb.: süreç sürer, log durur
    }
    written += d.length;
    if (written > o.maxBytes) stop("output-limit", `Çıktı boyutu sınırı (${o.maxMbLabel} MB) aşıldı; çalıştırma durduruluyor.`);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  if (o.stdinText !== undefined && child.stdin) {
    child.stdin.on("error", () => {
      // süreç stdin'i okumadan çıkarsa EPIPE olur; önemsiz
    });
    child.stdin.end(o.stdinText);
  }
  const timer = setTimeout(() => stop("timeout", `Süre sınırı (${o.timeoutSeconds} sn) doldu; çalıştırma durduruluyor.`), o.timeoutSeconds * 1000);

  child.on("error", (e) => {
    spawnError = `Süreç başlatılamadı: ${e.message}`;
  });
  // Lider çıkınca artakalan torun süreçleri de bitir (grup kimliği lider çıkınca geçerli kalır).
  child.on("exit", () => killGroup(pid, "SIGKILL"));
  const finalize = (code: number | null, signal: NodeJS.Signals | null) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (killTimer) clearTimeout(killTimer);
    void o.onEnd({ code, signal, stopReason, spawnError });
  };
  child.on("close", (code, signal) => finalize(code, signal));
  // 'error' olayından sonra 'close' gelmeyebilir (spawn başarısız)
  child.on("error", () => setTimeout(() => finalize(null, null), 50));

  return { pid, stop, stopReason: () => stopReason };
}
