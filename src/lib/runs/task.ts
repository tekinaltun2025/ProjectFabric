import { buildDeltaInput, type Changed, type DeltaInput } from "../delta";
import { acceptanceOf, emptyStructure, type Structure, type StructureNode } from "../types";
import type { Step } from "./steps";

/**
 * K-05 görev metni: LLM'siz, sabit Markdown şablonu. Girdi buildDeltaInput çıktısıdır.
 * İlk çalıştırmada (önceki kodlanmış sürüm yok) önceki yapı boş yapıdır: tüm düğümler "eklenecek" olur.
 */

export const RESULT_START = "<<<PROJE-EVRIM-SONUC";
export const RESULT_END = "PROJE-EVRIM-SONUC>>>";

export interface TaskText {
  text: string;
  /** Görevde işi anlatılan (eklenen + değişen) düğüm kimlikleri; sonuç bloğunda yalnız bunlar kabul edilir. */
  nodeIds: string[];
  empty: boolean;
  /** Eklenen / değişen / kaldırılan öğe sayıları (arayüzdeki iş özeti için). */
  counts: { added: number; modified: number; removed: number };
}

const line = (s: string) => s.replace(/\r?\n/g, " ").trim();
const criteriaLines = (n: StructureNode) => acceptanceOf(n).map((c) => `  - Kabul ölçütü: ${line(c)}`);
const nodeLines = (n: StructureNode) => [
  `- \`${n.id}\` (${n.type}, öncelik: ${n.priority}, durum: ${n.status}${n.parentId ? `, üst: \`${n.parentId}\`` : ""}) **${line(n.title)}**${n.description ? ` — ${line(n.description)}` : ""}`,
  ...criteriaLines(n),
];

const FIELDS = ["title", "description", "type", "priority", "status", "parentId"] as const;

const overviewLines = (ov: Structure["overview"]): string[] => {
  if (!(ov.summary || ov.problem || ov.targetAudience)) return [];
  const out = ["## Proje özeti", ""];
  if (ov.summary) out.push(`- Özet: ${line(ov.summary)}`);
  if (ov.problem) out.push(`- Sorun: ${line(ov.problem)}`);
  if (ov.targetAudience) out.push(`- Hedef kitle: ${line(ov.targetAudience)}`);
  out.push("");
  return out;
};

const modifiedLines = (c: Changed<StructureNode>): string[] => {
  const diffs = FIELDS.filter((f) => c.before[f] !== c.after[f]).map((f) => `${f}: "${line(String(c.before[f] ?? ""))}" → "${line(String(c.after[f] ?? ""))}"`);
  const accChanged = JSON.stringify(acceptanceOf(c.before)) !== JSON.stringify(acceptanceOf(c.after));
  if (accChanged) diffs.push("kabul ölçütleri değişti (güncel liste aşağıda)");
  return [`- \`${c.after.id}\` **${line(c.after.title)}** — ${diffs.join("; ")}`, ...criteriaLines(c.after)];
};

const techDecisionLines = (d: DeltaInput): string[] => {
  const out: string[] = [];
  const td = [...d.added.techDecisions, ...d.modified.techDecisions.map((c) => c.after)];
  if (td.length) out.push("## Teknik kararlar", "", ...td.map((t) => `- **${line(t.title)}**${t.rationale ? ` — ${line(t.rationale)}` : ""}`), "");
  if (d.removed.techDecisions.length) out.push("## Kaldırılan teknik kararlar", "", ...d.removed.techDecisions.map((t) => `- ${line(t.title)}`), "");
  return out;
};

const contextLines = (d: DeltaInput): string[] => ["## Mevcut yapı (yalnız bağlam)", "", ...d.context.map((n) => `- \`${n.id}\` (${n.type}) ${line(n.title)}`), ""];

const testRuleLines = (): string[] => [
  "## Test yazma kuralları",
  "",
  "- Yukarıda kabul ölçütü olan her düğüm için, HER ölçüt başına en az bir otomatik test yaz.",
  "- Her testin adında (ya da açıklamasında) ilgili düğümün kimliği aynen geçsin (örn. `ozl-fatura: gecikme faizi eklenir`).",
  "- Otomatik sınanamayan ölçütleri uydurma testle geçiştirme; sonuç bloğundaki `manual` listesinde ayrıca bildir.",
  "- Var olan testleri SİLME, gevşetme, atlama ya da devre dışı bırakma; yalnız yenilerini ekle.",
  "- Test komutunu uygulama çalıştıracak; testlerin başsız, sessiz ve çıkış koduyla sonuç veren biçimde çalışmasını sağla.",
  "",
];

/** Sonuç bloğunun biçimi (T-02): görev metni ve düzeltme turu metni aynı bloğu ister. */
export function resultBlockInstructions(): string[] {
  return [
    "## Bitirirken",
    "",
    "İş bitince çıktının EN SONUNA şu bloğu yaz. `done` listesine yalnız bu görevde yukarıda geçen ve tamamladığın düğümlerin kimliklerini koy. `tests` alanında her düğüm kimliği için o düğümün ölçütlerini kapsayan otomatik testlerin ADLARINI yaz; otomatik sınanamayan ölçütleri `manual` listesinde düğüm kimliğiyle ve ölçüt metniyle bildir (örn. görsel/ekran kontrolleri):",
    "",
    RESULT_START,
    '{"done": ["dugum-id", …], "notes": "kısa not", "tests": {"dugum-id": ["test adı", …]}, "manual": [{"nodeId": "dugum-id", "text": "elle sınanacak ölçüt"}]}',
    RESULT_END,
    "",
    "Not: Uygulama test komutunu SENİN beyanına bakmadan kendisi çalıştırır; sonuç yalnız komutun çıkış kodundan okunur.",
    "",
  ];
}

export function buildTaskText(prev: Structure | null, next: Structure, projectTitle: string): TaskText {
  const d: DeltaInput = buildDeltaInput(prev ?? emptyStructure(projectTitle), next);
  const nodeIds = [...d.added.nodes.map((n) => n.id), ...d.modified.nodes.map((c) => c.after.id)];
  const withCriteria = [...d.added.nodes, ...d.modified.nodes.map((c) => c.after)].filter((n) => acceptanceOf(n).length > 0);
  const empty = d.counts.added + d.counts.modified + d.counts.removed === 0 && !d.overview.changed;
  const out: string[] = [];
  out.push(`# Görev: ${line(projectTitle)}`, "");
  out.push(
    prev
      ? "Bu çalışma klasörü daha önce bu projenin planıyla kodlandı. Aşağıda yalnız son kodlanan sürümden bu yana planda değişenler var; değişmeyen düğümler için iş yok."
      : "Bu proje için ilk kodlama. Aşağıdaki planı çalışma klasöründe uygula.",
    "",
    "Yalnız bu çalışma klasöründe çalış. Mevcut kodun stiline uy, istenmeyen özellik ekleme.",
    ""
  );
  out.push(...overviewLines(next.overview));
  if (d.added.nodes.length) out.push("## Eklenecek düğümler", "", ...d.added.nodes.flatMap(nodeLines), "");
  if (d.modified.nodes.length) {
    out.push("## Değişen düğümler", "");
    for (const c of d.modified.nodes) out.push(...modifiedLines(c));
    out.push("");
  }
  if (d.removed.nodes.length) out.push("## Kaldırılan düğümler (koddan da kaldır)", "", ...d.removed.nodes.map((n) => `- \`${n.id}\` (${n.type}) ${line(n.title)}`), "");
  if (d.impactedConnections.length) out.push("## Etkilenen bağlantılar", "", ...d.impactedConnections.map((e) => `- \`${e.source}\` → \`${e.target}\`${e.label ? ` (${line(e.label)})` : ""}`), "");
  out.push(...techDecisionLines(d), ...contextLines(d));
  if (withCriteria.length) out.push(...testRuleLines());
  out.push(...resultBlockInstructions());
  return { text: out.join("\n"), nodeIds, empty, counts: d.counts };
}

/**
 * Adım adım kodlama: yalnız `steps[index]` adımının görev metni. Önceki adımlar "yeniden yazma", sonrakiler "şimdi DOKUNMA" olarak anılır.
 * `nodeIds` yalnız bu adımın düğümleridir (sonuç bloğunda yalnız bunlar kabul edilir).
 */
export function buildStepTaskText(prev: Structure | null, next: Structure, projectTitle: string, steps: Step[], index: number): TaskText {
  const d: DeltaInput = buildDeltaInput(prev ?? emptyStructure(projectTitle), next);
  const step = steps[index];
  const mine = new Set(step.nodeIds);
  const added = d.added.nodes.filter((n) => mine.has(n.id));
  const modified = d.modified.nodes.filter((c) => mine.has(c.after.id));
  const removed = d.removed.nodes.filter((n) => step.removedIds.includes(n.id));
  const withCriteria = [...added, ...modified.map((c) => c.after)].filter((n) => acceptanceOf(n).length > 0);
  const nodeById = new Map(next.nodes.map((n) => [n.id, n]));
  const removedById = new Map(d.removed.nodes.map((n) => [n.id, n]));
  const brief = (id: string) => {
    const n = nodeById.get(id) ?? removedById.get(id);
    return n ? `- \`${id}\` (${n.type}) ${line(n.title)}` : `- \`${id}\``;
  };
  const out: string[] = [];
  out.push(`# Görev: ${line(projectTitle)} — Adım ${index + 1}/${steps.length}: ${line(step.title)}`, "");
  out.push(
    "Bu iş adım adım yapılıyor. Şimdi YALNIZ aşağıdaki \"Bu adımın düğümleri\" bölümündeki işi uygula; sonraki adımların işine başlama. Önceki adımlarda yazılmış çalışan kodu yeniden yazma.",
    "",
    "Yalnız bu çalışma klasöründe çalış. Mevcut kodun stiline uy, istenmeyen özellik ekleme.",
    ""
  );
  out.push(...overviewLines(next.overview));
  if (added.length || modified.length) {
    out.push("## Bu adımın düğümleri", "");
    out.push(...added.flatMap(nodeLines), ...modified.flatMap(modifiedLines), "");
  }
  if (removed.length) out.push("## Kaldırılan düğümler (koddan da kaldır)", "", ...removed.map((n) => `- \`${n.id}\` (${n.type}) ${line(n.title)}`), "");
  const prior = steps.slice(0, index).flatMap((s) => s.nodeIds);
  if (prior.length) out.push("## Önceki adımlarda yapılanlar (yeniden yazma)", "", ...prior.map(brief), "");
  const later = steps.slice(index + 1).flatMap((s) => [...s.nodeIds, ...s.removedIds]);
  if (later.length) out.push("## Sonraki adımlarda yapılacaklar (şimdi DOKUNMA)", "", ...later.map(brief), "");
  const touched = new Set([...step.nodeIds, ...step.removedIds]);
  const conns = d.impactedConnections.filter((e) => touched.has(e.source) || touched.has(e.target));
  if (conns.length) out.push("## Etkilenen bağlantılar", "", ...conns.map((e) => `- \`${e.source}\` → \`${e.target}\`${e.label ? ` (${line(e.label)})` : ""}`), "");
  out.push(...techDecisionLines(d), ...contextLines(d));
  if (withCriteria.length) out.push(...testRuleLines());
  out.push(...resultBlockInstructions());
  return {
    text: out.join("\n"),
    nodeIds: step.nodeIds,
    empty: step.nodeIds.length === 0 && step.removedIds.length === 0,
    counts: { added: added.length, modified: modified.length, removed: removed.length },
  };
}

/** Terminal renk/imleç kaçış dizilerini temizler (test çıktısı ajana düz metin olarak gider). */
export const stripAnsi = (s: string): string => s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\u001b\][^\u0007]*\u0007/g, "");

export interface FixTaskInput {
  projectTitle: string;
  /** Bu düzeltme turunun numarası (1 = ilk düzeltme) ve izin verilen en çok tur. */
  fixRound: number;
  maxFixRounds: number;
  /** Görevdeki düğümler (kimlik, başlık, ölçütler). */
  nodes: StructureNode[];
  testCommand: string;
  /** "kaldı" | "zaman aşımı" vb. ve çıkış kodu. */
  statusLabel: string;
  exitCode: number | null;
  /** Test çıktısının son bölümü (satırlar). */
  tailLines: string[];
}

/**
 * T-05 düzeltme turu görevi: testler kalınca AYNI ajana, AYNI klasörde verilir. Çıktının son bölümü + "testleri silme, gevşetme".
 * Çıktı, içinde ``` geçse bile bozulmasın diye değişken uzunlukta çit içine alınır.
 */
export function buildFixTaskText(i: FixTaskInput): string {
  const tail = stripAnsi(i.tailLines.join("\n")).replace(/\r/g, "");
  const longest = Math.max(0, ...(tail.match(/`+/g) ?? []).map((m) => m.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const out: string[] = [];
  out.push(`# Düzeltme turu ${i.fixRound}/${i.maxFixRounds}: ${line(i.projectTitle)}`, "");
  out.push(
    `Önceki çalışmanın ardından uygulama test komutunu (\`${line(i.testCommand)}\`) kendisi çalıştırdı ve sonuç: **${i.statusLabel}**${i.exitCode !== null ? ` (çıkış kodu ${i.exitCode})` : ""}. Aşağıda test çıktısının son bölümü var.`,
    "",
    "## Yapman gerekenler",
    "",
    "- Kalan testlerin nedenini bul ve KODU düzelt; bu çalışma klasöründe, aynı depoda çalışıyorsun.",
    "- Testleri SİLME, gevşetme, atlama (skip) ya da devre dışı bırakma; beklentileri zayıflatma. Yalnız test gerçekten yanlış bir şey bekliyorsa düzelt ve nedenini sonuç bloğunun `notes` alanında açıkla.",
    "- Daha önce geçen testlerin geçmeye devam ettiğinden emin ol.",
    "",
    "## Test çıktısının son bölümü",
    "",
    fence,
    tail || "(çıktı boş)",
    fence,
    ""
  );
  if (i.nodes.length) {
    out.push("## Görevdeki düğümler ve kabul ölçütleri", "");
    for (const n of i.nodes) out.push(`- \`${n.id}\` **${line(n.title)}**`, ...criteriaLines(n));
    out.push("");
  }
  out.push(...resultBlockInstructions());
  return out.join("\n");
}

export interface ParsedResult {
  found: boolean;
  done: string[];
  notes: string;
  /** T-02: düğüm kimliği -> o düğümü kapsayan test adları. */
  tests: Record<string, string[]>;
  /** T-02: otomatik sınanamayan, elle kontrol edilecek maddeler. */
  manual: { nodeId: string; text: string }[];
}

/**
 * Çıktıdaki SON sonuç bloğunu okur. Yalnız `allowed` içindeki kimlikler kabul edilir (bilinmeyenler yok sayılır).
 * Blok yoksa ya da bozuksa boş liste döner; hata vermez.
 */
export function parseResultBlock(output: string, allowed: Iterable<string>): ParsedResult {
  const ok = new Set(allowed);
  const empty: ParsedResult = { found: false, done: [], notes: "", tests: {}, manual: [] };
  const re = /<<<PROJE-EVRIM-SONUC([\s\S]*?)PROJE-EVRIM-SONUC>>>/g;
  let last: string | null = null;
  for (let m = re.exec(output); m; m = re.exec(output)) last = m[1];
  if (last === null) return empty;
  try {
    const j = JSON.parse(last.trim()) as { done?: unknown; notes?: unknown; tests?: unknown; manual?: unknown };
    const done = Array.isArray(j.done) ? [...new Set(j.done.filter((x): x is string => typeof x === "string" && ok.has(x)))] : [];
    // Eski biçimde (yalnız done/notes) `tests` ve `manual` yoktur; bozuk ya da bilinmeyen kimlikler sessizce atılır.
    const tests: Record<string, string[]> = {};
    if (j.tests && typeof j.tests === "object" && !Array.isArray(j.tests)) {
      for (const [id, names] of Object.entries(j.tests as Record<string, unknown>)) {
        if (!ok.has(id) || !Array.isArray(names)) continue;
        const list = [...new Set(names.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim().slice(0, 300)))].slice(0, 100);
        if (list.length > 0) tests[id] = list;
      }
    }
    const manual: { nodeId: string; text: string }[] = [];
    if (Array.isArray(j.manual)) {
      for (const m of j.manual as unknown[]) {
        const o = m as { nodeId?: unknown; text?: unknown } | null;
        if (o && typeof o.nodeId === "string" && ok.has(o.nodeId) && typeof o.text === "string" && o.text.trim() !== "" && manual.length < 200) {
          manual.push({ nodeId: o.nodeId, text: o.text.trim().slice(0, 500) });
        }
      }
    }
    return { found: true, done, notes: typeof j.notes === "string" ? j.notes.slice(0, 2000) : "", tests, manual };
  } catch {
    return empty;
  }
}
