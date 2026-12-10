/**
 * K-02b birim/entegrasyon testleri (süreç içi, sahte LLM 3101): model bağlantısı CRUD, anahtar kuralları
 * (maskeleme, adres değişince anahtar taşınmaz, kullanıcı kapsamı), ön denetimin üç adımı ve başarısız senaryoları.
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = mkTmp("studio-profiles-");
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = path.join(tmp, "t.db");

import { startFakeLlm } from "./fake-llm";
import { ApiError } from "../src/lib/api-utils";
import { saveSettings } from "../src/lib/settings";
import { createProfile, deleteProfile, listProfiles, resolveForTest, updateProfile } from "../src/lib/agents/profiles";
import { preflightProfile, preflightSummary } from "../src/lib/agents/preflight";
import { createProject } from "../src/lib/projects";
import { getDb, schema } from "../src/lib/db";
import { eq } from "drizzle-orm";
import { mkTmp } from "./tmp";

const rejects = (fn: () => unknown, status: number, re: RegExp, label: string) =>
  assert.throws(fn, (e: unknown) => e instanceof ApiError && e.status === status && re.test(e.message), label);

async function main() {
  const llm = await startFakeLlm(LLM_PORT);
  const U = "local";
  const base = LLM_URL;
  try {
    // --- CRUD ve maskeleme ---
    const p = createProfile(U, { label: "Yerel", baseUrl: `${base}/`, modelName: "fake-coder", apiKey: "sk-gizli-anahtar-123456" });
    assert.equal(p.baseUrl, base, "sondaki / atılır");
    assert.equal(p.hasApiKey, true);
    assert.ok(!JSON.stringify(p).includes("gizli-anahtar"), "DTO anahtarı içermez");
    assert.equal(p.apiKeyMasked, "sk-g••••3456");
    assert.equal(createProfile(U, { label: "Anahtarsız", baseUrl: base, modelName: "fake-model" }).hasApiKey, false);
    assert.equal(listProfiles(U).length, 2);
    rejects(() => createProfile(U, { label: "x", baseUrl: "ftp://a", modelName: "m" }), 400, /http/, "http dışı protokol");
    rejects(() => createProfile(U, { label: "x", baseUrl: "http://u:p@a/v1", modelName: "m" }), 400, /kullanıcı adı/, "adreste parola");
    rejects(() => createProfile(U, { label: "x", baseUrl: "bozuk", modelName: "m" }), 400, /URL/, "geçersiz URL");
    rejects(() => createProfile(U, { label: "", baseUrl: base, modelName: "m" }), 400, /Ad boş/, "boş ad");
    rejects(() => createProfile(U, { label: "x", baseUrl: base, modelName: "m\nn" }), 400, /kontrol karakteri/, "model adında satır sonu");
    console.log("PASS K-02b: ekle/listele, adres normalleştirme, anahtar maskeli, geçersiz girdiler reddedildi");

    // --- anahtar kuralları ---
    const up1 = updateProfile(U, p.id, { label: "Yerel 2", baseUrl: base, modelName: "fake-model", apiKey: "" });
    assert.equal(up1.label, "Yerel 2");
    assert.equal(getDb().select().from(schema.agentModelProfiles).where(eq(schema.agentModelProfiles.id, p.id)).get()!.apiKey, "sk-gizli-anahtar-123456", "boş anahtar: eski korunur");
    rejects(() => updateProfile(U, p.id, { label: "Y", baseUrl: "http://127.0.0.1:9999/v1", modelName: "m", apiKey: "" }), 400, /Adres değişti/, "adres değişti, anahtar boş");
    assert.equal(getDb().select().from(schema.agentModelProfiles).where(eq(schema.agentModelProfiles.id, p.id)).get()!.baseUrl, base, "reddedilen güncelleme kaydı değiştirmez");
    const up2 = updateProfile(U, p.id, { label: "Y", baseUrl: "http://127.0.0.1:9999/v1", modelName: "m", apiKey: "yeni-anahtar-9999999" });
    assert.equal(up2.apiKeyMasked, "yeni••••9999");
    rejects(() => resolveForTest(U, { label: "t", baseUrl: "http://baska:1/v1", modelName: "m", apiKey: "" }, p.id), 400, /Adres değişti/, "test: adres değişti, anahtar boş");
    assert.equal(resolveForTest(U, { label: "t", baseUrl: "http://127.0.0.1:9999/v1", modelName: "m", apiKey: "" }, p.id).apiKey, "yeni-anahtar-9999999", "test: aynı adres, kayıtlı anahtar");
    rejects(() => updateProfile("baska-kullanici", p.id, { label: "x", baseUrl: base, modelName: "m" }), 404, /bulunamadı/, "başka kullanıcı güncelleyemez");
    assert.equal(listProfiles("baska-kullanici").length, 0, "başka kullanıcı listede görmez");
    console.log("PASS K-02b: boş anahtar eskiyi korur; adres değişip anahtar boşsa 400 ve kayıt değişmez; test de aynı kural; kullanıcı kapsamı");

    // --- uygulamanın kendi LLM ayarı (sunucuda kopya) ---
    saveSettings(U, { provider: "custom", baseUrl: base, apiKey: "sk-uygulama-llm-anahtari", modelName: "fake-model", temperature: 0.3 });
    const fromApp = createProfile(U, { label: "" }, true);
    assert.equal(fromApp.label, "Uygulamanın LLM ayarı");
    assert.equal(fromApp.modelName, "fake-model");
    assert.equal(fromApp.hasApiKey, true);
    assert.ok(!JSON.stringify(fromApp).includes("uygulama-llm"), "kopyalanan anahtar istemciye dönmez");
    console.log("PASS K-02b: 'uygulamanın kendi LLM ayarını kullan' şablonu sunucuda kopyalar, anahtar dönmez");

    // --- silme: projelerdeki seçim temizlenir ---
    const proj = createProject("Silme", "");
    const t = Date.now();
    getDb().insert(schema.projectWorkspaces).values({ projectId: proj.id, path: "/x", modelProfileId: fromApp.id, createdAt: t, updatedAt: t }).run();
    deleteProfile(U, fromApp.id);
    assert.equal(getDb().select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, proj.id)).get()!.modelProfileId, null);
    rejects(() => deleteProfile(U, fromApp.id), 404, /bulunamadı/, "tekrar silme");
    console.log("PASS K-02b: silinen bağlantı projelerdeki seçimden de kalkar");

    // --- ön denetim ---
    const tgt = { baseUrl: base, modelName: "fake-coder", apiKey: "sk-on-denetim" };
    llm.setScenario("tools-ok");
    let r = await preflightProfile(tgt);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.steps.map((s) => s.id), ["reach", "model", "tools"]);
    assert.deepEqual(r.models, ["fake-model", "fake-coder"]);
    assert.ok(llm.requests.every((q) => q.authorization === "Bearer sk-on-denetim"), "anahtar Authorization ile adrese gider");
    const toolReq = llm.requests.find((q) => q.url === "/chat/completions")!.body as { tools?: unknown[]; tool_choice?: unknown };
    assert.ok(Array.isArray(toolReq.tools) && toolReq.tool_choice, "deneme isteği tools ve tool_choice içerir");
    console.log("PASS K-02b: ön denetim başarılı (adres + model + araç çağrısı), anahtar yalnız o adrese gider");

    llm.setScenario("tools-unsupported");
    r = await preflightProfile(tgt);
    assert.equal(r.ok, false);
    assert.equal(r.steps.find((s) => s.id === "tools")!.ok, false);
    assert.match(preflightSummary(r), /araç çağrısını desteklemiyor/);
    llm.setScenario("valid"); // araç çağırmayan, düz metin yanıtlayan model
    r = await preflightProfile(tgt);
    assert.equal(r.ok, false);
    assert.match(preflightSummary(r), /düz metin/);
    r = await preflightProfile({ ...tgt, modelName: "olmayan-model" });
    assert.equal(r.ok, false);
    assert.deepEqual(r.steps.map((s) => s.id), ["reach", "model"], "model yoksa araç denemesi yapılmaz");
    assert.match(preflightSummary(r), /listesinde yok.*fake-model, fake-coder/);
    r = await preflightProfile({ ...tgt, baseUrl: "http://127.0.0.1:3199/v1" }); // kapalı port
    assert.equal(r.ok, false);
    assert.deepEqual(r.steps.map((s) => s.id), ["reach"]);
    assert.match(preflightSummary(r), /reddedildi|bağlanılamadı/);
    for (const q of [r, await preflightProfile({ ...tgt, modelName: "yok" })]) assert.ok(!JSON.stringify(q).includes("sk-on-denetim"), "sonuçta anahtar yok");
    console.log("PASS K-02b: ön denetim başarısızlıkları: araç çağrısı yok (400 ve düz metin), model listede yok, adres kapalı");
  } finally {
    await llm.close();
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode ?? 0), 100);
  });
