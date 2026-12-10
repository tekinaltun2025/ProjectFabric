/**
 * Q-01: kalan API uçlarının iş mantığı (route'ların çağırdığı kütüphane işlevleri), sahte LLM ve geçici veritabanıyla:
 * analyze, suggest, generate-prompt (master/phased/docs/all + delta), öneri reddet/geri al, yeniden adlandır, sil,
 * iki farklı kullanıcı kimliğiyle erişim yalıtımı (404) ve ayarlarda anahtar maskeleme.
 * HTTP katmanı (401 taraması, GET /api/settings maskesi) test-http.ts'te.
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import { startFakeLlm } from "./fake-llm";
import { tmpDbFile } from "./tmp";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = tmpDbFile("studio-test-apicov");

import { getDb } from "../src/lib/db";
import { ApiError } from "../src/lib/api-utils";
import { LlmError } from "../src/lib/llm/client";
import { saveSettings, getSettings, publicSettings } from "../src/lib/settings";
import {
  createProject, listProjects, getProjectDetail, renameProject, deleteProject, iterateProject, acceptDraft, rejectDraft, editProject, revertToVersion,
  analyzeProject, suggestProject, applySuggestion, applySuggestions, setSuggestionStatus, generatePrompt, DELTA_NEEDS_TWO_VERSIONS,
} from "../src/lib/projects";
import { exportProject } from "../src/lib/export-import";
import { PROMPT_FORMATS } from "../src/lib/types";

const A = "kullanici-a";
const B = "kullanici-b";
const status = async (p: Promise<unknown> | (() => unknown)): Promise<number> => {
  try {
    await (typeof p === "function" ? p() : p);
    return 0;
  } catch (e) {
    return e instanceof ApiError || e instanceof LlmError ? (e.status ?? 400) : -1;
  }
};
const count = (table: string, pid: string) => ((getDb() as any).$client.prepare(`SELECT COUNT(*) n FROM ${table} WHERE project_id=?`).get(pid) as { n: number }).n;

async function main() {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    for (const u of [A, B]) saveSettings(u, { provider: "custom", baseUrl: LLM_URL, apiKey: `SIR-${u}-ANAHTAR`, modelName: "fake-model", temperature: 0 });

    // --- analyze ---
    {
      const p = createProject("Analiz", "", A);
      assert.equal(await status(analyzeProject(p.id, A)), 400, "sürüm yokken analiz reddedilir");
      await iterateProject(p.id, "bir", A);
      acceptDraft(p.id, [], A);
      const a = await analyzeProject(p.id, A);
      assert.equal(a.readinessScore, 50);
      assert.equal(a.versionNumber, 1);
      assert.deepEqual(a.report.scores, { scope: 50, architectureClarity: 50, feasibility: 50, overall: 50 });
      const d = getProjectDetail(p.id, A);
      assert.equal(d.analyses.length, 1, "analiz kaydedildi");
      assert.equal(d.analyses[0].id, a.id);
      await analyzeProject(p.id, A);
      assert.equal(getProjectDetail(p.id, A).analyses.length, 2, "her analiz ayrı kayıt");
      // bozuk model çıktısı: hata, kayıt yazılmaz
      llm.setScenario("bad-json");
      assert.equal(await status(analyzeProject(p.id, A)), 400);
      assert.equal(getProjectDetail(p.id, A).analyses.length, 2, "başarısız analiz kayıt bırakmaz");
      llm.setScenario("valid");
      console.log("PASS Q-01: analyze: sürümsüz reddedilir, skor kaydedilir, bozuk çıktı kayıt bırakmaz");
    }

    // --- suggest + reddet / geri al ---
    {
      const p = createProject("Öneri", "", A);
      assert.equal(await status(suggestProject(p.id, A)), 400, "sürüm yokken öneri reddedilir");
      await iterateProject(p.id, "bir", A);
      acceptDraft(p.id, [], A);
      const s1 = await suggestProject(p.id, A);
      assert.equal(s1.length, 1);
      assert.equal(s1[0].status, "pending");
      const s2 = await suggestProject(p.id, A);
      const pending = getProjectDetail(p.id, A).suggestions.filter((x) => x.status === "pending");
      assert.deepEqual(pending.map((x) => x.id), [s2[0].id], "yeniden önerince bekleyenler yığılmaz");
      // reddet -> dismissed, geri al -> pending
      setSuggestionStatus(p.id, s2[0].id, "dismissed", A);
      assert.equal(getProjectDetail(p.id, A).suggestions.find((x) => x.id === s2[0].id)!.status, "dismissed");
      assert.equal(await status(applySuggestions(p.id, [s2[0].id], A)), 400, "reddedilmiş öneri toplu uygulanamaz");
      setSuggestionStatus(p.id, s2[0].id, "pending", A);
      assert.equal(getProjectDetail(p.id, A).suggestions.find((x) => x.id === s2[0].id)!.status, "pending", "geri alındı");
      assert.equal(await status(() => setSuggestionStatus(p.id, "yok-boyle-oneri", "dismissed", A)), 404);
      assert.equal(await status(applySuggestions(p.id, [], A)), 400, "boş seçim reddedilir");
      // başka projenin önerisi bu projeden değiştirilemez
      const q = createProject("Öneri-2", "", A);
      assert.equal(await status(() => setSuggestionStatus(q.id, s2[0].id, "dismissed", A)), 404, "öneri başka projeye ait");
      // tek öneriyi uygula: taslak üretir, kabulde 'applied', ikinci kez uygulanamaz
      const draft = await applySuggestion(p.id, s2[0].id, A);
      assert.ok(draft.structure.nodes.length > 1);
      acceptDraft(p.id, [], A);
      assert.equal(getProjectDetail(p.id, A).suggestions.find((x) => x.id === s2[0].id)!.status, "applied");
      assert.equal(await status(applySuggestion(p.id, s2[0].id, A)), 400, "uygulanmış öneri yeniden uygulanamaz");
      console.log("PASS Q-01: suggest (yığılmaz), reddet/geri al, bilinmeyen/yabancı öneri 404, tek ve toplu uygulama hata yolları");
    }

    // --- generate-prompt: dört biçim + delta ---
    {
      const p = createProject("Prompt", "", A);
      assert.equal(await status(generatePrompt(p.id, "master", A)), 400, "sürümsüz prompt reddedilir");
      await iterateProject(p.id, "bir", A);
      acceptDraft(p.id, [], A);
      for (const f of PROMPT_FORMATS.filter((x) => x !== "delta")) {
        const r = await generatePrompt(p.id, f, A);
        assert.ok(r.contentMarkdown.length > 0, `${f}: içerik boş`);
        assert.equal(r.format, f);
        assert.equal(r.versionNumber, 1);
        assert.equal(r.fromVersionNumber, null);
      }
      assert.ok(getProjectDetail(p.id, A).prompts.length >= 4, "üretilen promptlar kaydedildi");
      // delta: tek sürümle reddedilir
      assert.equal(await status(generatePrompt(p.id, "delta", A)), 400);
      await assert.rejects(generatePrompt(p.id, "delta", A), (e: unknown) => e instanceof ApiError && e.message === DELTA_NEEDS_TWO_VERSIONS);
      await editProject(p.id, [{ op: "add", kind: "node", item: { id: "mod-x", parentId: "root", type: "module", title: "X", description: "", priority: "medium", status: "planned" } }], undefined, A);
      const dl = await generatePrompt(p.id, "delta", A);
      assert.equal(dl.format, "delta");
      assert.equal(dl.versionNumber, 2);
      assert.equal(dl.fromVersionNumber, 1);
      const last = llm.requests.at(-1)!.body as { messages: { content: string }[] };
      assert.ok(JSON.stringify(last.messages).includes("mod-x"), "delta isteği eklenen düğümü içerir");
      assert.equal(await status(generatePrompt(p.id, "delta", A, { fromVersion: 2, toVersion: 2 })), 400, "başlangıç >= bitiş");
      assert.equal(await status(generatePrompt(p.id, "delta", A, { fromVersion: 1, toVersion: 9 })), 404, "olmayan sürüm");
      assert.equal(await status(generatePrompt(p.id, "delta", A, { fromVersion: 0, toVersion: 2 })), 400);
      // model hatası: kayıt bırakılmaz
      const before = count("generated_prompts", p.id);
      llm.setScenario("flaky-503", 0, { fail: 20 });
      assert.notEqual(await status(generatePrompt(p.id, "master", A)), 0, "sürekli 503 hata verir");
      llm.setScenario("valid");
      assert.equal(count("generated_prompts", p.id), before, "başarısız üretim kayıt bırakmaz");
      console.log("PASS Q-01: generate-prompt master/phased/docs/all + delta (tek sürüm, aralık hataları, 404) ve model hatasında kayıt yok");
    }

    // --- yeniden adlandır / sil ---
    {
      const p = createProject("  Eski Ad  ", "  açıklama ", A);
      assert.equal(p.title, "Eski Ad");
      const r1 = renameProject(p.id, "  Yeni Ad ", undefined, A);
      assert.equal(r1.title, "Yeni Ad");
      assert.equal(r1.description, "açıklama", "açıklama verilmezse korunur");
      const r2 = renameProject(p.id, "   ", " yeni açıklama ", A);
      assert.equal(r2.title, "Yeni Ad", "boş başlık eskisini korur");
      assert.equal(r2.description, "yeni açıklama");
      assert.equal(listProjects("Yeni", A).length, 1);
      assert.equal(listProjects("Eski", A).length, 0, "arama yeni adı bulur");
      await iterateProject(p.id, "bir", A);
      acceptDraft(p.id, [], A);
      await analyzeProject(p.id, A);
      await suggestProject(p.id, A);
      await generatePrompt(p.id, "master", A);
      assert.ok(count("project_versions", p.id) === 1 && count("ai_analyses", p.id) === 1 && count("ai_suggestions", p.id) === 1 && count("generated_prompts", p.id) === 1);
      deleteProject(p.id, A);
      assert.equal(await status(() => getProjectDetail(p.id, A)), 404);
      for (const t of ["project_versions", "ai_analyses", "ai_suggestions", "generated_prompts", "pending_versions"]) assert.equal(count(t, p.id), 0, `${t} silindi (CASCADE)`);
      assert.equal(await status(() => deleteProject(p.id, A)), 404, "ikinci silme 404");
      console.log("PASS Q-01: yeniden adlandır (kırpma, boş başlık eskiyi korur), sil (ilişkili kayıtlar CASCADE)");
    }

    // --- kullanıcı yalıtımı ---
    {
      const p = createProject("Yalnız A", "gizli", A);
      await iterateProject(p.id, "bir", A);
      acceptDraft(p.id, [], A);
      const sug = (await suggestProject(p.id, A))[0];
      await iterateProject(p.id, "iki", A); // bekleyen taslak
      const denied: [string, () => unknown][] = [
        ["getProjectDetail", () => getProjectDetail(p.id, B)],
        ["renameProject", () => renameProject(p.id, "Ele geçirildi", undefined, B)],
        ["deleteProject", () => deleteProject(p.id, B)],
        ["iterateProject", () => iterateProject(p.id, "x", B)],
        ["acceptDraft", () => acceptDraft(p.id, [], B)],
        ["rejectDraft", () => rejectDraft(p.id, B)],
        ["editProject", () => editProject(p.id, [], undefined, B)],
        ["revertToVersion", () => revertToVersion(p.id, 1, B)],
        ["analyzeProject", () => analyzeProject(p.id, B)],
        ["suggestProject", () => suggestProject(p.id, B)],
        ["applySuggestion", () => applySuggestion(p.id, sug.id, B)],
        ["applySuggestions", () => applySuggestions(p.id, [sug.id], B)],
        ["setSuggestionStatus", () => setSuggestionStatus(p.id, sug.id, "dismissed", B)],
        ["generatePrompt", () => generatePrompt(p.id, "master", B)],
        ["exportProject", () => exportProject(getDb(), p.id, B)],
      ];
      for (const [name, fn] of denied) assert.equal(await status(fn), 404, `${name}: başka kullanıcının projesi 404 olmalı`);
      assert.deepEqual(listProjects(undefined, B).map((x) => x.id).filter((id) => id === p.id), [], "liste yabancı projeyi göstermez");
      assert.equal(listProjects("Yalnız", B).length, 0, "arama yabancı projeyi bulmaz");
      // hiçbir yabancı denemesi veriyi değiştirmedi
      const d = getProjectDetail(p.id, A);
      assert.equal(d.project.title, "Yalnız A");
      assert.ok(d.draft, "A'nın bekleyen taslağı yerinde");
      assert.equal(d.suggestions.find((x) => x.id === sug.id)!.status, "pending");
      deleteProject(p.id, A);
      console.log(`PASS Q-01: başka kullanıcının projesine ${denied.length} işlevden hiçbiri erişemedi (404); liste/arama yalıtılmış; veri değişmedi`);
    }

    // --- ayarlar: anahtar maskeli ---
    {
      const pub = publicSettings(getSettings(A));
      assert.equal(pub.hasApiKey, true);
      assert.equal(pub.apiKeyMasked, "SIR-••••HTAR", "maske: ilk 4 + •••• + son 4");
      assert.ok(!JSON.stringify(pub).includes(`SIR-${A}-ANAHTAR`), "ham anahtar herkese açık görünümde yok");
      assert.ok(!("apiKey" in pub));
      assert.equal(publicSettings(getSettings("hic-ayari-olmayan")).hasApiKey, false);
      console.log("PASS Q-01: publicSettings anahtarı maskeler (ham anahtar yok)");
    }
  } finally {
    await llm.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
