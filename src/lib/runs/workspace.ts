import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ApiError } from "../api-utils";
import { repoToplevel } from "./git";
import { runsDir } from "./paths";

/**
 * K-01 çalışma klasörü doğrulaması. Her şey realpath SONRASI denetlenir (sembolik bağ kaçağı olmaz).
 * Geçerliyse gerçek (çözülmüş) yolu döndürür; değilse anlaşılır Türkçe iletiyle 400 verir.
 */

const bad = (msg: string) => new ApiError(msg, 400);
const within = (p: string, base: string) => p === base || p.startsWith(base.endsWith(path.sep) ? base : base + path.sep);

const real = async (p: string): Promise<string> => {
  try {
    return await fs.promises.realpath(p);
  } catch {
    return path.resolve(p);
  }
};

/** Alt klasörleriyle birlikte yasak sistem dizinleri. */
const SYSTEM_TREES = ["/etc", "/usr", "/var", "/proc", "/sys", "/dev", "/boot", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/root", "/run", "/snap"];

/** `allowNonGit`: yalnız git denetimi atlanır (klasörü git deposu yapmadan önce yol kurallarını sınamak için). */
export async function validateWorkspacePath(input: unknown, opts: { allowNonGit?: boolean } = {}): Promise<string> {
  if (typeof input !== "string" || input.trim() === "" || input.includes("\0")) throw bad("Klasör yolu boş olamaz.");
  const raw = input.trim();
  if (!path.isAbsolute(raw)) throw bad("Klasör yolu mutlak olmalı (/ ile başlamalı).");
  let p: string;
  try {
    p = await fs.promises.realpath(raw);
  } catch {
    throw bad(`Klasör bulunamadı: ${raw}`);
  }
  if (!(await fs.promises.stat(p)).isDirectory()) throw bad("Bu yol bir klasör değil.");

  if (p === "/") throw bad("Kök dizin (/) çalışma klasörü olamaz.");
  const home = await real(os.homedir());
  if (within(home, p)) throw bad("Ev dizini (ya da onun üst klasörü) çalışma klasörü olamaz; proje klasörünü seçin.");
  if (within(p, home)) {
    const first = path.relative(home, p).split(path.sep)[0];
    if (first.startsWith(".")) throw bad(`Ev dizinindeki gizli klasörler (${path.join(home, first)}) çalışma klasörü olamaz.`);
  }
  for (const sys of SYSTEM_TREES) {
    if (within(p, await real(sys))) throw bad(`Sistem klasörü (${sys}) çalışma klasörü olamaz.`);
  }
  if (p === (await real("/tmp"))) throw bad("/tmp kökü çalışma klasörü olamaz; altında ayrı bir proje klasörü kullanın.");
  const app = await real(process.cwd());
  if (within(app, p) || within(p, app)) throw bad("Uygulamanın kendi klasörü (ya da onun üstü/altı) çalışma klasörü olamaz.");
  const runs = await real(runsDir());
  if (within(runs, p) || within(p, runs)) throw bad("Çalıştırma kayıtları klasörüyle çakışan yol seçilemez.");

  if (opts.allowNonGit && !fs.existsSync(path.join(p, ".git"))) return p;
  if (!fs.existsSync(path.join(p, ".git"))) throw bad("Bu klasör bir git deposu değil (içinde .git yok). Önce `git init` yapın.");
  const top = await repoToplevel(p);
  if (top !== p) throw bad("Klasör bir git deposunun kökü olmalı (alt klasör olamaz).");
  return p;
}
