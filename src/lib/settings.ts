import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { settingsSchema, type Settings } from "./types";
import { PROVIDER_PRESETS } from "./llm/providers";

/**
 * Ayarlar servisi. API anahtarı yalnızca sunucu tarafında saklanır;
 * istemciye asla gerçek anahtar dönmez (yalnızca maskeli gösterim).
 */

export function getSettings(): Settings {
  const db = getDb();
  const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.id, "default")).get();
  if (row) {
    return {
      provider: row.provider as Settings["provider"],
      baseUrl: row.baseUrl,
      apiKey: row.apiKey,
      modelName: row.modelName,
      temperature: row.temperature,
    };
  }
  // İlk çalıştırma: .env varsayılanları (yoksa yerel LM Studio ön ayarı).
  const provider = (process.env.LLM_PROVIDER as Settings["provider"]) || "custom";
  const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.custom;
  return settingsSchema.parse({
    provider,
    baseUrl: process.env.LLM_BASE_URL || preset.baseUrl,
    apiKey: process.env.LLM_API_KEY || "",
    modelName: process.env.LLM_MODEL_NAME || preset.defaultModel,
    temperature: process.env.LLM_TEMPERATURE ? Number(process.env.LLM_TEMPERATURE) : 0.3,
  });
}

export function saveSettings(input: Settings): Settings {
  const parsed = settingsSchema.parse(input);
  const db = getDb();
  const existing = db.select().from(schema.appSettings).where(eq(schema.appSettings.id, "default")).get();
  // apiKey boş gönderilirse mevcut anahtar korunur (istemci gerçek anahtarı bilmez).
  const apiKey = parsed.apiKey === "" && existing ? existing.apiKey : parsed.apiKey;
  const values = { ...parsed, apiKey };
  if (existing) {
    db.update(schema.appSettings).set(values).where(eq(schema.appSettings.id, "default")).run();
  } else {
    db.insert(schema.appSettings).values({ id: "default", ...values }).run();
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
