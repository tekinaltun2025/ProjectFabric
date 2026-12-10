import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../db";
import { ApiError, newId, now } from "../api-utils";
import { getSettings, mergeStoredKey } from "../settings";

/**
 * K-02b model bağlantıları. API anahtarı yalnız sunucuda saklanır; istemciye maskeli döner, loga ve
 * agent_runs kaydına yazılmaz. Adres değişip anahtar boş gelirse eski anahtar yeni adrese TAŞINMAZ (mergeStoredKey).
 */

export const profileInputSchema = z.object({
  label: z.string().trim().min(1, "Ad boş olamaz.").max(80),
  baseUrl: z.string().trim().min(1, "Adres boş olamaz.").max(500),
  modelName: z.string().trim().min(1, "Model adı boş olamaz.").max(200),
  apiKey: z.string().max(500).default(""),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

export interface ProfileDto {
  id: string;
  label: string;
  baseUrl: string;
  modelName: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  createdAt: string;
}

type Row = typeof schema.agentModelProfiles.$inferSelect;

const maskKey = (k: string) => (k.length === 0 ? "" : k.length < 12 ? "••••" : `${k.slice(0, 4)}••••${k.slice(-4)}`);

export function profileDto(r: Row): ProfileDto {
  return { id: r.id, label: r.label, baseUrl: r.baseUrl, modelName: r.modelName, hasApiKey: r.apiKey.length > 0, apiKeyMasked: maskKey(r.apiKey), createdAt: new Date(r.createdAt).toISOString() };
}

/** Adres: http/https, kullanıcı-parola içermez. Sondaki / atılır. */
export function normalizeBaseUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ApiError("Adres geçerli bir URL değil (örn. http://localhost:1234/v1).", 400);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new ApiError("Adres http:// ya da https:// ile başlamalı.", 400);
  if (u.username || u.password) throw new ApiError("Adresin içine kullanıcı adı/parola yazmayın; anahtarı ayrı alana girin.", 400);
  return raw.replace(/\/+$/, "");
}

export function parseProfileInput(input: unknown): ProfileInput {
  const r = profileInputSchema.safeParse(input);
  if (!r.success) throw new ApiError(r.error.issues[0]?.message ?? "Geçersiz model bağlantısı.", 400);
  if (/[\u0000-\u001f\u007f]/.test(r.data.modelName + r.data.apiKey + r.data.label)) throw new ApiError("Alanlarda kontrol karakteri olamaz.", 400);
  return { ...r.data, baseUrl: normalizeBaseUrl(r.data.baseUrl) };
}

const owned = (userId: string, id: string) => and(eq(schema.agentModelProfiles.id, id), eq(schema.agentModelProfiles.userId, userId));

export function getProfileRow(userId: string, id: string): Row {
  const r = getDb().select().from(schema.agentModelProfiles).where(owned(userId, id)).get();
  if (!r) throw new ApiError("Model bağlantısı bulunamadı.", 404);
  return r;
}

export function listProfiles(userId: string): ProfileDto[] {
  return getDb().select().from(schema.agentModelProfiles).where(eq(schema.agentModelProfiles.userId, userId)).orderBy(schema.agentModelProfiles.createdAt).all().map(profileDto);
}

/** `fromApp`: uygulamanın kendi LLM ayarı (adres, model, anahtar) sunucuda kopyalanır; anahtar istemciye hiç gitmez. */
export function createProfile(userId: string, input: unknown, fromApp = false): ProfileDto {
  let p: ProfileInput;
  if (fromApp) {
    const s = getSettings(userId);
    const label = typeof (input as { label?: unknown })?.label === "string" && (input as { label: string }).label.trim() ? (input as { label: string }).label : "Uygulamanın LLM ayarı";
    p = parseProfileInput({ label, baseUrl: s.baseUrl, modelName: s.modelName, apiKey: s.apiKey });
  } else p = parseProfileInput(input);
  const row: Row = { id: newId(), userId, label: p.label, baseUrl: p.baseUrl, modelName: p.modelName, apiKey: p.apiKey, createdAt: now() };
  getDb().insert(schema.agentModelProfiles).values(row).run();
  return profileDto(row);
}

export function updateProfile(userId: string, id: string, input: unknown): ProfileDto {
  const cur = getProfileRow(userId, id);
  const p = parseProfileInput(input);
  const apiKey = mergeStoredKey(cur, p); // adres değiştiyse ve anahtar boşsa 400
  getDb().update(schema.agentModelProfiles).set({ label: p.label, baseUrl: p.baseUrl, modelName: p.modelName, apiKey }).where(owned(userId, id)).run();
  return profileDto(getProfileRow(userId, id));
}

export function deleteProfile(userId: string, id: string): void {
  getProfileRow(userId, id);
  const db = getDb();
  db.update(schema.projectWorkspaces).set({ modelProfileId: null }).where(eq(schema.projectWorkspaces.modelProfileId, id)).run();
  db.delete(schema.agentModelProfiles).where(owned(userId, id)).run();
}

/** Bağlantı testi için girdiyi çözer: `id` verilmişse boş anahtar kayıtlıdan gelir (adres değiştiyse gelmez). */
export function resolveForTest(userId: string, input: unknown, id?: string): { baseUrl: string; modelName: string; apiKey: string } {
  const p = parseProfileInput(input);
  const apiKey = id ? mergeStoredKey(getProfileRow(userId, id), p) : p.apiKey;
  return { baseUrl: p.baseUrl, modelName: p.modelName, apiKey };
}
