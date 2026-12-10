/** G-06: sürüm yazımı atomik, sayaç geride kalsa da doğru numara, proje başına tek üretim kilidi. Sahte LLM kullanır. */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = path.join(os.tmpdir(), `studio-test-versions-${process.pid}.db`);

import { startFakeLlm } from "./fake-llm";
import { getDb, schema } from "../src/lib/db";
import { saveSettings } from "../src/lib/settings";
import { ApiError } from "../src/lib/api-utils";
import { createProject, iterateProject, suggestProject, applySuggestion, applySuggestions, getVersions } from "../src/lib/projects";
import { startClarify, commitClarify } from "../src/lib/clarify";
import { eq } from "drizzle-orm";

const sqlite = () => (getDb() as unknown as { $client: import("better-sqlite3").Database }).$client;
const counter = (id: string) => (sqlite().prepare("SELECT current_version_number n FROM projects WHERE id=?").get(id) as { n: number }).n;
const suggStatus = (id: string) => getDb().select().from(schema.aiSuggestions).where(eq(schema.aiSuggestions.id, id)).get()?.status;

(async () => {
  const llm = await startFakeLlm(3101);
  try {
    saveSettings("local", { provider: "custom", baseUrl: "http://127.0.0.1:3101", apiKey: "", modelName: "fake-model", temperature: 0 });
    const p = createProject("Test", "");

    assert.equal((await iterateProject(p.id, "bir")).versionNumber, 1);
    assert.equal((await iterateProject(p.id, "iki")).versionNumber, 2);
    assert.equal(counter(p.id), 2);

    // Sayaç bilerek geride bırakılır (eski hatanın yarattığı durum): yeni ekleme yine doğru numarayı alır.
    sqlite().prepare("UPDATE projects SET current_version_number = 0 WHERE id=?").run(p.id);
    const v3 = await iterateProject(p.id, "üç");
    assert.equal(v3.versionNumber, 3, "sayaç geride olsa da max+1");
    assert.equal(counter(p.id), 3, "sayaç düzelir");
    console.log("PASS: geride kalan sayaçla yeni ekleme doğru numarayı aldı (v3)");

    // Transaction geri alınır: onCommit hata verirse ne sürüm ne sayaç değişir.
    await assert.rejects(iterateProject(p.id, "geri alınmalı", "local", () => { throw new Error("yarıda kes"); }), /yarıda kes/);
    assert.equal(getVersions(p.id).length, 3);
    assert.equal(counter(p.id), 3);
    console.log("PASS: onCommit hatasında sürüm ve sayaç geri alındı");

    // Kilit: yavaş LLM + ikinci eşzamanlı istek hemen 409.
    llm.setScenario("valid", 700);
    const first = iterateProject(p.id, "yavaş");
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    await assert.rejects(iterateProject(p.id, "ikinci"), (e: unknown) => e instanceof ApiError && e.status === 409);
    assert.ok(Date.now() - t0 < 300, "409 beklemeden dönmeli");
    const other = createProject("Başka", "");
    const parallel = iterateProject(other.id, "başka proje engellenmez");
    assert.equal((await first).versionNumber, 4);
    assert.equal((await parallel).versionNumber, 1);
    assert.equal((await iterateProject(p.id, "kilit açıldı")).versionNumber, 5);
    console.log("PASS: eşzamanlı ikinci istek 409 (hemen), başka proje etkilenmedi, kilit sonra açıldı");

    // Hata sonrası kilit açılır, hiçbir şey yazılmaz.
    llm.setScenario("bad-json");
    await assert.rejects(iterateProject(p.id, "bozuk"));
    assert.equal(getVersions(p.id).length, 5);
    llm.setScenario("valid");
    assert.equal((await iterateProject(p.id, "düzeldi")).versionNumber, 6);
    console.log("PASS: LLM hatasında kilit açılır, sürüm yazılmaz");

    // Öneri uygulama: sürüm + 'applied' birlikte. Toplu uygulama da.
    const sugg = await suggestProject(p.id);
    const v = await applySuggestion(p.id, sugg[0].id);
    assert.equal(v.versionNumber, 7);
    assert.equal(suggStatus(sugg[0].id), "applied");
    const sugg2 = await suggestProject(p.id);
    llm.setScenario("bad-json");
    await assert.rejects(applySuggestions(p.id, [sugg2[0].id]));
    assert.equal(suggStatus(sugg2[0].id), "pending", "LLM başarısızsa öneri 'pending' kalır");
    llm.setScenario("valid");
    assert.equal((await applySuggestions(p.id, [sugg2[0].id])).versionNumber, 8);
    assert.equal(suggStatus(sugg2[0].id), "applied");
    console.log("PASS: öneri durumu sürümle birlikte güncellenir");

    // Netleştirme oturumu: commit sürümle birlikte 'completed'.
    const s = await startClarify(p.id, "netleştirme ekle");
    const c = await commitClarify(p.id, s.id);
    assert.equal(c.version.versionNumber, 9);
    assert.equal(c.session.status, "completed");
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
