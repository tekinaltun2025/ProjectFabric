/** C-01: applyOps ve yama şeması birim testleri (LLM gerekmez). */
import assert from "node:assert/strict";
import { applyOps, opsSchema, patchResultSchema, validatePatch, resolveStructure, OpsError, type Op } from "../src/lib/ops";
import { computeProjectDiff } from "../src/lib/diff";
import { emptyStructure, normalizeStructure, type Structure } from "../src/lib/types";

const base = (): Structure => ({
  overview: { summary: "Özet", problem: "Sorun", targetAudience: "Kitle" },
  nodes: [
    { id: "root", parentId: null, type: "module", title: "Kök", description: "", priority: "high", status: "planned" },
    { id: "mod-a", parentId: "root", type: "module", title: "A", description: "a", priority: "medium", status: "planned" },
    { id: "feat-a1", parentId: "mod-a", type: "feature", title: "A1", description: "a1", priority: "low", status: "in_progress" },
  ],
  edges: [{ id: "e1", source: "mod-a", target: "feat-a1", label: "içerir" }],
  techDecisions: [{ id: "td1", title: "SQLite", rationale: "kolay" }],
});
const node = (id: string, parentId = "root") => ({ id, parentId, type: "feature" as const, title: id, description: "", priority: "medium" as const, status: "planned" as const });
const problems = (fn: () => unknown): string[] => {
  try { fn(); } catch (e) { assert.ok(e instanceof OpsError, `OpsError bekleniyordu: ${e}`); return (e as OpsError).problems; }
  assert.fail("OpsError fırlatılmalıydı");
};
const parse = (ops: unknown[]) => opsSchema.parse(ops);

// 1) ekle
{
  const prev = base();
  const snap = JSON.stringify(prev);
  const out = applyOps(prev, [
    { op: "add", kind: "node", item: node("feat-yeni", "mod-a") },
    { op: "add", kind: "edge", item: { id: "e2", source: "feat-yeni", target: "feat-a1", label: "" } },
    { op: "add", kind: "techDecision", item: { id: "td2", title: "Next", rationale: "" } },
  ]);
  assert.equal(out.nodes.length, 4);
  assert.equal(out.edges.length, 2);
  assert.equal(out.techDecisions.length, 2);
  assert.equal(JSON.stringify(prev), snap, "girdi değişmemeli (saf işlev)");
  console.log("PASS 1: add node/edge/techDecision; girdi değişmedi");
}

// 2) güncelle: yalnız değişen alanlar; diğerleri aynen kalır
{
  const out = applyOps(base(), [{ op: "update", kind: "node", id: "feat-a1", changes: { status: "done" } }]);
  const n = out.nodes.find((x) => x.id === "feat-a1")!;
  assert.equal(n.status, "done");
  assert.deepEqual({ ...n, status: "in_progress" }, base().nodes[2], "diğer alanlar aynen");
  const e = applyOps(base(), [{ op: "update", kind: "edge", id: "e1", changes: { label: "yeni" } }]);
  assert.deepEqual(e.edges[0], { id: "e1", source: "mod-a", target: "feat-a1", label: "yeni" });
  const t = applyOps(base(), [{ op: "update", kind: "techDecision", id: "td1", changes: { rationale: "r" } }]);
  assert.deepEqual(t.techDecisions[0], { id: "td1", title: "SQLite", rationale: "r" });
  const o = applyOps(base(), [], { summary: "Yeni özet" });
  assert.deepEqual(o.overview, { summary: "Yeni özet", problem: "Sorun", targetAudience: "Kitle" });
  console.log("PASS 2: update yalnız verilen alanı değiştirir; overview kısmi birleşir");
}

// 3) sil
{
  const out = applyOps(base(), [{ op: "remove", kind: "node", id: "feat-a1" }]);
  assert.ok(!out.nodes.some((n) => n.id === "feat-a1"));
  const norm = normalizeStructure(out, "T");
  assert.equal(norm.edges.length, 0, "silinen düğümün kenarı normalize ile düşer");
  const out2 = applyOps(base(), [{ op: "remove", kind: "edge", id: "e1" }, { op: "remove", kind: "techDecision", id: "td1" }]);
  assert.equal(out2.edges.length + out2.techDecisions.length, 0);
  console.log("PASS 3: remove node/edge/techDecision");
}

// 4) hatalı ID'ler
{
  assert.match(problems(() => applyOps(base(), [{ op: "update", kind: "node", id: "yok", changes: { title: "x" } }]))[0], /bilinmeyen ID/);
  assert.match(problems(() => applyOps(base(), [{ op: "remove", kind: "edge", id: "yok" }]))[0], /bilinmeyen ID/);
  assert.match(problems(() => applyOps(base(), [{ op: "add", kind: "node", item: node("mod-a") }]))[0], /zaten var/);
  assert.match(problems(() => applyOps(base(), [{ op: "remove", kind: "node", id: "root" }]))[0], /kök düğüm silinemez/);
  // aynı ID farklı türde sorun değil: "e1" bir kenar, düğüm olarak bilinmiyor
  assert.match(problems(() => applyOps(base(), [{ op: "update", kind: "node", id: "e1", changes: { title: "x" } }]))[0], /bilinmeyen ID/);
  console.log("PASS 4: bilinmeyen ID'ye update/remove, var olan ID'ye add, kök silme reddedilir");
}

// 5) çakışan işlemler
{
  const p = problems(() => applyOps(base(), [
    { op: "update", kind: "node", id: "mod-a", changes: { title: "x" } },
    { op: "remove", kind: "node", id: "mod-a" },
  ]));
  assert.ok(p.some((m) => /çakışma/.test(m)));
  const p2 = problems(() => applyOps(base(), [
    { op: "add", kind: "node", item: node("yeni") },
    { op: "add", kind: "node", item: node("yeni") },
  ]));
  assert.ok(p2.some((m) => /çakışma/.test(m)));
  const p3 = problems(() => applyOps(base(), [{ op: "remove", kind: "node", id: "feat-a1" }, { op: "add", kind: "node", item: node("feat-a1") }]));
  assert.ok(p3.length > 0);
  console.log("PASS 5: aynı öğeye çakışan işlemler reddedilir");
}

// 6) referanslar
{
  assert.match(problems(() => applyOps(base(), [{ op: "add", kind: "node", item: node("n", "yok-ebeveyn") }]))[0], /parentId/);
  assert.match(problems(() => applyOps(base(), [{ op: "add", kind: "edge", item: { id: "e9", source: "mod-a", target: "yok", label: "" } }]))[0], /target/);
  assert.match(problems(() => applyOps(base(), [{ op: "update", kind: "node", id: "feat-a1", changes: { parentId: "feat-a1" } }]))[0], /kendisi/);
  // aynı yanıtta eklenen düğüm ebeveyn/kenar ucu olabilir
  const ok = applyOps(base(), [
    { op: "add", kind: "node", item: node("mod-b") },
    { op: "add", kind: "node", item: node("feat-b1", "mod-b") },
    { op: "add", kind: "edge", item: { id: "e5", source: "feat-b1", target: "mod-b", label: "" } },
  ]);
  assert.equal(ok.nodes.length, 5);
  // silinen düğüme yeni kenar bağlanamaz
  assert.ok(problems(() => applyOps(base(), [
    { op: "remove", kind: "node", id: "feat-a1" },
    { op: "add", kind: "edge", item: { id: "e8", source: "mod-a", target: "feat-a1", label: "" } },
  ])).length > 0);
  console.log("PASS 6: var olmayan ebeveyn/kenar ucu reddedilir; aynı yanıttaki yeni düğümler geçerli");
}

// 7) şema: ham dizi -> Op[]; hatalı biçimlerde açık yol + ileti
{
  const good = parse([
    { op: "add", kind: "node", item: { id: "x", parentId: "root", type: "feature", title: "X" } },
    { op: "update", kind: "node", id: "mod-a", changes: { title: "B" } },
    { op: "remove", kind: "edge", id: "e1" },
  ]);
  assert.equal(good.length, 3);
  assert.equal((good[0] as Extract<Op, { op: "add"; kind: "node" }>).item.priority, "medium", "add içinde varsayılanlar uygulanır");
  assert.deepEqual((good[1] as { changes: object }).changes, { title: "B" }, "update'e varsayılan eklenmez");
  const bad = patchResultSchema.safeParse({ changeSummary: "s", ops: [{ op: "update", kind: "node", id: "a", changes: {} }, { op: "add", kind: "node", item: { id: "y" } }, { op: "zıpla", kind: "node" }, 5] });
  assert.ok(!bad.success);
  const msgs = bad.success ? [] : bad.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  assert.ok(msgs.some((m) => m.startsWith("ops.0.changes:")), msgs.join("|"));
  assert.ok(msgs.some((m) => m.startsWith("ops.1.item.")), msgs.join("|"));
  assert.ok(msgs.some((m) => m.startsWith("ops.2:")), msgs.join("|"));
  assert.ok(msgs.some((m) => m.startsWith("ops.3:")), msgs.join("|"));
  assert.ok(patchResultSchema.safeParse({ changeSummary: "s", ops: [] }).success, "boş ops şemadan geçer");
  assert.throws(() => validatePatch(base(), { ops: [] }), /hiçbir değişiklik/);
  validatePatch(base(), { ops: [], overview: { summary: "x" } });
  console.log("PASS 7: opsSchema hata yolları açık; varsayılanlar yalnız add'de");
}

// 8) hat: applyOps -> normalize -> diff
{
  const prev = base();
  const patch = { ops: parse([
    { op: "add", kind: "node", item: { id: "feat-yeni", parentId: "mod-a", type: "feature", title: "Yeni" } },
    { op: "update", kind: "node", id: "mod-a", changes: { description: "güncel" } },
    { op: "remove", kind: "node", id: "feat-a1" },
  ]), overview: { summary: "Yeni" } };
  const none = resolveStructure(prev, patch, new Set(), "T");
  assert.ok(none.nodes.some((n) => n.id === "feat-a1"), "onaysız silme uygulanmaz");
  const d0 = computeProjectDiff(prev, none);
  assert.deepEqual([d0.added.nodes, d0.modified.nodes, d0.removed.nodes], [["feat-yeni"], ["mod-a"], []]);
  assert.equal(d0.overviewChanged, true);
  const yes = resolveStructure(prev, patch, new Set(["node:feat-a1"]), "T");
  const d1 = computeProjectDiff(prev, yes);
  assert.deepEqual(d1.removed.nodes, ["feat-a1"]);
  assert.deepEqual(d1.removed.edges, ["e1"], "silinen düğümün kenarı da kalkar");
  assert.equal(prev.nodes.length, 3, "prev değişmedi");
  // Ebeveyn silinirse çocuğu köke bağlanır; çocuğun kendi alanı dokunulmadıysa eski ebeveyn referansı hata sayılmaz.
  const orphan = resolveStructure(prev, { ops: parse([{ op: "remove", kind: "node", id: "mod-a" }, { op: "update", kind: "node", id: "feat-a1", changes: { status: "done" } }]) }, new Set(["node:mod-a"]), "T");
  assert.equal(orphan.nodes.find((n) => n.id === "feat-a1")!.parentId, "root");
  // v1: boş yapı + tümü add
  const v1 = resolveStructure(emptyStructure("T"), { ops: parse([{ op: "add", kind: "node", item: { id: "m1", parentId: "root", type: "module", title: "M1" } }]) }, new Set(), "T");
  assert.equal(computeProjectDiff(null, v1).counts.added, 2);
  console.log("PASS 8: onaysız silme uygulanmaz, onaylı silme uygulanır; fark kodla hesaplanır; v1 tümü add");
}
