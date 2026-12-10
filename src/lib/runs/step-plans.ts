import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, newId, now } from "../api-utils";
import { getLatestVersion, getProjectRow } from "../projects";
import { normalizeStructure, type Structure } from "../types";
import { activePlanRow, parseSteps, planHasUndecidedRun, versionStructure, type PlanRow } from "./store";
import { getActiveRun } from "./runner";
import { buildStepPlan } from "./steps";

/** Adım adım kodlama planı: kayıt, arayüz biçimi, oluşturma ve bırakma. Hiçbiri ajan çalıştırmaz. */

export interface StepPlanDto {
  id: string;
  status: "active" | "done" | "cancelled";
  /** 0 tabanlı; status "done" ise steps.length. */
  currentStep: number;
  skippedDone: number;
  steps: {
    index: number;
    title: string;
    state: "done" | "current" | "pending";
    nodes: { id: string; title: string; type: string }[];
    removed: { id: string; title: string }[];
  }[];
  createdAt: string;
}

/** Düğüm başlıkları hedef sürümün, kaldırılanlar başlangıç sürümünün yapısından çözülür. */
export function stepPlanDto(r: PlanRow): StepPlanDto {
  const to = new Map((versionStructure(r.toVersionId)?.nodes ?? []).map((n) => [n.id, n]));
  const from = new Map((versionStructure(r.fromVersionId)?.nodes ?? []).map((n) => [n.id, n]));
  const steps = parseSteps(r);
  const current = r.status === "done" ? steps.length : r.currentStep;
  return {
    id: r.id,
    status: r.status as StepPlanDto["status"],
    currentStep: current,
    skippedDone: r.skippedDone,
    steps: steps.map((s, index) => ({
      index,
      title: s.title,
      state: index < current ? "done" : index === current && r.status === "active" ? "current" : "pending",
      nodes: s.nodeIds.map((id) => ({ id, title: to.get(id)?.title ?? id, type: to.get(id)?.type ?? "" })),
      removed: s.removedIds.map((id) => ({ id, title: from.get(id)?.title ?? id })),
    })),
    createdAt: new Date(r.createdAt).toISOString(),
  };
}

export function getActiveStepPlan(projectId: string, userId: string): StepPlanDto | null {
  getProjectRow(projectId, userId);
  const r = activePlanRow(projectId);
  return r ? stepPlanDto(r) : null;
}

const busyHere = (projectId: string) => getActiveRun()?.projectId === projectId;

/** `startRun` ile aynı ön koşullar; plan kaydeder, hiçbir şey başlatmaz. */
export function createStepPlan(projectId: string, userId: string): StepPlanDto {
  const project = getProjectRow(projectId, userId);
  const db = getDb();
  const ws = db.select().from(schema.projectWorkspaces).where(eq(schema.projectWorkspaces.projectId, projectId)).get();
  if (!ws) throw new ApiError("Önce projenin çalışma klasörünü tanımlayın.", 400);
  const latest = getLatestVersion(projectId);
  if (!latest) throw new ApiError("Kodlamak için önce projede bir sürüm olmalı.", 400);
  if (activePlanRow(projectId)) throw new ApiError("Bu projede zaten adım adım kodlama sürüyor.", 409);
  if (busyHere(projectId)) throw new ApiError("Bu projede bir kodlama ya da test çalıştırması sürüyor. Bitmesini bekleyin ya da durdurun.", 409);
  const lastCoded = ws.lastCodedVersionId ? db.select().from(schema.projectVersions).where(eq(schema.projectVersions.id, ws.lastCodedVersionId)).get() : undefined;
  const next = normalizeStructure(JSON.parse(latest.structureJson) as Structure, project.title);
  const prev = lastCoded ? (JSON.parse(lastCoded.structureJson) as Structure) : null;
  const { steps, skippedDone } = buildStepPlan(prev, next, project.title);
  if (steps.length === 0) throw new ApiError("Adımlara bölünecek iş yok.", 400);
  const t = now();
  const row: PlanRow = {
    id: newId(),
    projectId,
    fromVersionId: lastCoded?.id ?? null,
    toVersionId: latest.id,
    tipVersionId: latest.id,
    stepsJson: JSON.stringify(steps),
    currentStep: 0,
    status: "active",
    skippedDone,
    createdAt: t,
    updatedAt: t,
  };
  db.insert(schema.stepPlans).values(row).run();
  return stepPlanDto(row);
}

/** Adım adım kodlamayı bırakır. `lastCodedVersionId`, düğüm durumları ve commit'ler olduğu gibi kalır. */
export function cancelStepPlan(projectId: string, userId: string): void {
  getProjectRow(projectId, userId);
  const plan = activePlanRow(projectId);
  if (!plan) throw new ApiError("Bu projede etkin adım planı yok.", 404);
  if (busyHere(projectId)) throw new ApiError("Bir çalıştırma sürerken adım adım kodlama bırakılamaz.", 409);
  if (planHasUndecidedRun(projectId, plan.id)) throw new ApiError("Önce son çalıştırmayı onayla ya da geri al.", 409);
  getDb().update(schema.stepPlans).set({ status: "cancelled", updatedAt: now() }).where(eq(schema.stepPlans.id, plan.id)).run();
}
