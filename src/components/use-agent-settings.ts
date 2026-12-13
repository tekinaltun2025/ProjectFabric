"use client";

import { useCallback, useEffect, useState } from "react";
import { clientApi, type AgentConfig, type AgentInfoDto, type PreflightResult, type ProfileBody, type ProfileDto } from "@/lib/client-api";

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const PROFILE_TEMPLATES: { id: string; label: string; baseUrl: string }[] = [
  { id: "lmstudio", label: "Yerel: LM Studio", baseUrl: "http://localhost:1234/v1" },
  { id: "ollama", label: "Yerel: Ollama", baseUrl: "http://localhost:11434/v1" },
  { id: "custom", label: "Özel adres", baseUrl: "" },
];

/** Ajanın PATH'teki komut adı (yer tutucu metinler için). */
export const commandName = (id: string) => ({ "claude-code": "claude", antigravity: "agy" } as Record<string, string>)[id] ?? id;

/** Kod ajanı ayarı: ajan listesi, izin düzeyi, sınırlar (Faz 4, K-02a). Klasik ve yeni tasarım ortak kullanır. */
export function useAgentSettings() {
  const [agents, setAgents] = useState<AgentInfoDto[] | null>(null);
  const [saved, setSaved] = useState<AgentConfig | null>(null);
  const [form, setForm] = useState<AgentConfig | null>(null);
  /** Kayıtlı ama artık var olmayan usta kimliği gibi durumlarda sunucunun verdiği notlar. */
  const [notices, setNotices] = useState<string[]>([]);
  const [allowedText, setAllowedText] = useState("");
  const [ack, setAck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const a = await clientApi.agents();
      setAgents(a.agents);
      setNotices(a.notices);
      setSaved(a.config);
      setForm(a.config);
      setAllowedText(a.config.allowedCommands.join("\n"));
      setAck(false);
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof AgentConfig>(k: K, v: AgentConfig[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const defAgent = agents && form ? agents.find((a) => a.id === form.defaultAgentId) ?? agents[0] : null;
  const permOpt = defAgent && form ? defAgent.permissionOptions.find((o) => o.id === form.permission) : undefined;
  const needsAck = !!permOpt?.warning && !!saved && !!form && saved.permission !== form.permission;
  const allowedLines = allowedText.split("\n").map((l) => l.trim()).filter(Boolean);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError(null);
    try {
      const { config } = await clientApi.saveAgentConfig({ ...form, allowedCommands: allowedLines });
      setSaved(config);
      setForm(config);
      setAllowedText(config.allowedCommands.join("\n"));
      setAck(false);
      setFlash(true);
      setTimeout(() => setFlash(false), 2500);
      const a = await clientApi.agents();
      setAgents(a.agents);
      setNotices(a.notices);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  };

  return { agents, notices, saved, form, allowedText, setAllowedText, ack, setAck, saving, flash, error, set, defAgent, permOpt, needsAck, allowedLines, save };
}

/** Kodlama modeli bağlantıları (K-02b). Anahtar yalnız sunucuda; burada hiç görünmez. Silmede `ask` ile onay alınır (klasikte tarayıcı penceresi). */
export function useProfiles() {
  const [profiles, setProfiles] = useState<ProfileDto[] | null>(null);
  const [editing, setEditing] = useState<{ id?: string; form: ProfileBody } | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [test, setTest] = useState<PreflightResult | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | "models" | "app" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setProfiles((await clientApi.listProfiles()).profiles);
    } catch (e) {
      setError(errText(e));
      setProfiles([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const edit = (e: typeof editing) => {
    setEditing(e);
    setModels([]);
    setTest(null);
    setError(null);
  };
  const cur = editing?.id ? profiles?.find((p) => p.id === editing.id) : undefined;
  const setField = (k: keyof ProfileBody, v: string) => setEditing((s) => (s ? { ...s, form: { ...s.form, [k]: v } } : s));

  const runTest = async () => {
    if (!editing) return;
    setBusy("test");
    setError(null);
    setTest(null);
    try {
      const r = await clientApi.testProfile({ ...editing.form, id: editing.id });
      setTest(r);
      if (r.models.length) setModels(r.models);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const fetchModels = async () => {
    if (!editing) return;
    setBusy("models");
    setError(null);
    try {
      const r = await clientApi.testProfile({ ...editing.form, modelName: editing.form.modelName || "model", id: editing.id });
      setModels(r.models);
      if (r.models.length === 0) setError(r.steps.find((s) => !s.ok)?.message ?? "Adres model listesi döndürmedi.");
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const saveProfile = async () => {
    if (!editing) return;
    setBusy("save");
    setError(null);
    try {
      if (editing.id) await clientApi.updateProfile(editing.id, editing.form);
      else await clientApi.createProfile(editing.form);
      await load();
      edit(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const fromApp = async () => {
    setBusy("app");
    setError(null);
    try {
      await clientApi.createProfileFromApp();
      await load();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (p: ProfileDto, ask: (message: string) => boolean | Promise<boolean> = (m) => confirm(m)) => {
    if (!(await ask(`"${p.label}" bağlantısı silinsin mi? Bu bağlantıyı seçen projelerde seçim kalkar.`))) return;
    try {
      await clientApi.deleteProfile(p.id);
      await load();
    } catch (e) {
      setError(errText(e));
    }
  };

  return { profiles, editing, models, test, busy, error, edit, cur, setField, runTest, fetchModels, saveProfile, fromApp, remove };
}
