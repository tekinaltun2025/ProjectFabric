import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { clarifyResponseSchema, emptyStructure, type Structure } from "./types";
import { getSettings } from "./settings";
import { GUEST_USER_ID } from "./users";
import { LlmError } from "./llm/client";
import { chatJson } from "./llm/json";
import { buildClarifyMessages, clarifyTranscript } from "./llm/prompts";
import { newId, now } from "./api-utils";
import { iterateProject, getProjectRow, getLatestVersion, withProjectLock } from "./projects";
import {
  getActiveClarify,
  getClarifyRow,
  rowToDto,
  type ClarifyRound,
} from "./clarify-store";
import type { ClarifySessionDto, VersionDto } from "./dto";

/**
 * İnteraktif ekleme akışı:
 *   startClarify  -> model sorular sorar (veya "net" der)
 *   answerClarify -> yanıtlar kaydedilir, model gerekirse yeni soru sorar
 *   commitClarify -> "Ekleme Tamam": orijinal ekleme + tüm yanıtlar yeni versiyona işlenir
 *   cancelClarify -> oturum iptal
 * Diff ve yapı üretimi yine deterministik iterateProject hattında yapılır.
 */

const MAX_ROUNDS = 3; // sonsuz soru döngüsünü engelle
const CLARIFY_OPTS = { maxTokens: 6000, timeoutMs: 600_000 };

function requireModel(userId: string = GUEST_USER_ID) {
  const cfg = getSettings(userId);
  if (!cfg.modelName) {
    throw new LlmError("Model adı tanımlı değil. Ayarlar'dan bir model seçin (Ayarlar ikonu).");
  }
  return cfg;
}

function prevStructure(projectId: string, userId: string = GUEST_USER_ID): Structure {
  const latest = getLatestVersion(projectId);
  return latest ? (JSON.parse(latest.structureJson) as Structure) : emptyStructure(getProjectRow(projectId, userId).title);
}

export const startClarify = (projectId: string, userInput: string, userId: string = GUEST_USER_ID) =>
  withProjectLock(projectId, () => startUnlocked(projectId, userInput, userId));

async function startUnlocked(projectId: string, userInput: string, userId: string): Promise<ClarifySessionDto> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const input = userInput.trim();
  if (!input) throw new LlmError("Ekleme metni boş olamaz.");
  if (getActiveClarify(projectId)) {
    throw new LlmError("Bu projede devam eden bir netleştirme oturumu var. Önce 'Ekleme Tamam' ile bitirin veya 'Vazgeç'in.");
  }
  const cfg = requireModel(userId);
  const t = now();
  const row = {
    id: newId(),
    projectId,
    userInput: input,
    status: "active",
    roundsJson: "[]",
    createdAt: t,
    updatedAt: t,
  };
  db.insert(schema.clarifySessions).values(row).run();

  const resp = await chatJson(
    cfg,
    buildClarifyMessages(p.title, prevStructure(projectId, userId), input, []),
    clarifyResponseSchema,
    CLARIFY_OPTS
  );
  const rounds: ClarifyRound[] =
    !resp.done && resp.questions.length > 0 ? [{ questions: resp.questions, answers: [] }] : [];
  const updatedAt = now();
  db.update(schema.clarifySessions)
    .set({ roundsJson: JSON.stringify(rounds), updatedAt })
    .where(eq(schema.clarifySessions.id, row.id))
    .run();
  return rowToDto({ ...row, roundsJson: JSON.stringify(rounds), updatedAt });
}

export const answerClarify = (
  projectId: string,
  sid: string,
  answers: { questionId: string; answer: string }[],
  userId: string = GUEST_USER_ID
) => withProjectLock(projectId, () => answerUnlocked(projectId, sid, answers, userId));

async function answerUnlocked(
  projectId: string,
  sid: string,
  answers: { questionId: string; answer: string }[],
  userId: string
): Promise<ClarifySessionDto> {
  const db = getDb();
  const p = getProjectRow(projectId, userId);
  const r = getClarifyRow(projectId, sid);
  if (!r) throw new LlmError("Netleştirme oturumu bulunamadı.", 404);
  if (r.status !== "active") throw new LlmError("Bu oturum aktif değil.");

  const rounds = JSON.parse(r.roundsJson) as ClarifyRound[];
  const last = rounds[rounds.length - 1];
  if (!last || last.answers.length > 0) throw new LlmError("Yanıt bekleyen soru yok.");

  last.answers = last.questions.map((q) => ({
    questionId: q.id,
    answer: (answers.find((a) => a.questionId === q.id)?.answer ?? "").trim(),
  }));

  let updated = rounds;
  if (rounds.length < MAX_ROUNDS) {
    const cfg = requireModel(userId);
    const resp = await chatJson(
      cfg,
      buildClarifyMessages(p.title, prevStructure(projectId, userId), r.userInput, rounds),
      clarifyResponseSchema,
      CLARIFY_OPTS
    );
    if (!resp.done && resp.questions.length > 0) {
      updated = [...rounds, { questions: resp.questions, answers: [] }];
    }
  }
  const updatedAt = now();
  db.update(schema.clarifySessions)
    .set({ roundsJson: JSON.stringify(updated), updatedAt })
    .where(eq(schema.clarifySessions.id, sid))
    .run();
  return rowToDto({ ...r, roundsJson: JSON.stringify(updated), updatedAt });
}

/** "Ekleme Tamam": son hali kabul et -> yeni versiyon. */
export async function commitClarify(
  projectId: string,
  sid: string,
  userId: string = GUEST_USER_ID
): Promise<{ version: VersionDto; session: ClarifySessionDto }> {
  getProjectRow(projectId, userId);
  const r = getClarifyRow(projectId, sid);
  if (!r) throw new LlmError("Netleştirme oturumu bulunamadı.", 404);
  if (r.status !== "active") throw new LlmError("Bu oturum aktif değil.");

  const rounds = JSON.parse(r.roundsJson) as ClarifyRound[];
  const transcript = clarifyTranscript(rounds);
  const enriched = transcript
    ? `${r.userInput}\n\n--- Netleştirme Soruları ve Yanıtları ---\n${transcript}`
    : r.userInput;

  const updatedAt = now();
  // Sürüm yazımı ve oturumun "completed" işareti aynı transaction'da.
  const version = await iterateProject(projectId, enriched, userId, (tx) => {
    tx.update(schema.clarifySessions)
      .set({ status: "completed", updatedAt })
      .where(eq(schema.clarifySessions.id, sid))
      .run();
  });
  return { version, session: rowToDto({ ...r, status: "completed", updatedAt }) };
}

export function cancelClarify(projectId: string, sid: string, userId: string = GUEST_USER_ID): void {
  const db = getDb();
  getProjectRow(projectId, userId);
  const r = getClarifyRow(projectId, sid);
  if (!r) throw new LlmError("Netleştirme oturumu bulunamadı.", 404);
  db.update(schema.clarifySessions)
    .set({ status: "cancelled", updatedAt: now() })
    .where(eq(schema.clarifySessions.id, sid))
    .run();
}