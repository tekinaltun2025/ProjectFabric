/**
 * G-05 dışa/içe aktarma. Kabul: .devdata/ornek-gercek-veri.db KOPYASINDAN MinikAsker dışa aktarılır, boş geçici
 * veritabanına içe aktarılır; 26 sürümün her birinin structure_json içeriği birebir aynı, analiz ve öneri sayıları aynı.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { createDb } from "../src/lib/db";
import { exportProject, importProject, parseExport, MAX_IMPORT_BYTES } from "../src/lib/export-import";
import { ApiError } from "../src/lib/api-utils";
import { mkTmp } from "./tmp";

const sample = path.join(__dirname, "..", ".devdata", "ornek-gercek-veri.db");
assert.ok(fs.existsSync(sample), ".devdata/ornek-gercek-veri.db yok");
const tmp = mkTmp("studio-expimp-");
const srcPath = path.join(tmp, "kaynak.db");
const dstPath = path.join(tmp, "bos.db");
fs.copyFileSync(sample, srcPath);
for (const ext of ["-wal", "-shm"]) if (fs.existsSync(sample + ext)) fs.copyFileSync(sample + ext, srcPath + ext);

const src = createDb(srcPath);
const dst = createDb(dstPath);
const raw = (file: string) => new Database(file, { readonly: false });
const rows = <T>(file: string, sql: string, ...args: unknown[]) => { const d = raw(file); try { return d.prepare(sql).all(...args) as T[]; } finally { d.close(); } };

const mini = rows<{ id: string; title: string }>(srcPath, "SELECT id, title FROM projects WHERE title LIKE '%MinikAsker%'")[0];
assert.ok(mini, "MinikAsker örnek veride yok");
const userId = rows<{ user_id: string }>(srcPath, "SELECT user_id FROM projects WHERE id=?", mini.id)[0].user_id;

const data = exportProject(src, mini.id, userId);
const text = JSON.stringify(data);
// dosyada gizli/kullanıcı verisi yok
for (const bad of ["api_key", "password_hash", "auth_credentials", "app_settings", "pending_versions", "clarify_sessions"]) assert.ok(!text.includes(bad), `dışa aktarımda ${bad} olmamalı`);
assert.equal(data.formatVersion, 1);
const before = rows<{ n: number }>(srcPath, "SELECT COUNT(*) n FROM projects")[0].n;

const parsed = parseExport(text);
// "steps" biçimli prompt da dışa/içe aktarım şemasından geçer
if (data.prompts.length > 0) assert.equal(parseExport(JSON.stringify({ ...data, prompts: [{ ...data.prompts[0], format: "steps" }] })).prompts[0].format, "steps");
const res = importProject(dst, parsed, "baska-kullanici");
assert.equal(res.versions, 26);
assert.equal(res.title, `${mini.title} (içe aktarıldı)`, "içe aktarılan proje başlığı işaretlenir");
assert.equal(rows<{ title: string }>(dstPath, "SELECT title FROM projects WHERE id=?", res.id)[0].title, res.title);

const srcV = rows<{ version_number: number; structure_json: string; diff_json: string; user_input: string; change_summary: string; created_at: number }>(srcPath, "SELECT version_number, structure_json, diff_json, user_input, change_summary, created_at FROM project_versions WHERE project_id=? ORDER BY version_number", mini.id);
const dstV = rows<typeof srcV[number]>(dstPath, "SELECT version_number, structure_json, diff_json, user_input, change_summary, created_at FROM project_versions WHERE project_id=? ORDER BY version_number", res.id);
assert.equal(srcV.length, 26);
assert.equal(dstV.length, 26);
srcV.forEach((v, i) => {
  assert.equal(dstV[i].version_number, v.version_number);
  assert.equal(dstV[i].structure_json, v.structure_json, `v${v.version_number} structure_json birebir aynı olmalı`);
  assert.equal(dstV[i].diff_json, v.diff_json, `v${v.version_number} diff_json korunmalı`);
  assert.equal(dstV[i].user_input, v.user_input);
  assert.equal(dstV[i].created_at, v.created_at);
});
const cnt = (file: string, table: string, id: string) => rows<{ n: number }>(file, `SELECT COUNT(*) n FROM ${table} WHERE project_id=?`, id)[0].n;
for (const t of ["ai_analyses", "ai_suggestions", "generated_prompts"]) {
  assert.equal(cnt(dstPath, t, res.id), cnt(srcPath, t, mini.id), `${t} sayısı aynı`);
}
// kimlik eşlemesi: yeni projenin analiz/öneri/prompt version_id'leri yeni projenin sürümlerine işaret eder
const orphans = rows<{ n: number }>(dstPath, `SELECT COUNT(*) n FROM (
  SELECT version_id FROM ai_analyses WHERE project_id=@id UNION ALL SELECT version_id FROM ai_suggestions WHERE project_id=@id UNION ALL SELECT version_id FROM generated_prompts WHERE project_id=@id)
  WHERE version_id NOT IN (SELECT id FROM project_versions WHERE project_id=@id)`, { id: res.id })[0].n;
assert.equal(orphans, 0, "sürüm kimlikleri yeni sürümlere eşlendi");
assert.notEqual(res.id, mini.id, "yeni kimlik");
assert.equal(rows<{ user_id: string; current_version_number: number }>(dstPath, "SELECT user_id, current_version_number FROM projects WHERE id=?", res.id)[0].user_id, "baska-kullanici");
assert.equal(rows<{ current_version_number: number }>(dstPath, "SELECT current_version_number FROM projects WHERE id=?", res.id)[0].current_version_number, 26);
assert.equal(rows<{ n: number }>(dstPath, "SELECT COUNT(*) n FROM projects")[0].n, 1);
// kaynak veritabanı değişmedi
assert.equal(rows<{ n: number }>(srcPath, "SELECT COUNT(*) n FROM projects")[0].n, before);
console.log(`PASS G-05: MinikAsker 26 sürüm birebir aynı; analiz ${cnt(dstPath, "ai_analyses", res.id)}, öneri ${cnt(dstPath, "ai_suggestions", res.id)}, prompt ${cnt(dstPath, "generated_prompts", res.id)} aynı`);

// aynı dosya ikinci kez: ikinci kopya, mevcut projeler değişmez
const res2 = importProject(dst, parseExport(text), "baska-kullanici");
assert.notEqual(res2.id, res.id);
assert.equal(rows<{ n: number }>(dstPath, "SELECT COUNT(*) n FROM projects")[0].n, 2);
assert.equal(rows<{ n: number }>(dstPath, "SELECT COUNT(*) n FROM project_versions")[0].n, 52);
console.log("PASS G-05: ikinci içe aktarma yeni kopya ekledi, ilki değişmedi");

// başka kullanıcının projesi dışa aktarılamaz
assert.throws(() => exportProject(src, mini.id, "yabanci"), (e: unknown) => e instanceof ApiError && e.status === 404);

// doğrulama hataları: tek transaction, hiçbir şey yazılmaz
const bad = (mutate: (d: any) => void, re: RegExp) => {
  const d = JSON.parse(text);
  mutate(d);
  assert.throws(() => parseExport(JSON.stringify(d)), (e: unknown) => e instanceof ApiError && e.status === 400 && re.test(e.message), String(re));
};
bad((d) => { d.formatVersion = 2; }, /Desteklenmeyen dosya biçimi sürümü/);
bad((d) => { d.app = "baska"; }, /Geçersiz dışa aktarma dosyası/);
bad((d) => { d.versions[3].structure.nodes[0].type = "yok"; }, /versions\.3\.structure/);
bad((d) => { d.versions[3].structure.nodes = "x"; }, /versions\.3\.structure/);
bad((d) => { d.versions[1].versionNumber = d.versions[0].versionNumber; }, /yinelenen sürüm numarası/);
bad((d) => { d.versions[1].id = d.versions[0].id; }, /yinelenen kimlik/);
bad((d) => { if (d.analyses.length) d.analyses[0].versionId = "yok"; else d.suggestions[0].versionId = "yok"; }, /olmayan bir sürüme/);
bad((d) => { delete d.project.title; }, /project\.title/);
bad((d) => { d.versions[0].diff = {}; }, /diff geçersiz/);
bad((d) => { if (d.analyses.length) d.analyses[0].report = { scores: {} }; else throw new Error("analiz yok"); }, /report geçersiz/);
assert.throws(() => parseExport("{ bozuk"), (e: unknown) => e instanceof ApiError && /geçerli bir JSON/.test(e.message));
assert.throws(() => parseExport("x".repeat(MAX_IMPORT_BYTES + 1)), (e: unknown) => e instanceof ApiError && e.status === 413);
assert.equal(rows<{ n: number }>(dstPath, "SELECT COUNT(*) n FROM projects")[0].n, 2, "doğrulama hataları hiçbir şey yazmadı");
// transaction: ortada hata -> geri alınır
const broken = parseExport(text);
broken.versions[5].userInput = null as unknown as string; // NOT NULL ihlali
assert.throws(() => importProject(dst, broken, "x"));
assert.equal(rows<{ n: number }>(dstPath, "SELECT COUNT(*) n FROM projects")[0].n, 2, "başarısız içe aktarma geri alındı");
assert.equal(rows<{ n: number }>(dstPath, "SELECT COUNT(*) n FROM project_versions")[0].n, 52);
console.log("PASS G-05: geçersiz dosyalar (biçim sürümü, yapı, yinelenen numara, kopuk kimlik, boyut) reddedildi; başarısız içe aktarma geri alındı");

fs.rmSync(tmp, { recursive: true, force: true });
