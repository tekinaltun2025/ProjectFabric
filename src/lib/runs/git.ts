import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buildChildEnv } from "../agents/exec";

/**
 * K-03 git güvenlik ağı. Tüm çağrılar spawn("git", [...], { cwd }) ile, kabuksuz.
 * Depodaki kanca (hook) ve fsmonitor ayarları çalıştırılmaz.
 */

const SAFE_PREFIX = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.quotepath=false"];
const SHA_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const MAX_OUT = 2 * 1024 * 1024;

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

export function runGit(cwd: string, args: string[], timeoutMs = 60_000): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...SAFE_PREFIX, ...args], {
      cwd,
      shell: false,
      env: buildChildEnv({ GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat", LC_ALL: "C" }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let truncated = false;
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d: Buffer) => {
      if (stdout.length < MAX_OUT) stdout += d.toString("utf8");
      else truncated = true;
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 64 * 1024) stderr += d.toString("utf8");
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, truncated });
    });
  });
}

async function gitOk(cwd: string, args: string[]): Promise<string> {
  const r = await runGit(cwd, args);
  if (r.code !== 0) throw new Error(`git ${args[0]} başarısız: ${r.stderr.trim().slice(0, 300)}`);
  return r.stdout;
}

/** Depo kökü (realpath) ya da null (depo değil). */
export async function repoToplevel(cwd: string): Promise<string | null> {
  const r = await runGit(cwd, ["rev-parse", "--show-toplevel"]);
  if (r.code !== 0) return null;
  try {
    return await fs.promises.realpath(r.stdout.trim());
  } catch {
    return null;
  }
}

/** Değişik (izlenen) ve izlenmeyen dosyaların yolları; yok sayılanlar (.gitignore) dahil değil. */
export async function dirtyPaths(cwd: string): Promise<string[]> {
  const out = await gitOk(cwd, ["status", "--porcelain", "-z"]);
  const parts = out.split("\0").filter(Boolean);
  const paths: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    paths.push(entry.slice(3));
    if (entry[0] === "R" || entry[0] === "C" || entry[1] === "R" || entry[1] === "C") i++; // eski yol ayrı girdi
  }
  return paths;
}

/** HEAD commit'i; depoda hiç commit yoksa null. */
export async function headCommit(cwd: string): Promise<string | null> {
  const r = await runGit(cwd, ["rev-parse", "--verify", "-q", "HEAD"]);
  const sha = r.stdout.trim();
  return r.code === 0 && SHA_RE.test(sha) ? sha : null;
}

export async function isAncestorOfHead(cwd: string, sha: string): Promise<boolean> {
  if (!SHA_RE.test(sha)) return false;
  return (await runGit(cwd, ["merge-base", "--is-ancestor", sha, "HEAD"])).code === 0;
}

/** Çalışma klasörünü commit'e döndürür: reset --hard + clean -fd (yok sayılan dosyalara dokunmaz; -x yok). */
export async function resetToCommit(cwd: string, sha: string): Promise<void> {
  if (!SHA_RE.test(sha)) throw new Error("Geçersiz commit kimliği.");
  await gitOk(cwd, ["reset", "--hard", sha]);
  await gitOk(cwd, ["clean", "-fd"]);
}

export interface ChangedFile {
  path: string;
  /** A eklendi, M değişti, D silindi, ? izlenmeyen (yeni) */
  status: "A" | "M" | "D" | "?";
  added: number | null;
  deleted: number | null;
  binary: boolean;
}

async function untrackedPaths(cwd: string): Promise<string[]> {
  return (await gitOk(cwd, ["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
}

async function countLines(file: string): Promise<{ lines: number; binary: boolean }> {
  try {
    const st = await fs.promises.lstat(file);
    if (!st.isFile()) return { lines: 0, binary: true };
    if (st.size > 2 * 1024 * 1024) return { lines: 0, binary: true };
    const buf = await fs.promises.readFile(file);
    if (buf.includes(0)) return { lines: 0, binary: true };
    let n = 0;
    for (const b of buf) if (b === 10) n++;
    if (buf.length > 0 && buf[buf.length - 1] !== 10) n++;
    return { lines: n, binary: false };
  } catch {
    return { lines: 0, binary: true };
  }
}

/** Başlangıç commit'inden bu yana değişen dosyalar (commit edilenler, düzenlenenler ve izlenmeyenler). */
export async function changedFiles(cwd: string, start: string): Promise<ChangedFile[]> {
  if (!SHA_RE.test(start)) throw new Error("Geçersiz commit kimliği.");
  const status = new Map<string, "A" | "M" | "D">();
  const ns = (await gitOk(cwd, ["diff", "--name-status", "-z", "--no-renames", start])).split("\0").filter(Boolean);
  for (let i = 0; i + 1 < ns.length; i += 2) status.set(ns[i + 1], (ns[i][0] === "A" ? "A" : ns[i][0] === "D" ? "D" : "M"));
  const files: ChangedFile[] = [];
  const num = (await gitOk(cwd, ["diff", "--numstat", "-z", "--no-renames", start])).split("\0").filter(Boolean);
  for (const e of num) {
    const m = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(e);
    if (!m) continue;
    const bin = m[1] === "-";
    files.push({ path: m[3], status: status.get(m[3]) ?? "M", added: bin ? null : Number(m[1]), deleted: bin ? null : Number(m[2]), binary: bin });
  }
  for (const p of await untrackedPaths(cwd)) {
    const c = await countLines(path.join(cwd, p));
    files.push({ path: p, status: "?", added: c.binary ? null : c.lines, deleted: c.binary ? null : 0, binary: c.binary });
  }
  return files;
}

/** Yolu depo kökü içinde doğrular (sembolik bağ dahil); içindeyse göreli yolu döndürür. */
export async function safeRepoRelative(root: string, userPath: string): Promise<string> {
  if (!userPath || userPath.includes("\0") || path.isAbsolute(userPath)) throw new Error("Geçersiz dosya yolu.");
  const abs = path.resolve(root, userPath);
  const inside = (p: string, base: string) => p === base || p.startsWith(base + path.sep);
  if (!inside(abs, root) || abs === root) throw new Error("Dosya yolu depo dışında.");
  let real: string;
  try {
    real = await fs.promises.realpath(abs);
  } catch {
    // silinmiş dosya: üst klasörün gerçek yolu denetlenir
    try {
      real = path.join(await fs.promises.realpath(path.dirname(abs)), path.basename(abs));
    } catch {
      throw new Error("Dosya yolu geçersiz.");
    }
  }
  if (!inside(real, root) || real === root) throw new Error("Dosya yolu depo dışında.");
  return path.relative(root, abs).split(path.sep).join("/");
}

/** Tek dosyanın başlangıç commit'ine göre farkı (salt-okunur metin). */
export async function fileDiff(cwd: string, start: string, rel: string): Promise<{ diff: string; truncated: boolean }> {
  if (!SHA_RE.test(start)) throw new Error("Geçersiz commit kimliği.");
  const untracked = (await untrackedPaths(cwd)).includes(rel);
  const r = untracked
    ? await runGit(cwd, ["diff", "--no-index", "--no-color", "--", "/dev/null", rel])
    : await runGit(cwd, ["diff", "--no-color", start, "--", rel]);
  if (r.code > 1) throw new Error(`git diff başarısız: ${r.stderr.trim().slice(0, 300)}`);
  return { diff: r.stdout, truncated: r.truncated };
}
