import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, newId, now } from "../api-utils";
import { acceptanceOf, type StructureNode } from "../types";

/** T-06 düğüm-test eşlemesi ve T-08 elle kontrol listesinin kalıcı kayıtları. */

/** T-02 sonuç bloğundaki `tests` alanı: bildirilen düğümün eski eşlemesi yenisiyle DEĞİŞTİRİLİR. */
export function recordNodeTests(projectId: string, runId: string, tests: Record<string, string[]>): void {
  const db = getDb();
  const t = now();
  db.transaction((tx) => {
    for (const [nodeId, names] of Object.entries(tests)) {
      tx.delete(schema.nodeTests).where(and(eq(schema.nodeTests.projectId, projectId), eq(schema.nodeTests.nodeId, nodeId))).run();
      for (const name of names) {
        tx.insert(schema.nodeTests).values({ projectId, nodeId, testName: name, lastSeenRunId: runId, updatedAt: t }).onConflictDoNothing().run();
      }
    }
  });
}

export interface ManualCheckDto {
  id: string;
  versionId: string;
  nodeId: string;
  text: string;
  checked: boolean;
  checkedAt: string | null;
}

/**
 * T-08 kaynakları: (1) ajanın `manual` listesi, (2) görevdeki ölçütü olan `screen` düğümlerinin ölçütleri.
 * Aynı (sürüm, düğüm, metin) ikinci kez eklenmez; var olan işaret korunur.
 */
export function recordManualChecks(projectId: string, versionId: string, manual: { nodeId: string; text: string }[], taskNodes: StructureNode[]): void {
  const items = [...manual];
  for (const n of taskNodes) if (n.type === "screen") for (const c of acceptanceOf(n)) if (c.trim()) items.push({ nodeId: n.id, text: c.trim().slice(0, 500) });
  if (items.length === 0) return;
  getDb().transaction((tx) => {
    for (const it of items) {
      tx.insert(schema.manualChecks).values({ id: newId(), projectId, versionId, nodeId: it.nodeId, text: it.text, checked: 0, checkedAt: null }).onConflictDoNothing().run();
    }
  });
}

export function listManualChecks(projectId: string, versionId: string): ManualCheckDto[] {
  return getDb()
    .select()
    .from(schema.manualChecks)
    .where(and(eq(schema.manualChecks.projectId, projectId), eq(schema.manualChecks.versionId, versionId)))
    .all()
    .map((r) => ({ id: r.id, versionId: r.versionId, nodeId: r.nodeId, text: r.text, checked: r.checked === 1, checkedAt: r.checkedAt ? new Date(r.checkedAt).toISOString() : null }));
}

export function setManualChecked(projectId: string, checkId: string, checked: boolean): ManualCheckDto {
  const db = getDb();
  const row = db.select().from(schema.manualChecks).where(and(eq(schema.manualChecks.id, checkId), eq(schema.manualChecks.projectId, projectId))).get();
  if (!row) throw new ApiError("Kontrol maddesi bulunamadı.", 404);
  db.update(schema.manualChecks).set({ checked: checked ? 1 : 0, checkedAt: checked ? now() : null }).where(eq(schema.manualChecks.id, checkId)).run();
  return listManualChecks(projectId, row.versionId).find((c) => c.id === checkId)!;
}

/** Elle maddesi olup hepsi işaretli OLMAYAN düğümler (bunlar `verified` olamaz). */
export function nodesWithOpenManual(projectId: string, versionId: string): Set<string> {
  return new Set(listManualChecks(projectId, versionId).filter((c) => !c.checked).map((c) => c.nodeId));
}
