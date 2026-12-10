/**
 * Adım adım kodlama: adım planlayıcı (buildStepPlan) ve adım görev metni (buildStepTaskText). Saf işlevler; veritabanı ve süreç yok.
 */
import assert from "node:assert/strict";
import { buildStepPlan, MAX_STEP_NODES, type Step } from "../src/lib/runs/steps";
import { buildStepTaskText, buildTaskText, RESULT_START } from "../src/lib/runs/task";
import type { Structure, StructureNode } from "../src/lib/types";

const node = (id: string, over: Partial<StructureNode> = {}): StructureNode => ({
  id, parentId: "root", type: "feature", title: `Başlık ${id}`, description: "", priority: "medium", status: "planned", ...over,
});
const root = (over: Partial<StructureNode> = {}) => node("root", { parentId: null, type: "module", title: "Proje", description: "Proje kökü", priority: "high", ...over });
const struct = (nodes: StructureNode[], extra: Partial<Structure> = {}): Structure => ({
  overview: { summary: "özet", problem: "", targetAudience: "" }, nodes: [root(), ...nodes], edges: [], techDecisions: [], ...extra,
});
const ids = (steps: Step[]) => steps.map((s) => s.nodeIds);
const feats = (parent: string, n: number, prefix = parent) => Array.from({ length: n }, (_, i) => node(`${prefix}-f${i + 1}`, { parentId: parent }));

assert.equal(MAX_STEP_NODES, 5);

// --- modüle göre gruplama, grup sırası, grup içi tür sırası, derin torun ---
{
  const next = struct([
    node("a", { type: "module" }),
    node("a-s", { parentId: "a", type: "screen" }),
    node("a-f", { parentId: "a", type: "feature" }),
    node("a-d", { parentId: "a", type: "data_model" }),
    node("b", { type: "module" }),
    node("b-f", { parentId: "b" }),
    node("b-deep", { parentId: "b-f", type: "rule" }),
  ]);
  const { steps, skippedDone } = buildStepPlan(null, next, "Proje");
  assert.equal(skippedDone, 0);
  assert.deepEqual(steps.map((s) => s.title), ["Başlık a", "Başlık b"], "7 düğüm iki grup, birleşmez (toplam > 5)");
  assert.deepEqual(ids(steps), [["a", "a-d", "a-f", "a-s"], ["b", "b-deep", "b-f"]], "tür sırası: module, data_model, rule, feature, screen");
  assert.ok(steps.every((s) => s.removedIds.length === 0));
}

// --- kök düğüm değişince "Proje temeli" en başta ---
{
  const prev = struct([node("m", { type: "module" })]);
  const next = struct([node("m", { type: "module" }), node("yeni", { parentId: "m" })], {});
  next.nodes[0] = root({ title: "Yeni ad" });
  const { steps } = buildStepPlan(prev, next, "Proje");
  assert.equal(steps[0].nodeIds[0], "root");
  assert.ok(steps[0].title.startsWith("Proje temeli"), "kök grup en başta");
}

// --- 5'ten büyük grup dengeli bölünür: 7 -> 4+3, 11 -> 4+4+3 ---
for (const [n, sizes] of [[6, [3, 3]], [7, [4, 3]], [11, [4, 4, 3]], [5, [5]]] as [number, number[]][]) {
  const prev = struct([node("m", { type: "module" })]);
  const next = struct([node("m", { type: "module" }), ...feats("m", n)]);
  const { steps } = buildStepPlan(prev, next, "Proje");
  assert.deepEqual(steps.map((s) => s.nodeIds.length), sizes, `${n} düğüm`);
  if (sizes.length > 1) assert.deepEqual(steps.map((s) => s.title), sizes.map((_, i) => `Başlık m (${i + 1}/${sizes.length})`));
  else assert.equal(steps[0].title, "Başlık m", "bölünmeyen grupta (1/1) eki yok");
}

// --- küçük gruplar birleşir (toplam <= 5) ---
{
  const base = [node("g1", { type: "module" }), node("g2", { type: "module" }), node("g3", { type: "module" }), node("g4", { type: "module" })];
  const prev = struct(base);
  // g1: 2 düğüm, g2: 2, g3: 1, g4: 3
  const next = struct([...base, ...feats("g1", 2), ...feats("g2", 2), ...feats("g3", 1), ...feats("g4", 3)]);
  const { steps } = buildStepPlan(prev, next, "Proje");
  assert.deepEqual(steps.map((s) => s.title), ["Başlık g1 ve 2 bölüm daha", "Başlık g4"]);
  assert.deepEqual(steps.map((s) => s.nodeIds.length), [5, 3]);
  // iki grup: "A + B"
  const next2 = struct([...base, ...feats("g1", 2), ...feats("g3", 2)]);
  assert.deepEqual(buildStepPlan(prev, next2, "Proje").steps.map((s) => s.title), ["Başlık g1 + Başlık g3"]);
  // 3+3 birleşmez
  const next3 = struct([...base, ...feats("g1", 3), ...feats("g2", 3)]);
  assert.deepEqual(buildStepPlan(prev, next3, "Proje").steps.map((s) => s.title), ["Başlık g1", "Başlık g2"]);
}

// --- bölünmüş grubun parçaları birleşmeye girmez; sonraki küçük grup ayrı adım ---
{
  const base = [node("big", { type: "module" }), node("small", { type: "module" })];
  const next = struct([...base, ...feats("big", 6), ...feats("small", 1)]);
  const { steps } = buildStepPlan(struct(base), next, "Proje");
  assert.deepEqual(steps.map((s) => s.title), ["Başlık big (1/2)", "Başlık big (2/2)", "Başlık small"]);
  assert.deepEqual(steps.map((s) => s.nodeIds.length), [3, 3, 1]);
}

// --- done/verified eklenen düğüm atlanır; değişen düğüm done olsa da alınır ---
{
  const prev = struct([node("m", { type: "module" }), node("eski")]);
  const next = struct([
    node("m", { type: "module" }),
    node("eski", { status: "done" }), // değişti
    node("hazir1", { parentId: "m", status: "done" }),
    node("hazir2", { parentId: "m", status: "verified" }),
    node("is", { parentId: "m" }),
  ]);
  const { steps, skippedDone } = buildStepPlan(prev, next, "Proje");
  assert.equal(skippedDone, 2);
  const all = steps.flatMap((s) => s.nodeIds).sort();
  assert.deepEqual(all, ["eski", "is"]);
}

// --- kaldırılanlar en sonda; fark boşken boş dizi; her iş düğümü tam bir adımda ---
{
  const prev = struct([node("m", { type: "module" }), node("silinen", { parentId: "m" }), node("silinen2")]);
  const next = struct([node("m", { type: "module" }), ...feats("m", 9)]);
  const { steps } = buildStepPlan(prev, next, "Proje");
  const last = steps.at(-1)!;
  assert.deepEqual(last, { title: "Kaldırılanlar", nodeIds: [], removedIds: ["silinen", "silinen2"] });
  const flat = steps.slice(0, -1).flatMap((s) => s.nodeIds);
  assert.equal(flat.length, 9);
  assert.equal(new Set(flat).size, 9, "hiçbir düğüm iki adımda değil");
  assert.ok(steps.slice(0, -1).every((s) => s.nodeIds.length <= MAX_STEP_NODES && s.removedIds.length === 0));
  assert.deepEqual(buildStepPlan(next, next, "Proje"), { steps: [], skippedDone: 0 });
  const onlyRemoved = buildStepPlan(prev, struct([node("m", { type: "module" })]), "Proje").steps;
  assert.deepEqual(onlyRemoved.map((s) => s.title), ["Kaldırılanlar"]);
}

// --- döngü ve kopuk zincir çökmez ---
{
  const next = struct([node("x", { parentId: "y" }), node("y", { parentId: "x" }), node("yetim", { parentId: "yok" })]);
  const { steps } = buildStepPlan(null, next, "Proje");
  assert.deepEqual(steps.flatMap((s) => s.nodeIds).sort(), ["x", "y", "yetim"]);
}

// --- görev metni ---
{
  const prev = struct([node("m", { type: "module" })]);
  const next = struct(
    [
      node("m", { type: "module" }),
      node("a1", { parentId: "m", acceptance: ["a1 ölçütü"] }),
      node("a2", { parentId: "m" }),
      node("n", { type: "module" }),
      node("n1", { parentId: "n" }),
      node("n2", { parentId: "n" }),
      node("n3", { parentId: "n" }),
      node("n4", { parentId: "n" }),
      node("n5", { parentId: "n" }),
      node("n6", { parentId: "n" }),
    ],
    { edges: [{ id: "e1", source: "a1", target: "a2", label: "" }, { id: "e2", source: "n2", target: "n3", label: "" }], techDecisions: [{ id: "td", title: "SQLite", rationale: "basit" }] }
  );
  const { steps } = buildStepPlan(prev, next, "Proje");
  assert.deepEqual(ids(steps), [["a1", "a2"], ["n", "n1", "n2", "n3"], ["n4", "n5", "n6"]], "m grubu 2, n grubu 7 -> 4+3");

  const t1 = buildStepTaskText(prev, next, "Proje", steps, 1);
  assert.deepEqual(t1.nodeIds, steps[1].nodeIds, "nodeIds yalnız adımınkiler");
  assert.equal(t1.empty, false);
  assert.ok(t1.text.startsWith("# Görev: Proje — Adım 2/3: Başlık n (1/2)"));
  const section = (text: string, head: string) => text.match(new RegExp(`## ${head}[^\\n]*\\n[\\s\\S]*?(?=\\n## |$)`))?.[0] ?? "";
  const mine = section(t1.text, "Bu adımın düğümleri");
  for (const id of steps[1].nodeIds) assert.ok(mine.includes(`\`${id}\``), `${id} adımın düğümlerinde`);
  for (const id of ["a1", "a2", "n4", "n5", "n6"]) assert.ok(!mine.includes(`\`${id}\``), `${id} adımın düğümlerinde olmamalı`);
  const prior = section(t1.text, "Önceki adımlarda yapılanlar \\(yeniden yazma\\)");
  assert.ok(prior.includes("`a1`") && prior.includes("`a2`") && !prior.includes("`n4`"));
  const later = section(t1.text, "Sonraki adımlarda yapılacaklar \\(şimdi DOKUNMA\\)");
  assert.ok(later.includes("`n4`") && later.includes("`n6`") && !later.includes("`a1`"));
  assert.match(t1.text, /YALNIZ/);
  assert.ok(t1.text.includes(RESULT_START), "sonuç bloğu var");
  assert.ok(!t1.text.includes("Test yazma kuralları"), "adımda ölçüt yok: test kuralları yok");
  assert.ok(t1.text.includes("`n2` → `n3`") && !t1.text.includes("`a1` → `a2`"), "yalnız bu adıma değen bağlantı");
  assert.ok(t1.text.includes("## Teknik kararlar") && t1.text.includes("## Mevcut yapı (yalnız bağlam)"));

  const t0 = buildStepTaskText(prev, next, "Proje", steps, 0);
  assert.ok(!t0.text.includes("## Önceki adımlarda"), "ilk adımda önceki bölümü yok");
  assert.ok(t0.text.includes("## Sonraki adımlarda yapılacaklar") && t0.text.includes("Test yazma kuralları"));
  const t2 = buildStepTaskText(prev, next, "Proje", steps, 2);
  assert.ok(!t2.text.includes("## Sonraki adımlarda"), "son adımda sonraki bölümü yok");
  assert.deepEqual(t2.counts, { added: 3, modified: 0, removed: 0 });

  // değişen düğüm: alan farkı + güncel ölçütler
  const prev2 = struct([node("m", { type: "module" }), node("c", { parentId: "m", acceptance: ["eski"] })]);
  const next2 = struct([node("m", { type: "module" }), node("c", { parentId: "m", title: "Yeni ad", acceptance: ["yeni ölçüt"] })]);
  const s2 = buildStepPlan(prev2, next2, "Proje").steps;
  const tm = buildStepTaskText(prev2, next2, "Proje", s2, 0);
  assert.ok(tm.text.includes('title: "Başlık c" → "Yeni ad"') && tm.text.includes("Kabul ölçütü: yeni ölçüt") && tm.text.includes("Test yazma kuralları"));
  assert.deepEqual(tm.counts, { added: 0, modified: 1, removed: 0 });

  // kaldırılanlar adımı
  const prev3 = struct([node("m", { type: "module" }), node("sil", { parentId: "m" })]);
  const next3 = struct([node("m", { type: "module" }), node("yeni", { parentId: "m" })]);
  const s3 = buildStepPlan(prev3, next3, "Proje").steps;
  assert.deepEqual(s3.map((s) => s.title), ["Başlık m", "Kaldırılanlar"]);
  const rm = buildStepTaskText(prev3, next3, "Proje", s3, s3.length - 1);
  assert.ok(rm.text.includes("## Kaldırılan düğümler (koddan da kaldır)") && rm.text.includes("`sil`") && !rm.text.includes("## Bu adımın düğümleri"));
  assert.deepEqual(rm.nodeIds, []);
  assert.equal(rm.empty, false);
  assert.equal(buildStepTaskText(prev3, next3, "Proje", [{ title: "Boş", nodeIds: [], removedIds: [] }], 0).empty, true);

  // klasik görev metni değişmedi (kimlik ve bölüm başlıkları)
  const classic = buildTaskText(prev, next, "Proje");
  assert.ok(classic.text.startsWith("# Görev: Proje\n") && classic.text.includes("## Eklenecek düğümler") && !classic.text.includes("Adım"));
  assert.equal(classic.nodeIds.length, 9);
}

console.log("PASS: adım planlayıcı (gruplama, bölme, birleştirme, atlama, kaldırılanlar) ve adım görev metni");
