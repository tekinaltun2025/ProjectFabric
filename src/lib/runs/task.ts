import { buildDeltaInput, type DeltaInput } from "../delta";
import { emptyStructure, type Structure, type StructureNode } from "../types";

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
const nodeLine = (n: StructureNode) =>
  `- \`${n.id}\` (${n.type}, öncelik: ${n.priority}, durum: ${n.status}${n.parentId ? `, üst: \`${n.parentId}\`` : ""}) **${line(n.title)}**${n.description ? ` — ${line(n.description)}` : ""}`;

const FIELDS = ["title", "description", "type", "priority", "status", "parentId"] as const;

export function buildTaskText(prev: Structure | null, next: Structure, projectTitle: string): TaskText {
  const d: DeltaInput = buildDeltaInput(prev ?? emptyStructure(projectTitle), next);
  const nodeIds = [...d.added.nodes.map((n) => n.id), ...d.modified.nodes.map((c) => c.after.id)];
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
  const ov = next.overview;
  if (ov.summary || ov.problem || ov.targetAudience) {
    out.push("## Proje özeti", "");
    if (ov.summary) out.push(`- Özet: ${line(ov.summary)}`);
    if (ov.problem) out.push(`- Sorun: ${line(ov.problem)}`);
    if (ov.targetAudience) out.push(`- Hedef kitle: ${line(ov.targetAudience)}`);
    out.push("");
  }
  if (d.added.nodes.length) out.push("## Eklenecek düğümler", "", ...d.added.nodes.map(nodeLine), "");
  if (d.modified.nodes.length) {
    out.push("## Değişen düğümler", "");
    for (const c of d.modified.nodes) {
      const diffs = FIELDS.filter((f) => c.before[f] !== c.after[f]).map((f) => `${f}: "${line(String(c.before[f] ?? ""))}" → "${line(String(c.after[f] ?? ""))}"`);
      out.push(`- \`${c.after.id}\` **${line(c.after.title)}** — ${diffs.join("; ")}`);
    }
    out.push("");
  }
  if (d.removed.nodes.length) out.push("## Kaldırılan düğümler (koddan da kaldır)", "", ...d.removed.nodes.map((n) => `- \`${n.id}\` (${n.type}) ${line(n.title)}`), "");
  if (d.impactedConnections.length) out.push("## Etkilenen bağlantılar", "", ...d.impactedConnections.map((e) => `- \`${e.source}\` → \`${e.target}\`${e.label ? ` (${line(e.label)})` : ""}`), "");
  const td = [...d.added.techDecisions, ...d.modified.techDecisions.map((c) => c.after)];
  if (td.length) out.push("## Teknik kararlar", "", ...td.map((t) => `- **${line(t.title)}**${t.rationale ? ` — ${line(t.rationale)}` : ""}`), "");
  if (d.removed.techDecisions.length) out.push("## Kaldırılan teknik kararlar", "", ...d.removed.techDecisions.map((t) => `- ${line(t.title)}`), "");
  out.push("## Mevcut yapı (yalnız bağlam)", "", ...d.context.map((n) => `- \`${n.id}\` (${n.type}) ${line(n.title)}`), "");
  out.push(
    "## Bitirirken",
    "",
    "İş bitince çıktının EN SONUNA şu bloğu yaz. `done` listesine yalnız bu görevde yukarıda geçen ve tamamladığın düğümlerin kimliklerini koy:",
    "",
    RESULT_START,
    '{"done": ["dugum-id", …], "notes": "kısa not"}',
    RESULT_END,
    ""
  );
  return { text: out.join("\n"), nodeIds, empty, counts: d.counts };
}

export interface ParsedResult {
  found: boolean;
  done: string[];
  notes: string;
}

/**
 * Çıktıdaki SON sonuç bloğunu okur. Yalnız `allowed` içindeki kimlikler kabul edilir (bilinmeyenler yok sayılır).
 * Blok yoksa ya da bozuksa boş liste döner; hata vermez.
 */
export function parseResultBlock(output: string, allowed: Iterable<string>): ParsedResult {
  const ok = new Set(allowed);
  const empty: ParsedResult = { found: false, done: [], notes: "" };
  const re = /<<<PROJE-EVRIM-SONUC([\s\S]*?)PROJE-EVRIM-SONUC>>>/g;
  let last: string | null = null;
  for (let m = re.exec(output); m; m = re.exec(output)) last = m[1];
  if (last === null) return empty;
  try {
    const j = JSON.parse(last.trim()) as { done?: unknown; notes?: unknown };
    const done = Array.isArray(j.done) ? [...new Set(j.done.filter((x): x is string => typeof x === "string" && ok.has(x)))] : [];
    return { found: true, done, notes: typeof j.notes === "string" ? j.notes.slice(0, 2000) : "" };
  } catch {
    return empty;
  }
}
