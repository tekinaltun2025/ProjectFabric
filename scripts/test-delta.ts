/**
 * U-04 fark promptu: saf girdi işlevi (buildDeltaInput) ve sahte LLM'e giden istek gövdesi.
 * Kabul: değişmemiş düğümler iş olarak listelenmez (açıklamaları prompta girmez).
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = tmpDbFile("studio-test-delta");

import { startFakeLlm } from "./fake-llm";
import { buildDeltaInput } from "../src/lib/delta";
import { getDb } from "../src/lib/db";
import { saveSettings } from "../src/lib/settings";
import { ApiError } from "../src/lib/api-utils";
import { createProject, iterateProject, acceptDraft, editProject, generatePrompt, getProjectDetail, DELTA_NEEDS_TWO_VERSIONS } from "../src/lib/projects";
import type { Structure, StructureNode } from "../src/lib/types";
import { tmpDbFile } from "./tmp";

const node = (id: string, over: Partial<StructureNode> = {}): StructureNode => ({
  id, parentId: "root", type: "feature", title: `Başlık ${id}`, description: `AÇIKLAMA-${id}`, priority: "medium", status: "planned", ...over,
});
const struct = (nodes: StructureNode[], extra: Partial<Structure> = {}): Structure => ({
  overview: { summary: "s", problem: "p", targetAudience: "t" },
  nodes: [node("root", { parentId: null, type: "module", description: "AÇIKLAMA-root" }), ...nodes],
  edges: [], techDecisions: [], ...extra,
});

// --- saf işlev ---
{
  const from = struct([node("degismeyen"), node("degisen"), node("silinen")], {
    edges: [{ id: "e1", source: "degisen", target: "degismeyen", label: "kullanır" }, { id: "e2", source: "degismeyen", target: "root", label: "" }, { id: "e3", source: "silinen", target: "root", label: "x" }],
    techDecisions: [{ id: "td1", title: "SQLite", rationale: "eski gerekçe" }, { id: "td2", title: "Değişmeyen karar", rationale: "DEGISMEZ-GEREKCE" }],
  });
  const to = struct([node("degismeyen"), node("degisen", { status: "done", title: "Yeni başlık" }), node("yeni", { description: "YENI-ACIKLAMA" })], {
    edges: [{ id: "e1", source: "degisen", target: "degismeyen", label: "kullanır" }, { id: "e2", source: "degismeyen", target: "root", label: "" }],
    techDecisions: [{ id: "td1", title: "SQLite", rationale: "yeni gerekçe" }, { id: "td2", title: "Değişmeyen karar", rationale: "DEGISMEZ-GEREKCE" }],
  });
  const d = buildDeltaInput(from, to);
  assert.deepEqual(d.added.nodes.map((x) => x.id), ["yeni"]);
  assert.equal(d.added.nodes[0].description, "YENI-ACIKLAMA", "eklenenin tam içeriği");
  assert.deepEqual(d.modified.nodes.map((x) => x.after.id), ["degisen"]);
  assert.equal(d.modified.nodes[0].before.status, "planned");
  assert.equal(d.modified.nodes[0].after.status, "done");
  assert.deepEqual(d.removed.nodes, [{ id: "silinen", type: "feature", title: "Başlık silinen" }]);
  assert.deepEqual(d.removed.edges.map((e) => e.id), ["e3"]);
  assert.deepEqual(d.impactedConnections.map((e) => e.id).sort(), ["e1", "e3"], "değişen düğüme dokunan + kaldırılan bağlantı");
  assert.deepEqual(d.modified.techDecisions.map((x) => x.after.id), ["td1"]);
  assert.equal(d.overview.changed, false);
  assert.deepEqual(d.context.map((c) => c.id), ["root", "degismeyen", "degisen", "yeni"]);
  const json = JSON.stringify(d);
  assert.ok(!json.includes("AÇIKLAMA-degismeyen"), "değişmemiş düğümün açıklaması girdide yok");
  assert.ok(!json.includes("AÇIKLAMA-root"), "değişmemiş kökün açıklaması girdide yok");
  assert.ok(!json.includes("DEGISMEZ-GEREKCE"), "değişmemiş teknik karar girdide yok");
  assert.ok(!json.includes("AÇIKLAMA-silinen"), "kaldırılanın açıklaması gerekmez");
  assert.deepEqual(d.counts, { added: 1, modified: 2, removed: 2 });
  // aynı yapı: iş yok
  const same = buildDeltaInput(from, from);
  assert.deepEqual(same.counts, { added: 0, modified: 0, removed: 0 });
  assert.equal(same.added.nodes.length + same.modified.nodes.length + same.removed.nodes.length, 0);
  console.log("PASS U-04: buildDeltaInput — yalnız eklenen/değişen/kaldırılan; değişmemiş açıklamalar girdide yok");
}

(async () => {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings("local", { provider: "custom", baseUrl: LLM_URL, apiKey: "", modelName: "fake-model", temperature: 0 });
    const p = createProject("Fark", "");
    // tek sürüm / sürümsüz: anlaşılır hata
    await assert.rejects(generatePrompt(p.id, "delta"), /v1/);
    await iterateProject(p.id, "bir"); const v1 = acceptDraft(p.id, []);
    const A = v1.structure.nodes.find((x) => x.id !== "root")!.id;
    await assert.rejects(generatePrompt(p.id, "delta"), (e: unknown) => e instanceof ApiError && e.status === 400 && e.message === DELTA_NEEDS_TWO_VERSIONS);
    // v2: A'nın açıklaması belirgin bir değerle; v3 ve v4 hep başka şeyleri değiştirir
    await editProject(p.id, [{ op: "update", kind: "node", id: A, changes: { description: "BU-ACIKLAMA-ASLA-PROMPTA-GIRMEMELI" } }], undefined);
    await assert.rejects(generatePrompt(p.id, "delta", "local", { fromVersion: 0 }), (e: unknown) => e instanceof ApiError && e.message === DELTA_NEEDS_TWO_VERSIONS);
    await editProject(p.id, [{ op: "add", kind: "node", item: node("yeni-ozellik", { parentId: A, description: "YENI-OZELLIK-TAM-ICERIK" }) }], undefined);
    await editProject(p.id, [{ op: "update", kind: "node", id: "yeni-ozellik", changes: { status: "done" } }], undefined);
    // v2 -> v4
    llm.reset();
    const pr = await generatePrompt(p.id, "delta", "local", { fromVersion: 2, toVersion: 4 });
    assert.equal(pr.format, "delta");
    assert.equal(pr.versionNumber, 4);
    assert.equal(pr.fromVersionNumber, 2);
    assert.equal(llm.requests.length, 1);
    const body = JSON.stringify(llm.requests[0].body);
    const msgs = (llm.requests[0].body as { messages: { role: string; content: string }[] }).messages;
    assert.match(msgs[0].content, /YALNIZ bu farkı uygula/);
    assert.match(msgs[0].content, /yeniden yazma/);
    assert.ok(body.includes("YENI-OZELLIK-TAM-ICERIK"), "eklenen düğümün tam içeriği gitti");
    assert.ok(!body.includes("BU-ACIKLAMA-ASLA-PROMPTA-GIRMEMELI"), "değişmemiş düğümün açıklaması isteğe girmedi");
    assert.ok(msgs[1].content.includes('"status": "done"'), "eklenen düğüm yeni hâliyle (done) gitti");
    assert.ok(msgs[1].content.includes(`"id":"${A}"`), "bağlam: kimlik, tür, başlık");
    assert.match(msgs[1].content, /v2 → v4/);
    // varsayılanlar: from = to-1, to = son
    llm.reset();
    const d2 = await generatePrompt(p.id, "delta");
    assert.equal(d2.versionNumber, 4);
    assert.equal(d2.fromVersionNumber, 3);
    const d3 = await generatePrompt(p.id, "delta", "local", { toVersion: 3 });
    assert.equal(d3.fromVersionNumber, 2);
    await assert.rejects(generatePrompt(p.id, "delta", "local", { fromVersion: 3, toVersion: 3 }), (e: unknown) => e instanceof ApiError && e.status === 400);
    await assert.rejects(generatePrompt(p.id, "delta", "local", { fromVersion: 2, toVersion: 9 }), (e: unknown) => e instanceof ApiError && e.status === 404);
    // diğer formatlar etkilenmez; ayrıntıda from görünür
    const m = await generatePrompt(p.id, "master");
    assert.equal(m.fromVersionNumber, null);
    const detail = getProjectDetail(p.id);
    assert.deepEqual(detail.prompts.filter((x) => x.format === "delta").map((x) => [x.fromVersionNumber, x.versionNumber]).sort(), [[2, 3], [2, 4], [3, 4]]);
    const col = (getDb() as unknown as { $client: import("better-sqlite3").Database }).$client
      .prepare("SELECT COUNT(*) n FROM generated_prompts WHERE from_version_id IS NOT NULL").get() as { n: number };
    assert.equal(col.n, 3);
    console.log("PASS U-04: sahte LLM isteğinde değişmemiş açıklama yok, eklenen tam içerik var; varsayılan aralık; hata yolları; from_version_id saklanır");
  } finally {
    await llm.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
