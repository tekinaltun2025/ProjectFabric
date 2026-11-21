import type { Provider } from "../types";

export interface ProviderPreset {
  label: string;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  models: string[];
  note?: string;
}

/**
 * Bilinen sağlayıcı ön ayarları. Ayarlar ekranında sağlayıcı seçilince
 * Base URL ve model otomatik dolar; kullanıcı yalnızca API anahtarını girer.
 * Varsayılan: ücretsiz katmanlı Google Gemini.
 */
export const PROVIDER_PRESETS: Record<Provider, ProviderPreset> = {
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    needsKey: true,
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1", "gpt-4.1-mini", "o4-mini", "o3"],
  },
  gemini: {
    label: "Google Gemini · ücretsiz katman",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3.5-flash-lite",
    needsKey: true,
    models: ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.5-flash", "gemini-flash-latest", "gemini-4-neon", "gemini-4-carbon"],
    note: "Ücretsiz anahtar: aistudio.google.com/apikey — gemini-3.5-flash-lite ve gemini-4-hydrogen ücretsiz katmanda (Neon/Carbon ücretli). flash-lite hızlı ve kararlı; hydrogen daha güçlü ama yoğun talepte 503 verebilir.",
  },
  anthropic: {
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-5",
    needsKey: true,
    models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-3-5-haiku-latest"],
    note: "OpenAI uyumlu uç nokta; Anthropic API anahtarı gerektirir.",
  },
  custom: {
    label: "Özel / Yerel (LM Studio, Ollama, llama.cpp…)",
    baseUrl: "http://localhost:1234/v1",
    defaultModel: "",
    needsKey: false,
    models: [],
    note: "OpenAI uyumlu herhangi bir uç nokta. Yerel sunucular için anahtar gerekmez.",
  },
};

/** Yeni kullanıcılar / ayarsız kurulumlar için varsayılan sağlayıcı. */
export const DEFAULT_PROVIDER: Provider = "gemini";
