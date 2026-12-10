import { and, desc, eq, ne } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, now } from "../api-utils";
import { logSize } from "./log";

export type RunStatus = "running" | "done" | "failed" | "stopped" | "timeout" | "interrupted" | "accepted" | "reverted";

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: "çalışıyor",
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
}

type Row = typeof schema.agentRuns.$inferSelect;
const iso = (ms: number) => new Date(ms).toISOString();

export function runDto(r: Row): RunDto {
  const status = r.status as RunStatus;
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
export function markInterrupted(exceptRunId: string | null): number {
  const where = exceptRunId
    ? and(eq(schema.agentRuns.status, "running"), ne(schema.agentRuns.id, exceptRunId))
    : eq(schema.agentRuns.status, "running");
  return getDb()
    .update(schema.agentRuns)
    .set({ status: "interrupted", endedAt: now(), errorMessage: "Sunucu yeniden başladı; çalıştırma yarıda kesildi." })
    .where(where)
    .run().changes;
}
