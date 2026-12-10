/**
 * G-06: sürüm yazımı atomik, sayaç geride kalsa da doğru numara, proje başına tek üretim kilidi. Sahte LLM kullanır.
 * C-03 sonrası üretim taslak verir; sürümü acceptDraft (tek transaction) yazar.
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = tmpDbFile("studio-test-versions");

import { startFakeLlm } from "./fake-llm";
import { getDb, schema } from "../src/lib/db";
import { saveSettings } from "../src/lib/settings";
import { ApiError } from "../src/lib/api-utils";
import { createProject, iterateProject, acceptDraft, suggestProject, applySuggestion, applySuggestions, getVersions } from "../src/lib/projects";
import { startClarify, commitClarify } from "../src/lib/clarify";
import { eq } from "drizzle-orm";
import { tmpDbFile } from "./tmp";

const sqlite = () => (getDb() as unknown as { $client: import("better-sqlite3").Database }).$client;
const counter = (id: string) => (sqlite().prepare("SELECT current_version_number n FROM projects WHERE id=?").get(id) as { n: number }).n;
/** Ekleme üret (taslak) ve hemen kabul et (sürüm). */
const commit = async (projectId: string, input: string) => {
  await iterateProject(projectId, input);
  return acceptDraft(projectId, []);
};
const suggStatus = (id: string) => getDb().select().from(schema.aiSuggestions).where(eq(schema.aiSuggestions.id, id)).get()?.status;

(async () => {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings("local", { provider: "custom", baseUrl: LLM_URL, apiKey: "", modelName: "fake-model", temperature: 0 });
    const p = createProject("Test", "");

    assert.equal((await commit(p.id, "bir")).versionNumber, 1);
    assert.equal((await commit(p.id, "iki")).versionNumber, 2);
    assert.equal(counter(p.id), 2);

    // Sayaç bilerek geride bırakılır (eski hatanın yarattığı durum): yeni ekleme yine doğru numarayı alır.
    sqlite().prepare("UPDATE projects SET current_version_number = 0 WHERE id=?").run(p.id);
    const v3 = await commit(p.id, "üç");
    assert.equal(v3.versionNumber, 3, "sayaç geride olsa da max+1");
    assert.equal(counter(p.id), 3, "sayaç düzelir");
    console.log("PASS: geride kalan sayaçla yeni ekleme doğru numarayı aldı (v3)");

    // Kabul transaction'ı geri alınır: bozuk taslak kabul edilirse ne sürüm ne sayaç değişir, taslak durur.
    await iterateProject(p.id, "geri alınmalı");
    sqlite().prepare("UPDATE pending_versions SET ops_json = ? WHERE project_id = ?").run(JSON.stringify({ ops: [{ op: "remove", kind: "node", id: "yok-boyle" }] }), p.id);
    assert.throws(() => acceptDraft(p.id, ["node:yok-boyle"]), /Geçersiz işlemler/);
    assert.equal(getVersions(p.id).length, 3);
    assert.equal(counter(p.id), 3);
    assert.equal((sqlite().prepare("SELECT COUNT(*) n FROM pending_versions WHERE project_id=?").get(p.id) as { n: number }).n, 1);
    sqlite().prepare("DELETE FROM pending_versions WHERE project_id = ?").run(p.id);
    console.log("PASS: bozuk taslak kabulünde sürüm ve sayaç değişmedi, taslak durdu");

    // Kilit: yavaş LLM + ikinci eşzamanlı istek hemen 409.
    llm.setScenario("valid", 700);
    const first = iterateProject(p.id, "yavaş");
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    await assert.rejects(iterateProject(p.id, "ikinci"), (e: unknown) => e instanceof ApiError && e.status === 409);
    assert.ok(Date.now() - t0 < 300, "409 beklemeden dönmeli");
    const other = createProject("Başka", "");
    const parallel = iterateProject(other.id, "başka proje engellenmez");
    await first;
    assert.equal(acceptDraft(p.id, []).versionNumber, 4);
    await parallel;
    assert.equal(acceptDraft(other.id, []).versionNumber, 1);
    assert.equal((await commit(p.id, "kilit açıldı")).versionNumber, 5);
    console.log("PASS: eşzamanlı ikinci istek 409 (hemen), başka proje etkilenmedi, kilit sonra açıldı");

    // Hata sonrası kilit açılır, hiçbir şey yazılmaz.
    llm.setScenario("bad-json");
    await assert.rejects(iterateProject(p.id, "bozuk"));
    assert.equal((sqlite().prepare("SELECT COUNT(*) n FROM pending_versions WHERE project_id=?").get(p.id) as { n: number }).n, 0, "hatada taslak yazılmaz");
    assert.equal(getVersions(p.id).length, 5);
    llm.setScenario("valid");
    assert.equal((await commit(p.id, "düzeldi")).versionNumber, 6);
    console.log("PASS: LLM hatasında kilit açılır, sürüm yazılmaz");

    // Öneri uygulama: sürüm + 'applied' birlikte. Toplu uygulama da.
    const sugg = await suggestProject(p.id);
    await applySuggestion(p.id, sugg[0].id);
    assert.equal(suggStatus(sugg[0].id), "pending", "taslak kabul edilene kadar öneri 'pending'");
    const v = acceptDraft(p.id, []);
    assert.equal(v.versionNumber, 7);
    assert.equal(suggStatus(sugg[0].id), "applied");
    const sugg2 = await suggestProject(p.id);
    llm.setScenario("bad-json");
    await assert.rejects(applySuggestions(p.id, [sugg2[0].id]));
    assert.equal(suggStatus(sugg2[0].id), "pending", "LLM başarısızsa öneri 'pending' kalır");
    llm.setScenario("valid");
    await applySuggestions(p.id, [sugg2[0].id]);
    assert.equal(acceptDraft(p.id, []).versionNumber, 8);
    assert.equal(suggStatus(sugg2[0].id), "applied");
    console.log("PASS: öneri durumu sürümle birlikte güncellenir");

    // Netleştirme oturumu: commit sürümle birlikte 'completed'.
    const s = await startClarify(p.id, "netleştirme ekle");
    const c = await commitClarify(p.id, s.id);
    assert.equal(c.session.status, "active", "taslak kabul edilene kadar oturum aktif");
    assert.equal(acceptDraft(p.id, []).versionNumber, 9);
    const row = getDb().select().from(schema.clarifySessions).where(eq(schema.clarifySessions.id, s.id)).get();
    assert.equal(row?.status, "completed");
    console.log("PASS: commitClarify sürüm + oturum durumu birlikte");
  } finally {
    await llm.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
