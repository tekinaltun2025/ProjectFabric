/**
 * Deterministik diff motoru birim testleri: npm run test:diff
 * LLM'e ihtiyaç duymaz; computeProjectDiff ve normalizeStructure doğrulanır.
 */
import assert from "node:assert/strict";
import { computeProjectDiff, diffCounts, statusOf } from "../src/lib/diff";
import { emptyStructure, normalizeStructure, type Structure } from "../src/lib/types";

function base(): Structure {
  return {
    overview: { summary: "Kira takip", problem: "Manuel takip", targetAudience: "Ev sahipleri" },
    nodes: [
      { id: "root", parentId: null, type: "module", title: "Kira Takip", description: "Kök", priority: "high", status: "planned" },
      { id: "mod-odeme", parentId: "root", type: "module", title: "Ödeme", description: "Ödeme modülü", priority: "high", status: "planned" },
      { id: "feat-kira", parentId: "mod-odeme", type: "feature", title: "Kira Tahsilatı", description: "Aylık kira", priority: "medium", status: "planned" },
    ],
    edges: [{ id: "e1", source: "mod-odeme", target: "feat-kira", label: "içerir" }],
    techDecisions: [{ id: "td1", title: "SQLite", rationale: "Sıfır kurulum" }],
  };
}

// 1) İlk versiyon: her şey "added" olmalı (prev=null).
{
  const d = computeProjectDiff(null, base());
  assert.deepEqual(d.added.nodes.sort(), ["feat-kira", "mod-odeme", "root"]);
  assert.equal(d.modified.nodes.length, 0);
  assert.equal(d.removed.nodes.length, 0);
  assert.equal(d.counts.added, 5); // 3 düğüm + 1 kenar + 1 teknik karar
  console.log("PASS 1: ilk versiyon tamamen 'added'");
}

// 2) ID korunarak ekleme: yalnızca yeni öğe işaretlenir.
{
  const next = base();
  next.nodes.push({ id: "feat-fatura", parentId: "mod-odeme", type: "feature", title: "Fatura", description: "Fatura üretimi", priority: "low", status: "planned" });
  const d = computeProjectDiff(base(), next);
  assert.deepEqual(d.added.nodes, ["feat-fatura"]);
  assert.equal(d.modified.nodes.length, 0);
  assert.equal(d.removed.nodes.length, 0);
  assert.ok(d.impactedConnections.includes("e1") === false); // e1 değişen düğüme değmiyor
  console.log("PASS 2: ID korumalı ekleme deterministik");
}

// 3) Aynı ID ile içerik değişimi: "modified".
{
  const next = base();
  next.nodes[2].description = "Aylık kira + gecikme faizi";
  const d = computeProjectDiff(base(), next);
  assert.deepEqual(d.modified.nodes, ["feat-kira"]);
  assert.equal(d.added.nodes.length, 0);
  assert.ok(d.impactedConnections.includes("e1")); // feat-kira değişti -> e1 etkilendi
  assert.equal(statusOf(d, "nodes", "feat-kira"), "modified");
  console.log("PASS 3: içerik değişimi 'modified' + etkilenen bağlantı");
}

// 4) Kaldırma: düğüm + bağlı kenarlar "removed".
{
  const next = base();
  next.nodes = next.nodes.filter((n) => n.id !== "feat-kira");
  next.edges = [];
  const d = computeProjectDiff(base(), next);
  assert.deepEqual(d.removed.nodes, ["feat-kira"]);
  assert.deepEqual(d.removed.edges, ["e1"]);
  assert.ok(d.impactedConnections.includes("e1"));
  console.log("PASS 4: kaldırma düğüm ve kenarı yakalar");
}

// 5) Overview ve teknik karar değişimi.
{
  const next = base();
  next.overview.targetAudience = "Ev sahipleri ve kiracılar";
  next.techDecisions[0].rationale = "Sıfır kurulum + taşınabilirlik";
  const d = computeProjectDiff(base(), next);
  assert.equal(d.overviewChanged, true);
  assert.deepEqual(d.modified.techDecisions, ["td1"]);
  console.log("PASS 5: overview + teknik karar diff'i");
}

// 6) normalizeStructure: kök eksikse ekler, sarkan kenarı düşürür, yinelenen ID'yi temizler.
{
  const broken: Structure = {
    overview: { summary: "", problem: "", targetAudience: "" },
    nodes: [
      { id: "a", parentId: "yok", type: "module", title: "A", description: "", priority: "medium", status: "planned" },
      { id: "a", parentId: null, type: "feature", title: "A kopya", description: "", priority: "low", status: "planned" },
    ],
    edges: [
      { id: "e-x", source: "a", target: "hayalet", label: "" },
      { id: "e-ok", source: "root", target: "a", label: "" },
    ],
    techDecisions: [],
  };
  const n = normalizeStructure(broken, "Test");
  assert.ok(n.nodes.some((x) => x.id === "root" && x.parentId === null));
  assert.equal(n.nodes.filter((x) => x.id === "a").length, 1);
  assert.equal(n.nodes.find((x) => x.id === "a")!.parentId, "root");
  assert.deepEqual(n.edges.map((e) => e.id), ["e-ok"]);
  console.log("PASS 6: normalizeStructure onarımı");
}

// 7) diffCounts tutarlılığı.
{
  const d = computeProjectDiff(null, base());
  const c = diffCounts(d);
  assert.equal(c.added, 5);
  assert.equal(c.modified, 0);
  assert.equal(c.removed, 0);
  console.log("PASS 7: diffCounts");
}

console.log("\nTüm diff testleri geçti ✔");
