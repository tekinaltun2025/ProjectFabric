/**
 * U-01 elle düzenleme (LLM'siz tek sürüm) ve U-03 skor trendi. Sahte LLM'e hiç istek gitmediği kanıtlanır.
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = tmpDbFile("studio-test-edit");

import { startFakeLlm } from "./fake-llm";
import { getDb } from "../src/lib/db";
import { saveSettings } from "../src/lib/settings";
import { ApiError } from "../src/lib/api-utils";
import { createProject, iterateProject, acceptDraft, editProject, analyzeProject, listProjects, getVersions } from "../src/lib/projects";
import { nodesToOps, makeNodeId, removeNodeFromWork, descendantIds, editSummary } from "../src/lib/edit-ops";
import type { StructureNode } from "../src/lib/types";
import { tmpDbFile } from "./tmp";

const sqlite = () => (getDb() as unknown as { $client: import("better-sqlite3").Database }).$client;
const n = (id: string, parentId: string | null = "root"): StructureNode => ({ id, parentId, type: "feature", title: id, description: "", priority: "medium", status: "planned" });

// --- saf yardımcılar ---
{
  assert.equal(makeNodeId("Ödeme Ekranı", []), "odeme-ekrani");
  assert.equal(makeNodeId("  İş Kuralı: Şifre/Çğ!  ", []), "is-kurali-sifre-cg");
  assert.equal(makeNodeId("Ödeme Ekranı", ["odeme-ekrani"]), "odeme-ekrani-2");
  assert.equal(makeNodeId("Ödeme Ekranı", ["odeme-ekrani", "odeme-ekrani-2"]), "odeme-ekrani-3");
  assert.equal(makeNodeId("???", []), "dugum");
  const base = [n("root", null), n("a"), n("b", "a"), n("c", "b")];
  assert.deepEqual([...descendantIds(base, "a")].sort(), ["b", "c"]);
  const work = removeNodeFromWork(base, "a");
  assert.equal(work.find((x) => x.id === "b")!.parentId, "root");
  assert.equal(work.find((x) => x.id === "c")!.parentId, "b");
  const w2 = work.map((x) => (x.id === "c" ? { ...x, status: "done" as const } : x)).concat(n("yeni"));
  const ops = nodesToOps(base, w2);
  assert.deepEqual(ops.map((o) => `${o.op}:${o.kind}:${"id" in o ? o.id : o.item.id}`).sort(), ["add:node:yeni", "remove:node:a", "update:node:b", "update:node:c"]);
  assert.equal(editSummary({ added: 1, modified: 2, removed: 0 }), "2 düğüm değişti, 1 eklendi");
  console.log("PASS: makeNodeId (Türkçe, çakışma eki), removeNodeFromWork, nodesToOps");
}

(async () => {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings("local", { provider: "custom", baseUrl: LLM_URL, apiKey: "", modelName: "fake-model", temperature: 0 });
    const p = createProject("Düzenleme", "");
    await assert.rejects(editProject(p.id, [], undefined), (e: unknown) => e instanceof ApiError && e.status === 400, "sürümsüz projede düzenleme 400");
    await iterateProject(p.id, "bir");
    const v1 = acceptDraft(p.id, []);
    const modId = v1.structure.nodes.find((x) => x.id !== "root")!.id;
    const llmCalls = llm.requests.length;

    // 1) durumu "yapıldı" yap -> yeni sürümde "değişti"; LLM'e istek yok
    const v2 = await editProject(p.id, [{ op: "update", kind: "node", id: modId, changes: { status: "done" } }], undefined);
    assert.equal(v2.versionNumber, 2);
    assert.deepEqual(v2.diff.modified.nodes, [modId]);
    assert.equal(v2.diff.counts.added + v2.diff.counts.removed, 0);
    assert.ok(v2.userInput.startsWith("[Elle düzenleme] "), v2.userInput);
    assert.equal(v2.userInput, "[Elle düzenleme] 1 düğüm değişti");
    assert.equal(v2.structure.nodes.find((x) => x.id === modId)!.status, "done");
    assert.equal(llm.requests.length, llmCalls, "elle düzenleme LLM'e istek göndermemeli");
    assert.equal((sqlite().prepare("SELECT current_version_number n FROM projects WHERE id=?").get(p.id) as { n: number }).n, 2);
    console.log("PASS U-01: durum 'done' -> v2'de 'değişti', LLM isteği yok:", v2.userInput);

    // 2) alt düğüm ekle + silme: çocuklar köke bağlanır; kullanıcının silmesi doğrudan uygulanır
    const v3 = await editProject(p.id, [
      { op: "add", kind: "node", item: n("alt-1", modId) },
      { op: "add", kind: "node", item: n("alt-2", "alt-1") },
    ], undefined);
    assert.deepEqual(v3.diff.added.nodes.sort(), ["alt-1", "alt-2"]);
    const v4 = await editProject(p.id, [
      { op: "remove", kind: "node", id: "alt-1" },
      { op: "update", kind: "node", id: "alt-2", changes: { parentId: "root" } },
    ], undefined);
    assert.deepEqual(v4.diff.removed.nodes, ["alt-1"]);
    assert.equal(v4.structure.nodes.find((x) => x.id === "alt-2")!.parentId, "root");
    // yalnız remove: çocuk normalizeStructure ile köke bağlanır
    await editProject(p.id, [{ op: "add", kind: "node", item: n("kapsayici", "root") }, { op: "add", kind: "node", item: n("cocuk", "kapsayici") }], undefined);
    const v6 = await editProject(p.id, [{ op: "remove", kind: "node", id: "kapsayici" }], undefined);
    assert.equal(v6.structure.nodes.find((x) => x.id === "cocuk")!.parentId, "root", "silinen düğümün çocuğu köke bağlanır");
    assert.equal(v6.versionNumber, 6);
    assert.equal(llm.requests.length, llmCalls);
    console.log("PASS U-01: alt düğüm ekleme, silme, çocukların köke bağlanması");

    // 3) hata yolları: kök silme, bilinmeyen ID, değişiklik yok, taslak varken 409
    const rejects = (ops: Parameters<typeof editProject>[1], status: number, re?: RegExp) =>
      assert.rejects(editProject(p.id, ops, undefined), (e: unknown) => e instanceof ApiError && e.status === status && (!re || re.test(e.message)));
    await rejects([{ op: "remove", kind: "node", id: "root" }], 400, /kök düğüm silinemez/);
    await rejects([{ op: "update", kind: "node", id: "yok-boyle", changes: { title: "x" } }], 400, /bilinmeyen ID/);
    await rejects([{ op: "add", kind: "node", item: n("cocuk") }], 400, /zaten var/);
    await rejects([{ op: "update", kind: "node", id: modId, changes: { status: "done" } }], 400, /değişiklik yok/);
    assert.equal(getVersions(p.id).length, 6, "hatalı denemeler sürüm yazmadı");
    await iterateProject(p.id, "taslak");
    await rejects([{ op: "update", kind: "node", id: modId, changes: { status: "planned" } }], 409, /kabul edin ya da reddedin/);
    assert.equal(llm.requests.length, llmCalls + 1, "yalnız taslak üretimi LLM'e gitti");
    console.log("PASS U-01: kök silme, bilinmeyen ID, çakışan add, değişiklik yok -> 400; taslak varken 409");
    acceptDraft(p.id, []);

    // --- U-03: skor trendi ---
    const q = createProject("Trend", "");
    await iterateProject(q.id, "bir"); acceptDraft(q.id, []);
    await analyzeProject(q.id);
    await iterateProject(q.id, "iki"); acceptDraft(q.id, []);
    await analyzeProject(q.id);
    await analyzeProject(q.id); // aynı sürümde ikinci analiz: tek nokta
    const trend = listProjects().find((x) => x.id === q.id)!.scoreTrend;
    assert.deepEqual(trend, [{ version: 1, score: 50 }, { version: 2, score: 50 }]);
    assert.deepEqual(listProjects().find((x) => x.id === p.id)!.scoreTrend, []);
    console.log("PASS U-03: scoreTrend sürüm başına tek nokta, analizsiz proje boş");
  } finally {
    await llm.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
