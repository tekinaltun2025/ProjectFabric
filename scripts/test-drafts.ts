/**
 * C-01..C-06 (yama üretimi, silme koruması, taslak/önizleme, geri dönüş, yeniden deneme, takılan oturum)
 * ve C-07 (aşama bildirimi): geçici veritabanı + sahte LLM. Gerçek biçimli veri için
 * .devdata/ornek-gercek-veri.db dosyasının KOPYASI kullanılır (38 düğümlü MinikAsker yapısı dahil).
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dbPath = process.env.STUDIO_DB_PATH ?? tmpDbFile("studio-test-drafts");
process.env.STUDIO_DB_PATH = dbPath;
process.env.LLM_RETRY_BASE_MS = "20";
const sample = path.join(__dirname, "..", ".devdata", "ornek-gercek-veri.db");
assert.ok(fs.existsSync(sample), ".devdata/ornek-gercek-veri.db yok");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.copyFileSync(sample, dbPath);

import { startFakeLlm } from "./fake-llm";
import { getDb, schema } from "../src/lib/db";
import { saveSettings, getSettings } from "../src/lib/settings";
import { ApiError } from "../src/lib/api-utils";
import { chatCompletion, LlmError } from "../src/lib/llm/client";
import {
  listProjects, iterateProject, acceptDraft, rejectDraft, revertToVersion, getVersions, getProjectDetail, getProgress,
  suggestProject, applySuggestions, generatePrompt, createProject,
} from "../src/lib/projects";
import { startClarify, commitClarify } from "../src/lib/clarify";
import { getActiveClarify } from "../src/lib/clarify-store";
import { eq } from "drizzle-orm";
import { tmpDbFile } from "./tmp";

const sqlite = () => (getDb() as unknown as { $client: import("better-sqlite3").Database }).$client;
const count = (sql: string, ...a: unknown[]) => (sqlite().prepare(sql).get(...a) as { n: number }).n;
const draftCount = (pid: string) => count("SELECT COUNT(*) n FROM pending_versions WHERE project_id=?", pid);
const versionCount = (pid: string) => count("SELECT COUNT(*) n FROM project_versions WHERE project_id=?", pid);
const fingerprint = (pid: string) =>
  crypto.createHash("sha256").update(JSON.stringify(sqlite().prepare("SELECT id,version_number,user_input,structure_json,diff_json,change_summary FROM project_versions WHERE project_id=? ORDER BY version_number").all(pid))).digest("hex");
const is409 = (e: unknown) => e instanceof ApiError && e.status === 409;
const chatRequests = (llm: { requests: { url: string }[] }) => llm.requests.filter((r) => r.url === "/chat/completions").length;

(async () => {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings("local", { provider: "custom", baseUrl: LLM_URL, apiKey: "test-anahtari", modelName: "fake-model", temperature: 0 });
    const projects = listProjects();
    assert.equal(projects.length, 3);
    const mid = projects.find((p) => p.title === "MinikAsker")!.id;
    const diji = projects.find((p) => p.title === "Diji Projesi")!.id;
    assert.equal(versionCount(mid), 26);
    assert.equal(versionCount(diji), 3);
    const before = { mid: fingerprint(mid), diji: fingerprint(diji) };

    // ---------- C-01: 38 düğümlü gerçek yapıya tek özellik ----------
    llm.reset();
    const d1 = await iterateProject(mid, "Oyuna tek bir yeni modül ekle");
    assert.equal(d1.baseVersionNumber, 26);
    assert.equal(chatRequests(llm), 1);
    const req = llm.requests.find((r) => r.url === "/chat/completions")!.body as { messages: { role: string; content: string }[] };
    assert.ok(!req.messages[0].content.includes('"structure"'), "yeni şema tam yapı istemez");
    assert.ok(req.messages[1].content.includes("yapının tamamını tekrar yazma"));
    const respLen = 600; // sahte yanıt tek op taşır; gerçek modelden beklenen de yapıdan çok daha küçük
    assert.ok(JSON.stringify(d1.patch).length < respLen, `yama küçük olmalı: ${JSON.stringify(d1.patch).length}`);
    assert.equal(d1.structure.nodes.length, 39);
    assert.deepEqual([d1.diff.counts.added, d1.diff.counts.modified, d1.diff.counts.removed], [1, 0, 0], "mevcut yapı bozulmadan tek ekleme");
    assert.equal(versionCount(mid), 26, "taslak sürüm yazmaz");
    assert.equal(fingerprint(mid), before.mid, "eski sürümler aynen");
    console.log("PASS C-01: 38 düğümlü yapıya ekleme -> yama + taslak; +1/~0/-0; sürümler değişmedi");

    // Anlamsal hata -> onarım turu: ilk yanıt bilinmeyen ID'yi günceller, ikincisi geçerli.
    rejectDraft(mid);
    llm.reset();
    llm.setScenario("ops-bad-then-valid");
    const d1b = await iterateProject(mid, "onarım dene");
    assert.equal(chatRequests(llm), 2, "anlamsal hata onarım turuna döner");
    const second = llm.requests.filter((r) => r.url === "/chat/completions")[1].body as { messages: { role: string; content: string }[] };
    assert.ok(second.messages.at(-1)!.content.includes("Geçersiz işlemler"), "onarım mesajı anlamsal hatayı içerir");
    assert.ok(second.messages.at(-1)!.content.includes("yok-boyle-id"));
    assert.equal(d1b.structure.nodes.length, 39);
    rejectDraft(mid);
    console.log("PASS C-01: bilinmeyen ID'ye update Zod'dan geçse de onarım turuna döndü, 2. yanıt kabul edildi");

    // Kabul: bugünkü akışla aynı biçim (diff_json anahtarları), eski sürümler değişmedi.
    llm.reset();
    await iterateProject(mid, "kabul edilecek ekleme");
    const v27 = acceptDraft(mid, []);
    assert.equal(v27.versionNumber, 27);
    assert.deepEqual(Object.keys(v27.diff).sort(), ["added", "impactedConnections", "modified", "overviewChanged", "counts", "removed"].sort());
    assert.equal(v27.structure.nodes.length, 39);
    assert.equal(draftCount(mid), 0);
    assert.equal(getProjectDetail(mid).project.currentVersionNumber, 27);
    console.log("PASS C-03: kabul -> v27, taslak silindi, diff biçimi aynı");

    // ---------- C-02: silme koruması ----------
    llm.reset();
    llm.setScenario("ops-remove");
    const victim = v27.structure.nodes.filter((n) => n.id !== "root").at(-1)!;
    const d2 = await iterateProject(mid, "bir şeyi sil");
    assert.equal(d2.removals.length, 1);
    assert.equal(d2.removals[0].id, victim.id);
    assert.equal(d2.removals[0].label, victim.title);
    assert.ok(d2.structure.nodes.some((n) => n.id === victim.id), "taslağın varsayılan yapısında silinen düğüm duruyor");
    assert.equal(d2.diff.counts.removed, 0);
    const v28 = acceptDraft(mid, []); // onay verilmeden kabul
    assert.ok(v28.structure.nodes.some((n) => n.id === victim.id), "onaysız kabul: düğüm duruyor");
    assert.equal(v28.diff.removed.nodes.length, 0);
    console.log("PASS C-02: modelin remove'u onaysız kabulde yeni sürüme yansımadı (düğüm duruyor)");
    llm.reset();
    llm.setScenario("ops-remove");
    const d3 = await iterateProject(mid, "yine sil");
    const v29 = acceptDraft(mid, d3.removals.map((r) => r.key));
    const victim2 = d3.removals[0].id;
    assert.ok(!v29.structure.nodes.some((n) => n.id === victim2), "onaylı silme uygulandı");
    assert.deepEqual(v29.diff.removed.nodes, [victim2]);
    console.log("PASS C-02: onaylanan silme uygulandı, fark 'removed' gösterir");

    // ---------- C-03: reddet / 409 / geçersiz taslak ----------
    llm.reset();
    const nBefore = versionCount(mid);
    const sugg = await suggestProject(mid);
    const s = await startClarify(diji, "netleştirme için");
    await iterateProject(mid, "reddedilecek");
    assert.equal(draftCount(mid), 1);
    // taslak varken yeni üretim isteği 409 (dört yol)
    for (const [name, fn] of [
      ["iterate", () => iterateProject(mid, "ikinci")],
      ["applySuggestions", () => applySuggestions(mid, [sugg[0].id])],
      ["startClarify", () => startClarify(mid, "başka")],
      ["revert", () => revertToVersion(mid, 3)],
    ] as const) {
      await assert.rejects(fn(), (e: unknown) => is409(e) && /bekleyen taslağı kabul edin ya da reddedin/.test((e as Error).message), name);
    }
    assert.throws(() => acceptDraft(mid, ["node:yok"]), (e: unknown) => e instanceof ApiError && e.status === 400);
    rejectDraft(mid);
    assert.equal(draftCount(mid), 0);
    assert.equal(versionCount(mid), nBefore, "reddedilen ekleme sürüm eklemez");
    assert.throws(() => rejectDraft(mid), (e: unknown) => e instanceof ApiError && e.status === 404);
    assert.throws(() => acceptDraft(mid, []), (e: unknown) => e instanceof ApiError && e.status === 404);
    console.log("PASS C-03: taslak varken 4 yolda 409; reddet -> sürüm sayısı değişmedi; taslaksız kabul/reddet 404");

    // Reddedilince öneriler 'pending', netleştirme oturumu 'active' kalır.
    await applySuggestions(mid, [sugg[0].id]);
    rejectDraft(mid);
    assert.equal(getDb().select().from(schema.aiSuggestions).where(eq(schema.aiSuggestions.id, sugg[0].id)).get()?.status, "pending");
    const clarifyDraft = await commitClarify(diji, s.id);
    assert.equal(clarifyDraft.draft.source.type, "clarify");
    rejectDraft(diji);
    assert.equal(getActiveClarify(diji)?.id, s.id, "reddedince oturum aktif kalır");

    // Kabul: oturum 'completed' (taslak kabulüyle birlikte).
    llm.reset();
    const sess = getActiveClarify(diji)!;
    await commitClarify(diji, sess.id);
    const vd = acceptDraft(diji, []);
    assert.equal(vd.versionNumber, 4);
    assert.equal(getDb().select().from(schema.clarifySessions).where(eq(schema.clarifySessions.id, sess.id)).get()?.status, "completed");
    console.log("PASS C-03: netleştirme taslağı kabulde oturum 'completed' oldu");

    // Taban sürüm son sürüm değilse kabul 409 ve taslak silinir.
    llm.reset();
    await iterateProject(diji, "eski tabana dayanan taslak");
    sqlite().prepare("INSERT INTO project_versions (id,project_id,version_number,user_input,structure_json,diff_json,change_summary,created_at) SELECT 'x-yarisma',project_id,version_number+1,'dışarıdan',structure_json,diff_json,'',created_at FROM project_versions WHERE project_id=? AND version_number=4").run(diji);
    assert.throws(() => acceptDraft(diji, []), (e: unknown) => is409(e) && /geçersiz sayıldı/.test((e as Error).message));
    assert.equal(draftCount(diji), 0, "geçersiz taslak silindi");
    sqlite().prepare("DELETE FROM project_versions WHERE id='x-yarisma'").run();
    console.log("PASS C-03: taban sürüm değişince kabul 409, taslak geçersiz sayılıp silindi");

    // ---------- C-04: sürüme dön ----------
    llm.reset();
    const vs = getVersions(diji);
    const v1 = vs[0];
    const reqs0 = llm.requests.length;
    const rv = await revertToVersion(diji, 1);
    assert.equal(rv.versionNumber, 5);
    assert.deepEqual(rv.structure, v1.structure, "yapı v1 ile aynı");
    assert.equal(rv.userInput, "[Geri dönüş] v1");
    const expectDiff = (await import("../src/lib/diff")).computeProjectDiff(vs[3].structure, v1.structure);
    assert.deepEqual(rv.diff, expectDiff, "fark mevcut son sürüme göre hesaplanır");
    assert.equal(llm.requests.length, reqs0, "LLM çağrılmadı");
    assert.equal(versionCount(diji), 5);
    assert.equal(getVersions(diji)[0].id, v1.id);
    await assert.rejects(revertToVersion(diji, 5), (e: unknown) => e instanceof ApiError && e.status === 400);
    await assert.rejects(revertToVersion(diji, 99), (e: unknown) => e instanceof ApiError && e.status === 404);
    console.log("PASS C-04: v1'e dönüş -> yeni v5, yapısı v1 ile aynı, fark v4'e göre, LLM çağrısı yok");

    // ---------- C-05: yeniden deneme ----------
    const cfg = getSettings("local");
    llm.reset();
    llm.setScenario("flaky-503", 0, { fail: 2 });
    let t0 = Date.now();
    const text = await chatCompletion(cfg, [{ role: "user", content: "merhaba" }]);
    assert.ok(text.length > 0);
    assert.equal(chatRequests(llm), 3, "503, 503, 200");
    assert.ok(Date.now() - t0 >= 55, "üstel bekleme (20+40 ms)");
    llm.reset();
    llm.setScenario("flaky-503", 0, { fail: 3 });
    await assert.rejects(chatCompletion(cfg, [{ role: "user", content: "x" }]), (e: unknown) => e instanceof LlmError && /503/.test((e as Error).message));
    assert.equal(chatRequests(llm), 3, "en fazla 3 deneme");
    llm.reset();
    llm.setScenario("flaky-503", 0, { fail: 1, retryAfter: 1 });
    t0 = Date.now();
    await chatCompletion(cfg, [{ role: "user", content: "x" }]);
    assert.ok(Date.now() - t0 >= 950, `Retry-After'a uyulmalı: ${Date.now() - t0} ms`);
    llm.reset();
    llm.setScenario("empty");
    await assert.rejects(chatCompletion(cfg, [{ role: "user", content: "x" }]), /boş yanıt/);
    assert.equal(chatRequests(llm), 1, "boş yanıt yeniden denenmez");
    await assert.rejects(chatCompletion({ ...cfg, baseUrl: "http://127.0.0.1:3199" }, [{ role: "user", content: "x" }]), /bağlanılamadı/);
    console.log("PASS C-05: 503,503,200 başarılı; 3 deneme sınırı; Retry-After; boş yanıt denenmez; bağlantı hatası denenir");

    // Tam iterasyon da geçici hatada başarılır.
    llm.reset();
    llm.setScenario("flaky-503", 0, { fail: 2 });
    await iterateProject(diji, "geçici hata sonrası");
    assert.equal(draftCount(diji), 1);
    rejectDraft(diji);

    // "Herşey": başarısız bölüm yeniden denenir.
    llm.reset();
    llm.setScenario("flaky-503", 0, { from: 2, fail: 2 });
    const all = await generatePrompt(diji, "all");
    assert.equal(all.format, "all");
    assert.ok(all.contentMarkdown.includes("# BÖLÜM: Tek Parça Ana Prompt") && all.contentMarkdown.includes("# BÖLÜM: Teknik Doküman Paketi"));
    // 2. bölüm tükenir: tamamlananlar ayrı kayıt, eksik bölüm bildirilir.
    llm.reset();
    llm.setScenario("flaky-503", 0, { from: 2, fail: 6 });
    const promptsBefore = count("SELECT COUNT(*) n FROM generated_prompts WHERE project_id=?", diji);
    await assert.rejects(generatePrompt(diji, "all"), (e: unknown) =>
      e instanceof LlmError && /Eksik kalan bölüm: Fazlı Uygulama Planı/.test(e.message) && /Tamamlanan bölümler ayrı prompt olarak kaydedildi: Tek Parça Ana Prompt, Teknik Doküman Paketi/.test(e.message));
    const saved = sqlite().prepare("SELECT format FROM generated_prompts WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT 2").all(diji) as { format: string }[];
    assert.deepEqual(saved.map((r) => r.format).sort(), ["docs", "master"]);
    assert.equal(count("SELECT COUNT(*) n FROM generated_prompts WHERE project_id=?", diji), promptsBefore + 2);
    // hepsi başarısız: hiçbir kayıt yok
    llm.reset();
    llm.setScenario("flaky-503", 0, { fail: 100 });
    await assert.rejects(generatePrompt(diji, "all"), /503/);
    assert.equal(count("SELECT COUNT(*) n FROM generated_prompts WHERE project_id=?", diji), promptsBefore + 2);
    console.log("PASS C-05: Herşey: geçici hatada bölüm yeniden denendi; tükenince 2 bölüm ayrı kayıt, eksik bölüm adı bildirildi");

    // ---------- C-06: takılan netleştirme oturumu ----------
    llm.reset();
    const p3 = createProject("C06", "").id;
    llm.setScenario("bad-json");
    await assert.rejects(startClarify(p3, "yazdığım metin"));
    assert.equal(count("SELECT COUNT(*) n FROM clarify_sessions WHERE project_id=?", p3), 0, "başarısız çağrıdan sonra oturum yok");
    assert.equal(getActiveClarify(p3), null);
    llm.setScenario("flaky-503", 0, { fail: 100 });
    await assert.rejects(startClarify(p3, "yazdığım metin"), /503/);
    assert.equal(count("SELECT COUNT(*) n FROM clarify_sessions WHERE project_id=?", p3), 0);
    llm.reset();
    const ok = await startClarify(p3, "yazdığım metin");
    assert.equal(ok.status, "active", "hata sonrası yeni ekleme 'devam eden oturum' hatası almaz");
    console.log("PASS C-06: LLM hatasında aktif oturum kalmadı; sonraki ekleme başarılı");

    // ---------- C-07: aşama bildirimi ----------
    llm.reset();
    llm.setScenario("valid", 500);
    const slow = iterateProject(diji, "yavaş iş");
    await new Promise((r) => setTimeout(r, 150));
    const pr = getProgress(diji);
    assert.equal(pr.busy, true);
    assert.equal(pr.stage, "Model yanıtı bekleniyor");
    assert.ok((pr.elapsedMs ?? 0) >= 100);
    await slow;
    assert.deepEqual(getProgress(diji), { busy: false });
    rejectDraft(diji);
    process.env.LLM_RETRY_BASE_MS = "400";
    llm.reset();
    llm.setScenario("flaky-503", 0, { fail: 1 });
    const retrying = iterateProject(diji, "yeniden deneme aşaması");
    await new Promise((r) => setTimeout(r, 150));
    assert.match(getProgress(diji).stage ?? "", /yeniden denenecek \(2\/3\)/);
    await retrying;
    console.log("PASS C-07: iş sürerken aşama 'Model yanıtı bekleniyor', yeniden denemede 'yeniden denenecek (2/3)'; bitince busy=false");

    // ---------- kayıtlı veri ----------
    assert.notEqual(fingerprint(diji), before.diji, "Diji'ye v4/v5 eklendi (beklenen)");
    assert.equal(count("SELECT COUNT(*) n FROM project_versions WHERE project_id=? AND version_number<=3", diji), 3);
  } finally {
    await llm.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
