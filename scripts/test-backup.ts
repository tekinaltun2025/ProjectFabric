/** G-04: yedek tek başına açılır, sayılar aynı, kaynak değişmez, eski yedekler silinir, klasör 700. */
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBackup } from "./backup";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-backup-"));
const sample = path.join(process.cwd(), ".devdata", "ornek-gercek-veri.db");
assert.ok(fs.existsSync(sample), ".devdata/ornek-gercek-veri.db yok");
const src = path.join(tmp, "kaynak.db");
fs.copyFileSync(sample, src); // örnek dosyaya dokunma, kopyada çalış
const dir = path.join(tmp, "yedekler");

const count = (f: string, t: string) => {
  const d = new Database(f, { readonly: true });
  const c = (d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;
  d.close();
  return c;
};
const hash = (f: string) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

(async () => {
  // Eski yedekler: biri 20 gün, biri 3 gün önce; yabancı dosya silinmemeli.
  fs.mkdirSync(dir, { mode: 0o755 });
  const now = new Date(2026, 11, 10, 12, 0, 0);
  fs.writeFileSync(path.join(dir, "studio-20261120-120000.db"), "eski");
  fs.writeFileSync(path.join(dir, "studio-20261207-120000.db"), "yeni");
  fs.writeFileSync(path.join(dir, "notlarim.txt"), "dokunma");

  const before = hash(src);
  const r = await runBackup({ src, dir, keepDays: 14, now });

  assert.equal(path.basename(r.file), "studio-20261210-120000.db");
  assert.equal(count(r.file, "projects"), count(src, "projects"));
  assert.equal(count(r.file, "project_versions"), count(src, "project_versions"));
  assert.equal(count(r.file, "projects"), 3);
  assert.equal(count(r.file, "project_versions"), 31);
  assert.equal(hash(src), before, "kaynak veritabanı değişmemeli");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => !f.endsWith(".db") && f !== "notlarim.txt"), [], "yan dosya (-wal/-shm/.partial) kalmamalı");
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700, "klasör izni 700");
  assert.deepEqual(r.pruned, ["studio-20261120-120000.db"]);
  assert.ok(fs.existsSync(path.join(dir, "studio-20261207-120000.db")));
  assert.ok(fs.existsSync(path.join(dir, "notlarim.txt")));
  console.log("PASS: yedek açılır, 3 proje / 31 sürüm, kaynak aynı, eski yedek silindi, klasör 700");

  // WAL içindeki veri de yedeğe girmeli: açık bağlantıyla yaz, checkpoint yapma.
  const live = new Database(src);
  live.pragma("journal_mode = WAL");
  live.pragma("wal_autocheckpoint = 0");
  live.prepare("INSERT INTO projects (id,user_id,title,description,created_at,updated_at,current_version_number) VALUES ('wal-test','local','W','',1,1,0)").run();
  const r2 = await runBackup({ src, dir, keepDays: 14, now: new Date(2026, 11, 10, 12, 0, 1) });
  assert.equal(count(r2.file, "projects"), 4, "WAL'daki satır yedekte olmalı");
  live.close();
  console.log("PASS: WAL içindeki veri yedekte");

  // CLI: ortam değişkenleriyle hedef klasör ve saklama süresi.
  const dir2 = path.join(tmp, "cli-yedek");
  const cli = spawnSync(process.execPath, [path.join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), path.join(__dirname, "backup.ts")], {
    env: { ...process.env, STUDIO_DB_PATH: src, STUDIO_BACKUP_DIR: dir2, STUDIO_BACKUP_KEEP_DAYS: "3" },
    encoding: "utf8",
  });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(fs.readdirSync(dir2).length, 1);
  console.log("PASS: CLI ortam değişkenleriyle çalışır:", cli.stdout.trim().replace(tmp, "<tmp>"));

  // Var olmayan kaynak: hata, dosya bırakmaz.
  await assert.rejects(runBackup({ src: path.join(tmp, "yok.db"), dir: path.join(tmp, "x"), keepDays: 1 }));
  fs.rmSync(tmp, { recursive: true, force: true });
})();
