import type { Op } from "./ops";
import { ROOT_ID, acceptanceOf, type StructureNode } from "./types";

/**
 * U-01 elle düzenleme yardımcıları (saf; istemci ve test aynı kodu kullanır).
 * İstemci düğümlerin çalışma kopyasını biriktirir; Kaydet'te `nodesToOps` ile tek yama çıkarılır.
 */

const NODE_FIELDS = ["parentId", "type", "title", "description", "priority", "status", "acceptance"] as const;

/** Düzenleyicideki boş satırlar kaydedilmez. */
const cleanAcc = (n: StructureNode): string[] => acceptanceOf(n).map((c) => c.trim()).filter((c) => c !== "");

/** Alan eşitliği; kabul ölçütleri dizi olduğundan JSON ile karşılaştırılır, eksik alan `[]` sayılır. */
const same = (f: (typeof NODE_FIELDS)[number], a: StructureNode, b: StructureNode) =>
  f === "acceptance" ? JSON.stringify(cleanAcc(a)) === JSON.stringify(cleanAcc(b)) : a[f] === b[f];

/** Taban ile çalışma kopyası arasındaki düğüm farkını `Op[]`'e çevirir (eklenen, silinen, alan alan güncellenen). */
export function nodesToOps(base: StructureNode[], work: StructureNode[]): Op[] {
  const baseMap = new Map(base.map((n) => [n.id, n]));
  const workMap = new Map(work.map((n) => [n.id, n]));
  const ops: Op[] = [];
  for (const n of work) {
    const old = baseMap.get(n.id);
    if (!old) {
      ops.push({ op: "add", kind: "node", item: { ...n, acceptance: cleanAcc(n) } });
      continue;
    }
    const changes: Record<string, unknown> = {};
    for (const f of NODE_FIELDS) if (!same(f, old, n)) changes[f] = f === "acceptance" ? cleanAcc(n) : n[f];
    if (Object.keys(changes).length > 0) ops.push({ op: "update", kind: "node", id: n.id, changes } as Op);
  }
  for (const n of base) if (!workMap.has(n.id)) ops.push({ op: "remove", kind: "node", id: n.id });
  return ops;
}

/** Düğümün tüm alt soyu (çocuklar, torunlar...). */
export function descendantIds(nodes: StructureNode[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of nodes) if (n.parentId === cur && !out.has(n.id)) { out.add(n.id); stack.push(n.id); }
  }
  return out;
}

/** Düğümü siler; doğrudan çocukları köke bağlanır (normalizeStructure ile aynı davranış). */
export function removeNodeFromWork(nodes: StructureNode[], id: string): StructureNode[] {
  if (id === ROOT_ID) return nodes;
  return nodes.filter((n) => n.id !== id).map((n) => (n.parentId === id ? { ...n, parentId: ROOT_ID } : n));
}

/** Başlıktan küçük harfli, tireli, Türkçe karaktersiz kısa kimlik; çakışırsa sayı eki ("-2", "-3"...). */
export function makeNodeId(title: string, taken: Iterable<string>): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  const slug = title
    .replace(/İ/g, "i")
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "dugum";
  const set = new Set(taken);
  if (!set.has(slug)) return slug;
  for (let i = 2; ; i++) if (!set.has(`${slug}-${i}`)) return `${slug}-${i}`;
}

/** Elle düzenleme sürümünün kısa özeti: "2 düğüm değişti, 1 eklendi". */
export function editSummary(counts: { added: number; modified: number; removed: number }): string {
  const parts: string[] = [];
  if (counts.modified) parts.push(`${counts.modified} düğüm değişti`);
  if (counts.added) parts.push(`${counts.added} eklendi`);
  if (counts.removed) parts.push(`${counts.removed} kaldırıldı`);
  return parts.join(", ") || "değişiklik yok";
}

/** T-04: içeriği değişince "doğrulandı" geçerliliğini yitiren alanlar. */
const CONTENT_FIELDS = ["title", "description", "type", "acceptance"] as const;

/**
 * T-04: elle düzenlemede durumu `verified` olan bir düğümün içeriği (başlık, açıklama, tür, ölçütler) değişirse ve ops
 * aynı düğümün durumunu ayrıca değiştirmiyorsa, durum `done`'a düşürülür (artık doğrulanmış sayılmaz). Yeni dizi döner.
 */
export function demoteVerified(prev: { nodes: StructureNode[] }, ops: Op[]): Op[] {
  const byId = new Map(prev.nodes.map((n) => [n.id, n]));
  return ops.map((o) => {
    if (o.op !== "update" || o.kind !== "node" || "status" in o.changes) return o;
    const old = byId.get(o.id);
    if (!old || old.status !== "verified") return o;
    const changed = CONTENT_FIELDS.some((f) => f in o.changes && !same(f, old, { ...old, ...o.changes } as StructureNode));
    return changed ? ({ ...o, changes: { ...o.changes, status: "done" } } as Op) : o;
  });
}
