import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import type { ClarifyQuestion } from "./types";
import type { ClarifySessionDto } from "./dto";

/**
 * Netleştirme oturumu kalıcılık katmanı (LLM'den bağımsız).
 * projects.ts ile döngüsel import oluşmaması için ayrı dosyada tutulur.
 */

export interface ClarifyRound {
  questions: ClarifyQuestion[];
  answers: { questionId: string; answer: string }[];
}

const iso = (ms: number) => new Date(ms).toISOString();

export type ClarifyRow = typeof schema.clarifySessions.$inferSelect;

export function rowToDto(r: ClarifyRow): ClarifySessionDto {
  const rounds = JSON.parse(r.roundsJson) as ClarifyRound[];
  const last = rounds[rounds.length - 1];
  const pendingQuestions = last && last.answers.length === 0 ? last.questions : [];
  return {
    id: r.id,
    projectId: r.projectId,
    userInput: r.userInput,
    status: r.status as ClarifySessionDto["status"],
    rounds,
    pendingQuestions,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}

export function getActiveClarify(projectId: string): ClarifySessionDto | null {
  const db = getDb();
  const r = db
    .select()
    .from(schema.clarifySessions)
    .where(
      and(
        eq(schema.clarifySessions.projectId, projectId),
        eq(schema.clarifySessions.status, "active")
      )
    )
    .orderBy(desc(schema.clarifySessions.createdAt))
    .get();
  return r ? rowToDto(r) : null;
}

export function getClarifyRow(projectId: string, sid: string): ClarifyRow | null {
  const db = getDb();
  return (
    db
      .select()
      .from(schema.clarifySessions)
      .where(
        and(eq(schema.clarifySessions.id, sid), eq(schema.clarifySessions.projectId, projectId))
      )
      .get() ?? null
  );
}