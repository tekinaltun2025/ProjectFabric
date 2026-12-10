/**
 * T-01 eski veri uyumu: .devdata/ornek-gercek-veri.db KOPYASINDAKİ gerçek sürümlerle. `acceptance` alanı olmayan eski
 * sürümlerde art arda her iki sürüm için yeniden hesaplanan fark, kayıtlı diff_json ile aynı olmalı (eksik alan = []).
 * Uygulama kopyayı hatasız açar (3 proje, 31 sürüm); kayıtlı structure_json/diff_json satırları değişmez.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { createDb } from "../src/lib/db";
import { computeProjectDiff, type ProjectDiff } from "../src/lib/diff";
import { normalizeStructure, structureSchema, type Structure } from "../src/lib/types";

const sample = path.join(__dirname, "..", ".devdata", "ornek-gercek-veri.db");
if (!fs.existsSync(sample)) {
  console.log("ATLANDI: .devdata/ornek-gercek-veri.db yok (git'ten hariç; yalnız çalışma kopyasında bulunur)");
  process.exit(0);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-legacy-"));
const copy = path.join(tmp, "kopya.db");
fs.copyFileSync(sample, copy);
for (const ext of ["-wal", "-shm"]) if (fs.existsSync(sample + ext)) fs.copyFileSync(sample + ext, copy + ext);

type Row = { project_id: string; version_number: number; structure_json: string; diff_json: string };
const read = () => {
  const d = new Database(copy);
  try {
    return d.prepare("SELECT project_id, version_number, structure_json, diff_json FROM project_versions ORDER BY project_id, version_number").all() as Row[];
  } finally {
    d.close();
  }
};
const before = read();
createDb(copy); // uygulamanın açılışı (şema denetimi/migration)
const rows = read();
assert.deepEqual(rows, before, "açılış kayıtlı sürüm satırlarını değiştirmemeli");

const d = new Database(copy, { readonly: true });
assert.equal((d.prepare("SELECT COUNT(*) n FROM projects").get() as { n: number }).n, 3);
assert.equal((d.prepare("SELECT COUNT(*) n FROM project_versions").get() as { n: number }).n, 31);
d.close();

const byProject = new Map<string, Row[]>();
for (const r of rows) byProject.set(r.project_id, [...(byProject.get(r.project_id) ?? []), r]);
let compared = 0;
let withAcc = 0;
const keys = (x: ProjectDiff) => JSON.stringify([x.added, x.modified, x.removed, x.counts, x.overviewChanged]);
for (const [, vs] of byProject) {
  vs.forEach((v, i) => {
    const next = JSON.parse(v.structure_json) as Structure;
    if (next.nodes.some((n) => n.acceptance !== undefined)) withAcc++;
    const prev = i === 0 ? null : (JSON.parse(vs[i - 1].structure_json) as Structure);
    const stored = JSON.parse(v.diff_json) as ProjectDiff;
    const re = computeProjectDiff(prev, next);
    assert.deepEqual(re.counts, stored.counts, `v${v.version_number}: sayılar kayıtlı diff ile aynı olmalı`);
    assert.equal(keys(re), keys(stored), `v${v.version_number}: diff ayrıntısı aynı olmalı`);
    // Aynı yapının alanlı hâli (acceptance: []) ile eski hâli arasında "değişti" 0.
    const withEmpty: Structure = { ...next, nodes: next.nodes.map((n) => ({ ...n, acceptance: [] })) };
    assert.equal(computeProjectDiff(next, withEmpty).counts.modified, 0, "eksik alan ile [] aynı parmak izi");
    // Zod'dan geçince de (varsayılan []) aynı yapı
    const parsed = structureSchema.parse(next);
    assert.equal(computeProjectDiff(next, parsed).counts.modified, 0);
    assert.doesNotThrow(() => normalizeStructure(parsed, "x"));
    compared++;
  });
}
assert.equal(compared, 31);
assert.equal(withAcc, 0, "örnek verideki hiçbir eski sürümde acceptance alanı olmamalı");
console.log(`PASS T-01: eski veri kopyası açıldı (3 proje, 31 sürüm), ${compared} sürümün yeniden hesaplanan farkı kayıtlıyla aynı, satırlar değişmedi`);
