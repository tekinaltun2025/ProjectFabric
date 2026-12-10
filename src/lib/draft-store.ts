import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { removalsOf, removalKey, type StoredPatch, type OpKind } from "./ops";
import type { Structure } from "./types";
import type { DraftDto, DraftRemovalDto, DraftSource } from "./dto";

/**
 * Taslak sürümün kalıcılık katmanı (LLM'den bağımsız). projects.ts ile döngüsel import
 * oluşmaması için ayrı dosyada tutulur (clarify-store.ts ile aynı desen).
 */

export type DraftRow = typeof schema.pendingVersions.$inferSelect;

export function getDraftRow(projectId: string): DraftRow | null {
  return getDb().select().from(schema.pendingVersions).where(eq(schema.pendingVersions.projectId, projectId)).get() ?? null;
}

const labelOf = (kind: OpKind, id: string, base: Structure | null): string => {
  if (kind === "node") return base?.nodes.find((n) => n.id === id)?.title ?? id;
  if (kind === "techDecision") return base?.techDecisions.find((t) => t.id === id)?.title ?? id;
  const e = base?.edges.find((x) => x.id === id);
  if (!e) return id;
  const t = (nid: string) => base?.nodes.find((n) => n.id === nid)?.title ?? nid;
  return `${t(e.source)} → ${t(e.target)}${e.label ? ` (${e.label})` : ""}`;
};

export function draftRowToDto(r: DraftRow): DraftDto {
  const db = getDb();
  const baseRow = r.baseVersionId
    ? db.select().from(schema.projectVersions).where(eq(schema.projectVersions.id, r.baseVersionId)).get()
    : undefined;
  const base = baseRow ? (JSON.parse(baseRow.structureJson) as Structure) : null;
  const patch = JSON.parse(r.opsJson) as StoredPatch;
  const removals: DraftRemovalDto[] = removalsOf(patch.ops).map((o) => ({
    key: removalKey(o.kind, o.id),
    kind: o.kind,
    id: o.id,
    label: labelOf(o.kind, o.id, base),
  }));
  return {
    id: r.id,
    projectId: r.projectId,
    baseVersionId: r.baseVersionId || null,
    baseVersionNumber: baseRow?.versionNumber ?? 0,
    userInput: r.userInput,
    changeSummary: r.changeSummary,
    createdAt: new Date(r.createdAt).toISOString(),
    patch,
    structure: JSON.parse(r.structureJson) as Structure,
    diff: JSON.parse(r.diffJson),
    removals,
    source: JSON.parse(r.sourceJson) as DraftSource,
  };
}

export function getDraft(projectId: string): DraftDto | null {
  const r = getDraftRow(projectId);
  return r ? draftRowToDto(r) : null;
}
