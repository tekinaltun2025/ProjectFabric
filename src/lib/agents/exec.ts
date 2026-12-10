import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { DetectResult } from "./types";

/** Ajan sürecine verilen ortam: yalnız izinli liste. process.env olduğu gibi AKTARILMAZ. */
const ENV_ALLOW = ["PATH", "HOME", "USER", "LANG", "TERM", "TMPDIR"];

export function buildChildEnv(extra: Record<string, string> = {}, passThrough: string[] = []): NodeJS.ProcessEnv {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && (ENV_ALLOW.includes(k) || k.startsWith("LC_"))) env[k] = v;
  }
  for (const k of passThrough) {
    const v = process.env[k];
    if (v) env[k] = v;
  }
  return { ...env, ...extra } as NodeJS.ProcessEnv;
}

/**
 * Komutu çözer. Mutlak yol: çalıştırılabilir bir dosya olmalı. Çıplak ad (eğik çizgi yok): PATH'te aranır.
 * Göreli yol (./x, a/b) kabul edilmez. Bulunamazsa null.
 */
export async function resolveCommand(cmd: string): Promise<string | null> {
  if (!cmd || cmd.includes("\0")) return null;
  const ok = async (p: string) => {
    try {
      if (!(await fs.promises.stat(p)).isFile()) return false;
      await fs.promises.access(p, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (path.isAbsolute(cmd)) return (await ok(cmd)) ? cmd : null;
  if (cmd.includes("/")) return null;
  for (const dir of (process.env.PATH ?? "").split(":")) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const full = path.join(dir, cmd);
    if (await ok(full)) return full;
  }
  return null;
}

/** `<komut> --version`: kabuksuz, kısa süre sınırlı, ilk satır. Hata ise sürüm bilinmez. */
export function readVersion(command: string, timeoutMs = 8000): Promise<string | undefined> {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = (v?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    let child;
    try {
      child = spawn(command, ["--version"], { shell: false, env: buildChildEnv(), stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return resolve(undefined);
    }
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(undefined);
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      if (out.length < 4096) out += d;
    });
    child.on("error", () => finish(undefined));
    child.on("close", () => finish(out.split("\n").map((l) => l.trim()).find(Boolean)));
  });
}

/** Standart bağdaştırıcılar için detect(): çıplak ad ya da elle girilen tam yol. */
export async function detectStandard(defaultCommand: string, installHint: string, override?: string): Promise<DetectResult> {
  const found = await resolveCommand(override || defaultCommand);
  if (!found) {
    const hint = override
      ? `Girilen yol çalıştırılabilir bir dosya değil: ${override}`
      : `'${defaultCommand}' PATH içinde bulunamadı. ${installHint} Başka bir yere kuruluysa tam yolunu girin.`;
    return { installed: false, hint };
  }
  return { installed: true, path: found, version: await readVersion(found) };
}

/**
 * "Özel komut" argüman dizgisini diziye böler (kabuk YOK, hiçbir genişletme yok):
 * - Boşluk ve sekme ayırır.
 * - 'tek tırnak': içi olduğu gibi (kaçış yok).
 * - "çift tırnak": içinde \" ve \\ kaçışı geçerli; başka ters eğik çizgi düz karakterdir.
 * - Tırnak dışında ters eğik çizgi sonraki karakteri düz karaktere çevirir.
 * - Kapanmamış tırnak hata verir. ; $ ( ) | gibi karakterler yalnız düz metindir.
 */
export function splitArgs(input: string): string[] {
  const out: string[] = [];
  let cur = "";
  let has = false;
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    if (c === " " || c === "\t" || c === "\n") {
      if (has) out.push(cur);
      cur = "";
      has = false;
      i++;
    } else if (c === "'") {
      const end = input.indexOf("'", i + 1);
      if (end < 0) throw new Error("Kapanmamış tek tırnak.");
      cur += input.slice(i + 1, end);
      has = true;
      i = end + 1;
    } else if (c === '"') {
      i++;
      has = true;
      for (;;) {
        if (i >= input.length) throw new Error("Kapanmamış çift tırnak.");
        const d = input[i];
        if (d === '"') { i++; break; }
        if (d === "\\" && (input[i + 1] === '"' || input[i + 1] === "\\")) { cur += input[i + 1]; i += 2; continue; }
        cur += d;
        i++;
      }
    } else if (c === "\\" && i + 1 < input.length) {
      cur += input[i + 1];
      has = true;
      i += 2;
    } else {
      cur += c;
      has = true;
      i++;
    }
  }
  if (has) out.push(cur);
  return out;
}
