"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { CheckCircle2, XCircle, PlugZap } from "lucide-react";
import type { SettingsDto } from "@/lib/dto";
import type { Provider, Settings } from "@/lib/types";
import { PROVIDER_PRESETS } from "@/lib/llm/providers";
import { clientApi } from "@/lib/client-api";
import { Button, Field, Input, Modal, Select, Spinner } from "./ui";
import AgentSettings from "./agent-settings";

/** Ayarlar formu (model ve kod ajanı sekmeleri). Klasik pencere ve yeni tasarımın Ayarlar sayfası ortak kullanır; `open` false iken yüklemez. */
export function SettingsForm({ open }: { open: boolean }) {
  const [form, setForm] = useState<Settings>({ provider: "gemini", baseUrl: PROVIDER_PRESETS.gemini.baseUrl, apiKey: "", modelName: PROVIDER_PRESETS.gemini.defaultModel, temperature: 0.3 });
  const [saved, setSaved] = useState<SettingsDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; reply?: string; error?: string } | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"llm" | "agent">("llm");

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

  return (
    <>
      <div className="mb-4 flex border-b border-edge">
        {([["llm", "Yapay zekâ modeli"], ["agent", "Kod ajanı"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={clsx("border-b-2 px-3 py-2 text-xs font-medium transition-colors cursor-pointer", tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "agent" ? (
        <AgentSettings />
      ) : loading ? (
        <div className="flex justify-center py-8"><Spinner className="h-6 w-6 text-accent2" /></div>
      ) : (
        <div className="space-y-3">
          <Field label="Sağlayıcı">
            <Select className="w-full" value={form.provider} onChange={(e) => setProvider(e.target.value as Provider)}>
              {(Object.keys(PROVIDER_PRESETS) as Provider[]).map((k) => (
                <option key={k} value={k}>{PROVIDER_PRESETS[k].label}</option>
              ))}
            </Select>
          </Field>
          {PROVIDER_PRESETS[form.provider].note && (
            <p className="rounded-md border border-accent/30 bg-accent/10 p-2 text-[11px] leading-relaxed text-accent2">
              {PROVIDER_PRESETS[form.provider].note}
            </p>
          )}
          {PROVIDER_PRESETS[form.provider].models.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS[form.provider].models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, modelName: m }))}
                  className={clsx(
                    "rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer transition-colors",
                    form.modelName === m
                      ? "border-accent bg-accent/20 text-accent2"
                      : "border-edge bg-panel2 text-muted hover:text-fg"
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
          <Field label="Base URL" hint="Sağlayıcı seçilince otomatik dolar. Yerel: http://localhost:11434/v1 (Ollama), http://localhost:8080/v1 (llama.cpp)">
            <Input value={form.baseUrl} onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))} placeholder="https://api.openai.com/v1" />
          </Field>
          <Field label="API Anahtarı" hint={saved?.hasApiKey ? `Kayıtlı anahtar: ${saved.apiKeyMasked} — boş bırakırsanız korunur.` : "Yerel modeller için opsiyonel."}>
            <Input type="password" value={form.apiKey} onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))} placeholder={saved?.hasApiKey ? "(değiştirmek için yazın)" : "sk-… (opsiyonel)"} autoComplete="off" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Model Adı" hint="Yukarıdaki listeden seçin veya özel model adı yazın.">
              <Input list="llm-model-options" value={form.modelName} onChange={(e) => setForm((f) => ({ ...f, modelName: e.target.value }))} placeholder="gemini-3.5-flash-lite / gpt-4o / claude-sonnet-4-5" />
              <datalist id="llm-model-options">
                {PROVIDER_PRESETS[form.provider].models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Field>
            <Field label="Temperature (0–2)">
              <Input type="number" min={0} max={2} step={0.1} value={form.temperature} onChange={(e) => setForm((f) => ({ ...f, temperature: Number(e.target.value) }))} />
            </Field>
          </div>

          {testResult && (
            <div className={`flex items-start gap-2 rounded-md border p-2.5 text-xs ${testResult.ok ? "border-added/40 bg-added/10" : "border-removed/40 bg-removed/10"}`}>
              {testResult.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-added" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-removed" />}
              <div>
                {testResult.ok ? (
                  <p>Bağlantı başarılı ({testResult.latencyMs} ms). Yanıt: “{testResult.reply}”</p>
                ) : (
                  <p className="break-all">{testResult.error}</p>
                )}
              </div>
            </div>
          )}
          {error && <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{error}</p>}

          <p className="text-[11px] text-muted">
            API anahtarları yalnızca sunucu tarafında saklanır ve istemciye asla gönderilmez. Tüm sağlayıcılar OpenAI-uyumlu uç nokta üzerinden kullanılır.
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="subtle" onClick={test} busy={testing} disabled={!form.baseUrl || !form.modelName}>
              <PlugZap className="h-3.5 w-3.5" /> Bağlantıyı Test Et
            </Button>
            <Button variant="primary" onClick={save} busy={saving} disabled={!form.baseUrl || !form.modelName}>
              {savedFlash ? "Kaydedildi ✓" : "Kaydet"}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

export default function SettingsModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Ayarlar" wide>
      <SettingsForm open={open} />
    </Modal>
  );
}
