/**
 * Veritabanı yedeği: npm run db:backup
 * better-sqlite3'ün çevrimiçi yedekleme işleviyle tek dosyalık, tutarlı kopya üretir.
 * Ortam değişkenleri:
 *   STUDIO_DB_PATH          kaynak veritabanı (varsayılan data/studio.db)
 *   STUDIO_BACKUP_DIR       hedef klasör (varsayılan ~/.proje-evrim/backups)
 *   STUDIO_BACKUP_KEEP_DAYS saklama süresi, gün (varsayılan 14)
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NAME_RE = /^studio-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.db$/;
const pad = (n: number) => String(n).padStart(2, "0");

export interface BackupOptions {
  src: string;
  dir: string;
  keepDays: number;
  now?: Date;
}

export async function runBackup(o: BackupOptions): Promise<{ file: string; pruned: string[]; projects: number; versions: number }> {
  const now = o.now ?? new Date();
  if (!fs.existsSync(o.src)) throw new Error(`Kaynak veritabanı yok: ${o.src}`);
  fs.mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(o.dir, 0o700);

  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const file = path.join(o.dir, `studio-${stamp}.db`);
  const partial = `${file}.partial`;

  // Kaynak salt-okunur açılır: yedekleme canlı veritabanına yazmaz.
  const src = new Database(o.src, { readonly: true, fileMustExist: true });
  try {
    await src.backup(partial);
  } finally {
    src.close();
  }
  fs.chmodSync(partial, 0o600);

  // Yedek tek başına açılabilmeli ve sağlam olmalı; ancak o zaman yerine konur.
  // Rollback günlüğü kipine çevrilir: yedek yan dosya (-wal/-shm) bırakmayan tek dosya olur.
  const chk = new Database(partial);
  chk.pragma("journal_mode = DELETE");
  let projects = 0;
  let versions = 0;
  try {
    const integrity = chk.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`Yedek bütünlük denetimini geçemedi: ${integrity}`);
    projects = (chk.prepare("SELECT COUNT(*) c FROM projects").get() as { c: number }).c;
    versions = (chk.prepare("SELECT COUNT(*) c FROM project_versions").get() as { c: number }).c;
  } catch (e) {
    chk.close();
    fs.rmSync(partial, { force: true });
    throw e;
  }
  chk.close();
  fs.renameSync(partial, file);

  // Eski yedekleri sil: yalnız bu betiğin adlandırdığı dosyalar, adındaki tarihe göre.
  const cutoff = now.getTime() - o.keepDays * 86_400_000;
  const pruned: string[] = [];
  for (const f of fs.readdirSync(o.dir)) {
    const m = NAME_RE.exec(f);
    if (!m || path.join(o.dir, f) === file) continue;
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    if (t < cutoff) {
      fs.rmSync(path.join(o.dir, f));
      pruned.push(f);
    }
  }
  return { file, pruned, projects, versions };
}

if (require.main === module) {
  const keepDays = Number(process.env.STUDIO_BACKUP_KEEP_DAYS ?? 14);
  if (!Number.isFinite(keepDays) || keepDays < 1) {
    console.error("STUDIO_BACKUP_KEEP_DAYS en az 1 olmalı.");
    process.exit(1);
  }
  runBackup({
    src: process.env.STUDIO_DB_PATH || path.join(process.cwd(), "data", "studio.db"),
    dir: process.env.STUDIO_BACKUP_DIR || path.join(os.homedir(), ".proje-evrim", "backups"),
    keepDays,
  })
    .then((r) => {
      console.log(`Yedek alındı: ${r.file} (${r.projects} proje, ${r.versions} sürüm)`);
      if (r.pruned.length) console.log(`Silinen eski yedekler: ${r.pruned.length}`);
    })
    .catch((e) => {
      console.error("Yedekleme başarısız:", e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
