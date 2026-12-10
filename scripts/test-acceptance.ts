/**
 * T-01 kabul ölçütleri ve T-04 "doğrulandı" durumu: parmak izi, ops, elle düzenleme, fark girdisi, model doğrulaması,
 * "verified" yalnız uygulama tarafından atanır, içerik değişince verified -> done. Sahte LLM'e (3101) gider.
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = tmpDbFile("studio-test-acc");

import { startFakeLlm } from "./fake-llm";
import { saveSettings } from "../src/lib/settings";
import { ApiError } from "../src/lib/api-utils";
import { computeProjectDiff, nodeFingerprint } from "../src/lib/diff";
import { applyOps, opsSchema, validatePatch, OpsError, type Op } from "../src/lib/ops";
import { demoteVerified, nodesToOps } from "../src/lib/edit-ops";
import { buildDeltaInput } from "../src/lib/delta";
import { buildIterateMessages } from "../src/lib/llm/prompts";
import { buildTaskText } from "../src/lib/runs/task";
import { createProject, iterateProject, acceptDraft, editProject } from "../src/lib/projects";
import { acceptanceOf, emptyStructure, nodeStatusSchema, structureSchema, type Structure, type StructureNode } from "../src/lib/types";
import { tmpDbFile } from "./tmp";

const n = (id: string, over: Partial<StructureNode> = {}): StructureNode => ({ id, parentId: "root", type: "feature", title: id, description: "", priority: "medium", status: "planned", ...over });
const S = (...nodes: StructureNode[]): Structure => ({ overview: { summary: "", problem: "", targetAudience: "" }, nodes: [n("root", { parentId: null, type: "module" }), ...nodes], edges: [], techDecisions: [] });
const parse = (raw: unknown[]) => opsSchema.parse(raw);

// 1) parmak izi: eksik alan ile [] aynı; ölçüt değişince fark
{
  const a = n("x");
  assert.equal(nodeFingerprint(a), nodeFingerprint({ ...a, acceptance: [] }));
  assert.notEqual(nodeFingerprint(a), nodeFingerprint({ ...a, acceptance: ["Girdi X ise sonuç Y olur"] }));
  const prev = S(n("a"), n("b"));
  const next = S(n("a", { acceptance: [] }), n("b", { acceptance: ["Geçerli girdi ile kayıt eklenir"] }));
  const d = computeProjectDiff(prev, next);
  assert.deepEqual(d.modified.nodes, ["b"], "yalnız ölçüt eklenen düğüm 'değişti'");
  assert.equal(d.counts.modified, 1);
  assert.equal(computeProjectDiff(prev, S(n("a", { acceptance: [] }), n("b", { acceptance: [] }))).counts.modified, 0);
  assert.deepEqual(acceptanceOf(a), []);
  console.log("PASS T-01: eksik alan = [] (parmak izi), ölçüt değişimi 'değişti'");
}

// 2) şema: varsayılan [] ve ops update (tam liste)
{
  const s = structureSchema.parse({ overview: {}, nodes: [{ id: "root", parentId: null, type: "module", title: "R" }] });
  assert.deepEqual(s.nodes[0].acceptance, []);
  const add = parse([{ op: "add", kind: "node", item: { id: "x", parentId: "root", type: "feature", title: "X" } }]);
  assert.deepEqual((add[0] as { item: StructureNode }).item.acceptance, []);
  const prev = S(n("a", { acceptance: ["bir", "iki"] }));
  const out = applyOps(prev, parse([{ op: "update", kind: "node", id: "a", changes: { acceptance: ["yalnız bu"] } }]));
  assert.deepEqual(out.nodes.find((x) => x.id === "a")!.acceptance, ["yalnız bu"]);
  assert.deepEqual(prev.nodes[1].acceptance, ["bir", "iki"], "prev değişmedi");
  assert.throws(() => parse([{ op: "update", kind: "node", id: "a", changes: { acceptance: "tek metin" } }]));
  console.log("PASS T-01: şema varsayılanı, ops update acceptance tam liste");
}

// 3) elle düzenleme: nodesToOps ölçüt farkını üretir, eksik = [] fark sayılmaz
{
  const base = [n("a"), n("b", { acceptance: ["x ise y olur"] })];
  const same = nodesToOps(base, [n("a", { acceptance: [] }), n("b", { acceptance: ["x ise y olur"] })]);
  assert.equal(same.length, 0, "eksik alan ile [] düzenleme sayılmaz");
  const ops = nodesToOps(base, [n("a", { acceptance: ["yeni ölçüt metni"] }), n("b", { acceptance: [] })]);
  assert.deepEqual(ops.map((o) => (o as { changes: unknown }).changes), [{ acceptance: ["yeni ölçüt metni"] }, { acceptance: [] }]);
  console.log("PASS T-01: nodesToOps ölçüt farkı");
}

// 4) fark girdisi ve görev metninde ölçütler görünür
{
  const from = S(n("a"));
  const to = S(n("a", { acceptance: ["A için ölçüt bir"] }), n("b", { acceptance: ["B için ölçüt bir", "B için ölçüt iki"] }));
  const d = buildDeltaInput(from, to);
  assert.deepEqual(d.added.nodes[0].acceptance, ["B için ölçüt bir", "B için ölçüt iki"]);
  assert.deepEqual(d.modified.nodes[0].before.acceptance, []);
  assert.deepEqual(d.modified.nodes[0].after.acceptance, ["A için ölçüt bir"]);
  const t = buildTaskText(from, to, "P").text;
  assert.ok(t.includes("B için ölçüt iki") && t.includes("A için ölçüt bir"), t);
  console.log("PASS T-01: delta girdisi ve görev metni ölçütleri taşır");
}

// 5) model doğrulaması
{
  const base = S(n("a"));
  const feat = (acceptance: string[]): Op[] => parse([{ op: "add", kind: "node", item: { id: "f", parentId: "root", type: "feature", title: "F", acceptance } }]);
  assert.throws(() => validatePatch(base, { ops: feat([]) }), (e) => e instanceof OpsError && /en az 2 somut kabul ölçütü/.test(e.message));
  assert.throws(() => validatePatch(base, { ops: feat(["Geçerli uzun ölçüt bir", "kısa"]) }), OpsError, "çok kısa madde sayılmaz");
  validatePatch(base, { ops: feat(["Geçerli girdi ile kayıt oluşur", "Boş girdi ile hata gösterilir"]) });
  for (const type of ["rule", "screen"]) assert.throws(() => validatePatch(base, { ops: parse([{ op: "add", kind: "node", item: { id: "z", parentId: "root", type, title: "Z" } }]) }), OpsError, type);
  validatePatch(base, { ops: parse([{ op: "add", kind: "node", item: { id: "m", parentId: "root", type: "module", title: "M" } }]) }); // module/data_model/integration ölçütsüz olabilir
  validatePatch(base, { ops: parse([{ op: "update", kind: "node", id: "a", changes: { description: "var olan düğüme ölçüt zorunlu değil" } }]) });
  assert.throws(() => validatePatch(base, { ops: parse([{ op: "update", kind: "node", id: "a", changes: { status: "verified" } }]) }), (e) => e instanceof OpsError && /verified/.test(e.message));
  // ölçüt kapatılınca eksiklik hata değil; diğer kurallar sürer
  validatePatch(base, { ops: feat([]) }, { requireCriteria: false });
  assert.throws(() => validatePatch(base, { ops: parse([{ op: "update", kind: "node", id: "a", changes: { status: "verified" } }]) }, { requireCriteria: false }), OpsError);
  assert.throws(() => validatePatch(base, { ops: parse([{ op: "update", kind: "node", id: "yok", changes: { title: "x" } }]) }, { requireCriteria: false }), OpsError);
  const msgs = buildIterateMessages("P", base, "ekle").map((m) => m.content).join("\n");
  assert.ok(/KABUL ÖLÇÜTÜ KURALLARI/.test(msgs) && /"Çalışmalı"/.test(msgs) && /KENDİLİĞİNDEN/.test(msgs), "prompt ölçüt kurallarını içerir");
  assert.ok(/"acceptance": string\[\]/.test(msgs));
  console.log("PASS T-01: model feature/rule/screen eklerken >=2 ölçüt zorunlu, verified atayamaz, prompt kuralları var");
}

// 6) demoteVerified
{
  const prev = S(n("v", { status: "verified", acceptance: ["a b c d e f g h"] }), n("w", { status: "done" }));
  const demote = (changes: Record<string, unknown>, id = "v") => demoteVerified(prev, parse([{ op: "update", kind: "node", id, changes }]))[0] as { changes: Record<string, unknown> };
  assert.equal(demote({ title: "yeni" }).changes.status, "done");
  assert.equal(demote({ description: "yeni" }).changes.status, "done");
  assert.equal(demote({ acceptance: ["başka bir ölçüt metni"] }).changes.status, "done");
  assert.equal(demote({ acceptance: ["a b c d e f g h"] }).changes.status, undefined, "aynı ölçüt: değişiklik yok");
  assert.equal(demote({ priority: "high" }).changes.status, undefined, "öncelik içerik sayılmaz");
  assert.equal(demote({ title: "x", status: "planned" }).changes.status, "planned", "açık durum değişikliği korunur");
  assert.equal((demote({ title: "x" }, "w").changes as Record<string, unknown>).status, undefined, "verified olmayan düğüm etkilenmez");
  console.log("PASS T-04: içerik değişince verified -> done (açık durum, öncelik hariç)");
}

(async () => {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings("local", { provider: "custom", baseUrl: LLM_URL, apiKey: "", modelName: "fake-model", temperature: 0 });
    const p = createProject("Ölçüt", "");
    await iterateProject(p.id, "bir");
    acceptDraft(p.id, []);

    // 7) model ölçütsüz özellik ekler -> onarım turu -> ölçütlü gelir (2 istek)
    llm.setScenario("ops-feature-noacc");
    const before = llm.requests.length;
    const d = await iterateProject(p.id, "özellik ekle");
    assert.ok(llm.requests.length - before >= 2, "onarım turu yapılmalı");
    const added = d.structure.nodes.find((x) => x.type === "feature")!;
    assert.ok(acceptanceOf(added).length >= 2, "yeni özellik en az 2 ölçütle gelir");
    assert.equal(computeProjectDiff(null, d.structure).counts.added > 0, true);
    const v2 = acceptDraft(p.id, []);
    assert.deepEqual(v2.diff.added.nodes, [added.id]);
    assert.deepEqual(v2.diff.modified.nodes, [], "var olan düğümlerde 'değişti' gürültüsü yok");
    console.log("PASS T-01: sahte LLM ölçütsüz özellik ekleyince onarım turu, yeni özellik >=2 ölçütle geldi");

    // 7b) model HEP ölçütsüz döndürür: en çok BİR onarım turu, sonra ölçütsüz kabul (toplam tam 2 istek)
    llm.setScenario("ops-feature-never-acc");
    const p2 = createProject("Ölçütsüz", "");
    await iterateProject(p2.id, "bir");
    acceptDraft(p2.id, []);
    llm.setScenario("ops-feature-never-acc");
    const before2 = llm.requests.length;
    const d2 = await iterateProject(p2.id, "özellik ekle");
    assert.equal(llm.requests.length - before2, 2, "ölçüt için tek onarım turu: toplam 2 istek");
    const bare = d2.structure.nodes.find((x) => x.type === "feature")!;
    assert.deepEqual(acceptanceOf(bare), [], "ölçütsüz kabul edildi");
    acceptDraft(p2.id, []);
    console.log("PASS: model hep ölçütsüz dönünce ekleme başarılı, toplam 2 istek (1 onarım turu)");

    // 8) elle düzenleme: verified seçilemez; ölçüt değişince verified -> done; sürümde "değişti"
    const fid = added.id;
    await assert.rejects(editProject(p.id, [{ op: "update", kind: "node", id: fid, changes: { status: "verified" } }], undefined), (e: unknown) => e instanceof ApiError && e.status === 400 && /elle seçilemez/.test(e.message));
    await assert.rejects(editProject(p.id, [{ op: "add", kind: "node", item: { ...n("yeni-v"), status: "verified" } }], undefined), (e: unknown) => e instanceof ApiError && e.status === 400);
    const v3 = await editProject(p.id, [{ op: "update", kind: "node", id: fid, changes: { status: "verified" } }], undefined, "local", { allowVerified: true }); // yalnız uygulamanın kabul akışı
    assert.equal(v3.structure.nodes.find((x) => x.id === fid)!.status, "verified");
    const v4 = await editProject(p.id, [{ op: "update", kind: "node", id: fid, changes: { acceptance: ["Tek ölçüt değişti ve metni yeterince uzun"] } }], undefined);
    assert.equal(v4.structure.nodes.find((x) => x.id === fid)!.status, "done", "ölçüt değişince verified -> done");
    assert.deepEqual(v4.diff.modified.nodes, [fid]);
    const v5 = await editProject(p.id, [{ op: "update", kind: "node", id: fid, changes: { status: "done", priority: "high" } }], undefined);
    assert.equal(v5.structure.nodes.find((x) => x.id === fid)!.priority, "high");
    assert.ok(nodeStatusSchema.options.includes("verified"));
    console.log("PASS T-04: verified elle atanamaz (400), kabul akışıyla atanır, ölçüt değişince done'a düşer");
  } finally {
    await llm.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
