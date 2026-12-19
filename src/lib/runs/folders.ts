import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ApiError } from "../api-utils";
import { runGit } from "./git";

/**
 * Kodla klasör adımı yardımcıları: klasör gezgini (yalnız ev dizini içinde, yalnız klasör adları), yeni klasör,
 * klasörü git deposu yapma ve "otomatik" klasör. Çalışma klasörü olarak kabul kuralları yine validateWorkspacePath'tedir.
 */
const bad = (msg: string) => new ApiError(msg, 400);
const within = (p: string, base: string) => p === base || p.startsWith(base.endsWith(path.sep) ? base : base + path.sep);

const homeDir = async () => fs.promises.realpath(os.homedir());

async function existingDir(raw: string): Promise<string> {
  if (!path.isAbsolute(raw) || raw.includes("\0")) throw bad("Klasör yolu mutlak olmalı (/ ile başlamalı).");
  let p: string;
  try {
    p = await fs.promises.realpath(raw);
  } catch {
    throw bad(`Klasör bulunamadı: ${raw}`);
  }
  if (!(await fs.promises.stat(p)).isDirectory()) throw bad("Bu yol bir klasör değil.");
  if (!within(p, await homeDir())) throw bad("Yalnız ev dizinin içindeki klasörler gösterilir.");
  return p;
}

export interface BrowseResult {
  path: string;
  /** Üst klasör; ev dizinindeyken null (daha yukarı çıkılmaz). */
  parent: string | null;
  isGit: boolean;
  dirs: { name: string; git: boolean }[];
}

/** `input` boşsa Documents (yoksa ev dizini). Gizli klasörler (nokta ile başlayan) listelenmez. */
export async function browseDirs(input?: string): Promise<BrowseResult> {
  const home = await homeDir();
  let start = input?.trim();
  if (!start) {
    const docs = path.join(home, "Documents");
    start = fs.existsSync(docs) ? docs : home;
  }
  const p = await existingDir(start);
  const entries = await fs.promises.readdir(p, { withFileTypes: true });
  const dirs = entries
    .filter((e) => !e.name.startsWith(".") && (e.isDirectory() || (e.isSymbolicLink() && isDirSync(path.join(p, e.name)))))
    .map((e) => ({ name: e.name, git: fs.existsSync(path.join(p, e.name, ".git")) }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"))
    .slice(0, 500);
  return { path: p, parent: p === home ? null : path.dirname(p), isGit: fs.existsSync(path.join(p, ".git")), dirs };
}

function isDirSync(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Mevcut bir klasörün altında yeni klasör açar. Ad yol ayracı ya da nokta ile başlayamaz. */
export async function makeFolder(parent: string, name: string): Promise<string> {
  const n = name.trim();
  if (!n || n.length > 80 || /[\\/\0]/.test(n) || n.startsWith(".")) throw bad("Klasör adı geçersiz (boş, 80 karakterden uzun, / içeren ya da nokta ile başlayan olamaz).");
  const base = await existingDir(parent);
  const target = path.join(base, n);
  try {
    await fs.promises.mkdir(target);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw bad(`Bu adda bir klasör zaten var: ${n}`);
    throw bad(`Klasör açılamadı: ${(e as Error).message}`);
  }
  return fs.promises.realpath(target);
}

/** Klasörü git deposu yapar: .git yoksa `git init`; hiç kayıt yoksa boş bir ilk kayıt atar (Kodla bunu ister). */
export async function initRepo(dir: string): Promise<string> {
  const p = await existingDir(dir);
  const home = await homeDir();
  if (p === home) throw bad("Ev dizini git deposu yapılamaz; bir proje klasörü seç.");
  if (!fs.existsSync(path.join(p, ".git"))) {
    const r = await runGit(p, ["init", "-q", "-b", "main"]);
    if (r.code !== 0) throw bad(`git init başarısız: ${r.stderr.trim().slice(0, 200)}`);
  }
  if ((await runGit(p, ["rev-parse", "--verify", "HEAD"])).code !== 0) {
    const r = await runGit(p, ["-c", "user.name=Proje Evrim", "-c", "user.email=proje-evrim@localhost", "commit", "-q", "--allow-empty", "-m", "Boş başlangıç (Proje Evrim Kodla için)"]);
    if (r.code !== 0) throw bad(`İlk kayıt atılamadı: ${r.stderr.trim().slice(0, 200)}`);
  }
  return p;
}

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
export const folderSlug = (title: string) => {
  const s = title.replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => TR[c]).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  return s || "proje";
};

/** Proje başlığından `~/Documents/<Ad>` klasörünü açar (varsa Ad_2, Ad_3…), git deposu yapar ve yolunu döndürür. */
export async function autoFolder(title: string): Promise<string> {
  const home = await homeDir();
  const docs = path.join(home, "Documents");
  await fs.promises.mkdir(docs, { recursive: true });
  const slug = folderSlug(title);
  for (let i = 1; i <= 99; i++) {
    const created = await makeFolder(docs, i === 1 ? slug : `${slug}_${i}`).catch((e: ApiError) => (/zaten var/.test(e.message) ? null : Promise.reject(e)));
    if (created) return initRepo(created);
  }
  throw bad("Uygun bir klasör adı bulunamadı.");
}
