"use client";

import { useEffect, useState } from "react";
import type { SettingsDto } from "@/lib/dto";
import type { Provider, Settings } from "@/lib/types";
import { PROVIDER_PRESETS } from "@/lib/llm/providers";
import { clientApi } from "@/lib/client-api";

export type LlmTestResult = { ok: boolean; latencyMs: number; reply?: string; error?: string };

/**
 * Model (LLM) ayarının durum ve eylem mantığı: klasik ayar penceresi ve yeni tasarımın Ayarlar sayfası aynı kancayı kullanır.
 * `open` false iken yüklemez. Anahtar yalnız sunucuda tutulur; burada maskeli hâli gelir.
 */
export function useLlmSettings(open: boolean) {
  const [form, setForm] = useState<Settings>({ provider: "gemini", baseUrl: PROVIDER_PRESETS.gemini.baseUrl, apiKey: "", modelName: PROVIDER_PRESETS.gemini.defaultModel, temperature: 0.3 });
  const [saved, setSaved] = useState<SettingsDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LlmTestResult | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    setTestResult(null);
    clientApi
      .getSettings()
      .then(({ settings }) => {
        setSaved(settings);
        setForm({ provider: settings.provider, baseUrl: settings.baseUrl, apiKey: "", modelName: settings.modelName, temperature: settings.temperature });
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [open]);

  const setProvider = (provider: Provider) => {
    const preset = PROVIDER_PRESETS[provider];
    setForm((f) => ({ ...f, provider, baseUrl: preset.baseUrl, modelName: preset.defaultModel }));
    setTestResult(null);
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await clientApi.testSettings(form);
      setTestResult(result);
    } catch (err) {
      setTestResult({ ok: false, latencyMs: 0, error: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { settings } = await clientApi.saveSettings(form);
      setSaved(settings);
      setForm((f) => ({ ...f, apiKey: "" }));
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return { form, setForm, saved, loading, saving, testing, testResult, savedFlash, error, setProvider, test, save };
}
