import type { Settings } from "../types";

/** Sağlayıcı ön ayarları — istemci ve sunucuda ortak kullanılır (undici içermez). */
export const PROVIDER_PRESETS: Record<
  Settings["provider"],
  { label: string; baseUrl: string; defaultModel: string; needsKey: boolean }
> = {
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
    needsKey: true,
  },
  gemini: {
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-pro",
    needsKey: true,
  },
  anthropic: {
    label: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-5",
    needsKey: true,
  },
  custom: {
    label: "Özel / Yerel Sunucu (OpenAI Uyumlu)",
    baseUrl: "http://localhost:1234/v1",
    defaultModel: "",
    needsKey: false,
  },
};