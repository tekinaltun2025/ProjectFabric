import { and, desc, eq, ne, or } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, now } from "../api-utils";
import { normalizeStructure, type Structure } from "../types";
import type { Step } from "./steps";
import { logSize } from "./log";
import { latestTestForRun, markTestsInterrupted, testRunDto, type TestRunDto } from "./test-store";

export type RunStatus = "running" | "testing" | "done" | "failed" | "stopped" | "timeout" | "interrupted" | "accepted" | "reverted";

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: "çalışıyor",
  testing: "test çalışıyor",
  done: "bitti",
  failed: "kaldı",
  stopped: "durduruldu",
  timeout: "zaman aşımı",
  interrupted: "yarıda kesildi",
  accepted: "kabul edildi",
  reverted: "geri alındı",
};

/** Kabul edilebilen / geri alınabilen (bitmiş, henüz karara bağlanmamış) durumlar. */
export const FINISHED: RunStatus[] = ["done", "failed", "stopped", "timeout", "interrupted"];

export interface RunDto {
  id: string;
  projectId: string;
  agentId: string;
  status: RunStatus;
  statusLabel: string;
  fromVersionId: string | null;
  toVersionId: string | null;
  startedAt: string;
  endedAt: string | null;
  startCommit: string;
  endCommit: string | null;
  exitCode: number | null;
  errorMessage: string | null;
  taskNodeIds: string[];
  reportedDone: string[];
  reportedNotes: string;
  logSize: number;
  /** T-05: önceki tur (düzeltme turlarında), tur numarası (1 = ilk), zincir için izin verilen en çok düzeltme turu. */
  parentRunId: string | null;
  round: number;
  maxFixRounds: number;
  /** Zincirin (bu tur dahil önceki turların) bildirdiği tamamlanan düğümlerin birleşimi. */
  chainReportedDone: string[];
  /** Bu çalıştırmaya bağlı en son test çalıştırması (T-03). */
  latestTest: TestRunDto | null;
  /** Adım adım kodlama: bağlı plan ve adım sırası (0 tabanlı); klasik çalıştırmada null. */
  planId: string | null;
  stepIndex: number | null;
}

type Row = typeof schema.agentRuns.$inferSelect;
const iso = (ms: number) => new Date(ms).toISOString();

/** Zincir: bu tur ve önceki turlar (en yeniden en eskiye). Döngüye karşı sınırlı. */
function chainRows(r: Row): Row[] {
  const out: Row[] = [r];
  let cur = r;
  while (cur.parentRunId && out.length < 50) {
    const p = getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.id, cur.parentRunId)).get();
    if (!p) break;
    out.push(p);
    cur = p;
  }
  return out;
}

export function runDto(r: Row): RunDto {
  const status = r.status as RunStatus;
  const done = new Set<string>();
  for (const c of chainRows(r)) for (const id of JSON.parse(c.reportedDoneJson) as string[]) done.add(id);
  const lt = latestTestForRun(r.id);
  return {
    id: r.id,
    projectId: r.projectId,
    agentId: r.agentId,
    status,
    statusLabel: STATUS_LABEL[status] ?? r.status,
    fromVersionId: r.fromVersionId,
    toVersionId: r.toVersionId,
    startedAt: iso(r.startedAt),
    endedAt: r.endedAt ? iso(r.endedAt) : null,
    startCommit: r.startCommit,
    endCommit: r.endCommit,
    exitCode: r.exitCode,
    errorMessage: r.errorMessage,
    taskNodeIds: JSON.parse(r.taskNodeIdsJson) as string[],
    reportedDone: JSON.parse(r.reportedDoneJson) as string[],
    reportedNotes: r.reportedNotes,
    logSize: logSize(r.logPath),
    parentRunId: r.parentRunId,
    round: r.round,
    maxFixRounds: r.maxFixRounds,
    chainReportedDone: [...done],
    latestTest: lt ? testRunDto(lt) : null,
    planId: r.planId,
    stepIndex: r.stepIndex,
  };
}

export function getRunRow(projectId: string, runId: string): Row {
  const r = getDb().select().from(schema.agentRuns).where(and(eq(schema.agentRuns.id, runId), eq(schema.agentRuns.projectId, projectId))).get();
  if (!r) throw new ApiError("Çalıştırma bulunamadı.", 404);
  return r;
}

export function listRuns(projectId: string): RunDto[] {
  return getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.projectId, projectId)).orderBy(desc(schema.agentRuns.startedAt)).all().map(runDto);
}

export function latestRunRow(projectId: string): Row | undefined {
  return getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.projectId, projectId)).orderBy(desc(schema.agentRuns.startedAt)).get();
}

export function updateRun(id: string, set: Partial<Row>): void {
  getDb().update(schema.agentRuns).set(set).where(eq(schema.agentRuns.id, id)).run();
}

/** Sunucu yeniden başlayınca "çalışıyor" görünen kayıtlar "yarıda kesildi" olur (etkin çalıştırma hariç). */
export function markInterrupted(exceptRunId: string | null, exceptTestId: string | null = null, shutdown = false): number {
  const live = or(eq(schema.agentRuns.status, "running"), eq(schema.agentRuns.status, "testing"));
  const where = exceptRunId ? and(live, ne(schema.agentRuns.id, exceptRunId)) : live;
  const n = getDb()
    .update(schema.agentRuns)
    .set({ status: "interrupted", endedAt: now(), errorMessage: shutdown ? "Sunucu kapandı; çalıştırma yarıda kesildi." : "Sunucu yeniden başladı; çalıştırma yarıda kesildi." })
    .where(where)
    .run().changes;
  return n + markTestsInterrupted(exceptTestId, shutdown);
}

/* ---------------- adım adım kodlama planı (satır erişimi) ---------------- */

export type PlanRow = typeof schema.stepPlans.$inferSelect;

export const parseSteps = (r: PlanRow): Step[] => JSON.parse(r.stepsJson) as Step[];

export function activePlanRow(projectId: string): PlanRow | undefined {
  return getDb()
    .select()
    .from(schema.stepPlans)
    .where(and(eq(schema.stepPlans.projectId, projectId), eq(schema.stepPlans.status, "active")))
    .orderBy(desc(schema.stepPlans.createdAt))
    .get();
}

export function getPlanRow(projectId: string, planId: string): PlanRow {
  const r = getDb().select().from(schema.stepPlans).where(and(eq(schema.stepPlans.id, planId), eq(schema.stepPlans.projectId, projectId))).get();
  if (!r) throw new ApiError("Adım planı bulunamadı.", 404);
  return r;
}

export function versionStructure(versionId: string | null): Structure | null {
  if (!versionId) return null;
  const v = getDb().select().from(schema.projectVersions).where(eq(schema.projectVersions.id, versionId)).get();
  return v ? (JSON.parse(v.structureJson) as Structure) : null;
}

/** Planın başlangıç ve hedef yapıları (startRun ile aynı biçimde: hedef normalleştirilir). */
export function planStructures(r: PlanRow, projectTitle: string): { prev: Structure | null; next: Structure } {
  const to = versionStructure(r.toVersionId);
  if (!to) throw new ApiError("Planın hedef sürümü bulunamadı.", 409);
  return { prev: versionStructure(r.fromVersionId), next: normalizeStructure(to, projectTitle) };
}

/** Planın bu adımına bağlı en son çalıştırma bitmiş ama karara bağlanmamışsa true. */
export function planHasUndecidedRun(projectId: string, planId: string): boolean {
  const last = latestRunRow(projectId);
  return Boolean(last && last.planId === planId && FINISHED.includes(last.status as RunStatus));
}
