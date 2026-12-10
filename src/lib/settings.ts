import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { settingsSchema, type Settings } from "./types";
import { PROVIDER_PRESETS, DEFAULT_PROVIDER } from "./llm/providers";
import { GUEST_USER_ID } from "./users";
import { ApiError } from "./api-utils";

/**
 * Ayarlar servisi. API anahtarı yalnızca sunucu tarafında saklanır;
 * istemciye asla gerçek anahtar dönmez (yalnızca maskeli gösterim).
 */

export function getSettings(userId: string = GUEST_USER_ID): Settings {
  const db = getDb();
  const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.id, userId)).get();
  if (row) {
    return {
      provider: row.provider as Settings["provider"],
      baseUrl: row.baseUrl,
      apiKey: row.apiKey,
      modelName: row.modelName,
      temperature: row.temperature,
    };
  }
  // İlk çalıştırma: .env varsayılanları (yoksa ücretsiz Gemini ön ayarı).
  const provider = (process.env.LLM_PROVIDER as Settings["provider"]) || DEFAULT_PROVIDER;
  const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS[DEFAULT_PROVIDER];
  return settingsSchema.parse({
    provider,
    baseUrl: process.env.LLM_BASE_URL || preset.baseUrl,
    apiKey: process.env.LLM_API_KEY || "",
    modelName: process.env.LLM_MODEL_NAME || preset.defaultModel,
    temperature: process.env.LLM_TEMPERATURE ? Number(process.env.LLM_TEMPERATURE) : 0.3,
  });
}

const trimUrl = (u: string) => u.trim().replace(/\/+$/, "");
const KEY_REENTER = "Adres değişti, API anahtarını yeniden girin.";

/**
 * Kayıtlı anahtar yalnız kayıtlı adrese gider. Adres değiştiyse ve gövdede anahtar
 * yoksa kayıtlı anahtar kullanılmaz (yabancı adrese sızmasın).
 */
export function mergeStoredKey(stored: { baseUrl: string; apiKey: string }, incoming: { baseUrl: string; apiKey: string }): string {
  if (incoming.apiKey !== "") return incoming.apiKey;
  if (trimUrl(incoming.baseUrl) !== trimUrl(stored.baseUrl)) throw new ApiError(KEY_REENTER, 400);
  return stored.apiKey;
}

export function saveSettings(userId: string, input: Settings): Settings {
  const parsed = settingsSchema.parse(input);
  const db = getDb();
  const existing = db.select().from(schema.appSettings).where(eq(schema.appSettings.id, userId)).get();
  // apiKey boş gönderilirse mevcut anahtar korunur (istemci gerçek anahtarı bilmez); adres değiştiyse korunmaz.
  const apiKey = existing ? mergeStoredKey(existing, parsed) : parsed.apiKey;
  const values = { ...parsed, apiKey };
  if (existing) {
    db.update(schema.appSettings).set(values).where(eq(schema.appSettings.id, userId)).run();
  } else {
    db.insert(schema.appSettings).values({ id: userId, ...values }).run();
  }
  return { ...values };
}

/** İstemciye güvenli görünüm: anahtar maskeli. */
export function publicSettings(s: Settings) {
  return {
    provider: s.provider,
    baseUrl: s.baseUrl,
    modelName: s.modelName,
    temperature: s.temperature,
    hasApiKey: s.apiKey.length > 0,
    apiKeyMasked: s.apiKey ? `${s.apiKey.slice(0, 4)}••••${s.apiKey.slice(-4)}` : "",
  };
}
