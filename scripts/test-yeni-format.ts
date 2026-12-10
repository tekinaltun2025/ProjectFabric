/** Yeni tasarımın yazı dili yardımcıları (tasarım belgesi Bölüm 5): "Sürüm 12'ye", "3 yeni, 1 değişti". */
import assert from "node:assert/strict";
import { dative, diffSummary } from "../src/components/yeni/format";
import { computeProjectDiff } from "../src/lib/diff";
import { emptyStructure, type Structure } from "../src/lib/types";

const cases: Record<number, string> = {
  1: "1'e", 2: "2'ye", 3: "3'e", 4: "4'e", 5: "5'e", 6: "6'ya", 7: "7'ye", 8: "8'e", 9: "9'a",
  10: "10'a", 12: "12'ye", 20: "20'ye", 26: "26'ya", 28: "28'e", 30: "30'a", 40: "40'a", 50: "50'ye", 60: "60'a", 70: "70'e", 80: "80'e", 90: "90'a", 100: "100'e",
};
for (const [n, want] of Object.entries(cases)) assert.equal(dative(Number(n)), want, `dative(${n})`);

const base: Structure = emptyStructure("T");
const node = (id: string, title: string) => ({ id, parentId: "root", type: "feature" as const, title, description: "", priority: "medium" as const, status: "planned" as const, acceptance: [] });
const next: Structure = { ...base, nodes: [...base.nodes, node("a", "A"), node("b", "B"), node("c", "C")] };
assert.equal(diffSummary(computeProjectDiff(base, next)), "3 yeni");
const changed: Structure = { ...next, nodes: next.nodes.map((n) => (n.id === "a" ? { ...n, title: "A2" } : n)) };
assert.equal(diffSummary(computeProjectDiff(next, changed)), "1 değişti");
const both: Structure = { ...changed, nodes: [...changed.nodes, node("d", "D")] };
assert.equal(diffSummary(computeProjectDiff(next, both)), "1 yeni, 1 değişti");
assert.equal(diffSummary(computeProjectDiff(next, next)), "Değişiklik yok");
console.log("PASS: dative() ve diffSummary()");
