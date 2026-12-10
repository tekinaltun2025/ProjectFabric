/**
 * Tüm testleri sırayla koşar: npm test
 * Her test dosyası (scripts/test-*.ts) ayrı süreçte, kendi geçici veritabanıyla çalışır;
 * böylece hiçbiri data/studio.db dosyasına dokunmaz.
 * Belirli testleri koşmak için: npm test -- db-path backup
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mkTmp } from "./tmp";

const dir = __dirname;
const filters = process.argv.slice(2);
const files = fs
  .readdirSync(dir)
  .filter((f) => /^test-.*\.ts$/.test(f))
  .filter((f) => filters.length === 0 || filters.some((x) => f.includes(x)))
  .sort();

/** Koşucunun başlangıcındaki /tmp durumu: sonunda bu testlerin (studio-*, e2e*) artık bırakıp bırakmadığı denetlenir. */
const isTestLeftover = (name: string) => /^(studio-|e2e)/.test(name);
const before = new Set(fs.readdirSync(os.tmpdir()).filter(isTestLeftover));
const startedAt = Date.now();
const tmp = mkTmp("studio-tests-");
const failed: string[] = [];
for (const f of files) {
  console.log(`\n=== ${f} ===`);
  const r = spawnSync(process.execPath, [path.join(dir, "..", "node_modules", "tsx", "dist", "cli.mjs"), path.join(dir, f)], {
    stdio: "inherit",
    env: { ...process.env, STUDIO_DB_PATH: path.join(tmp, `${f}.db`) },
  });
  if (r.status !== 0) failed.push(f);
}
fs.rmSync(tmp, { recursive: true, force: true });
const leftovers = fs.readdirSync(os.tmpdir()).filter((n) => isTestLeftover(n) && !before.has(n) && fs.lstatSync(path.join(os.tmpdir(), n)).mtimeMs >= startedAt - 1000);
for (const n of leftovers) fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true });
console.log(`\n${files.length - failed.length}/${files.length} test dosyası geçti.`);
if (failed.length) {
  console.error("BAŞARISIZ:", failed.join(", "));
  process.exit(1);
}
if (leftovers.length) {
  console.error(`BAŞARISIZ: testler /tmp altında artık bıraktı (silindi): ${leftovers.join(", ")}`);
  process.exit(1);
}
