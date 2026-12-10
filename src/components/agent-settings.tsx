"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, XCircle, PlugZap, Pencil, Trash2, Plus, AlertTriangle } from "lucide-react";
import { clientApi, type AgentConfig, type AgentInfoDto, type PreflightResult, type ProfileBody, type ProfileDto } from "@/lib/client-api";
import { Badge, Button, Field, Input, Select, Spinner, Textarea } from "./ui";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const TEMPLATES: { id: string; label: string; baseUrl: string }[] = [
  { id: "lmstudio", label: "Yerel: LM Studio", baseUrl: "http://localhost:1234/v1" },
  { id: "ollama", label: "Yerel: Ollama", baseUrl: "http://localhost:11434/v1" },
  { id: "custom", label: "Özel adres", baseUrl: "" },
];

/** Ayarlar > Kod ajanı sekmesi: ajan listesi, izinler, sınırlar ve kodlama modeli bağlantıları (Faz 4, K-02a / K-02b). */
export default function AgentSettings() {
  const [agents, setAgents] = useState<AgentInfoDto[] | null>(null);
  const [saved, setSaved] = useState<AgentConfig | null>(null);
  const [form, setForm] = useState<AgentConfig | null>(null);
  const [allowedText, setAllowedText] = useState("");
  const [ack, setAck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const a = await clientApi.agents();
      setAgents(a.agents);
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

  if (!form || !agents || !saved) {
    return error ? <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{error}</p> : <div className="flex justify-center py-8"><Spinner className="h-6 w-6 text-accent2" /></div>;
  }

  const set = <K extends keyof AgentConfig>(k: K, v: AgentConfig[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const defAgent = agents.find((a) => a.id === form.defaultAgentId) ?? agents[0];
  const permOpt = defAgent.permissionOptions.find((o) => o.id === form.permission);
  const needsAck = !!permOpt?.warning && saved.permission !== form.permission;
  const allowedLines = allowedText.split("\n").map((l) => l.trim()).filter(Boolean);

  const save = async () => {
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
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Kod ajanı</h3>
          <p className="text-[11px] text-muted">"Kodla" bu ajanı bilgisayarınızda başlatır. Her ajan kendi hesabıyla çalışır; ücret ve kota o sağlayıcıya aittir.</p>
        </div>
        <Field label="Varsayılan ajan" hint="Projeler, Kodla sekmesinde kendi ajanını seçmedikçe bunu kullanır. Kurulu olmayan seçilemez.">
          <Select className="w-full" value={form.defaultAgentId} onChange={(e) => set("defaultAgentId", e.target.value)}>
            {agents.map((a) => (
              <option key={a.id} value={a.id} disabled={!a.detect.installed && a.id !== saved.defaultAgentId && !(a.id === "custom" ? form.customCommand : form.commandPaths[a.id])}>
                {a.label}{a.detect.installed ? "" : " (kurulu değil)"}
              </option>
            ))}
          </Select>
        </Field>

        <ul className="space-y-2">
          {agents.map((a) => (
            <li key={a.id} className="space-y-1.5 rounded-lg border border-edge bg-panel2/50 p-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <b>{a.label}</b>
                {a.detect.installed ? <Badge tone="added">kurulu</Badge> : <Badge tone="removed">kurulu değil</Badge>}
                {a.detect.version && <span className="text-[11px] text-muted">{a.detect.version}</span>}
                {!a.verification.realRunTested && <Badge>gerçek çalıştırma denenmedi</Badge>}
                {a.sandbox === "yok" && <Badge tone="removed">sandbox yok</Badge>}
                {a.supportsCustomModel && <Badge tone="accent">özel model</Badge>}
              </div>
              <p className="text-[11px] text-muted">{a.description}</p>
              <p className="text-[10px] text-muted/80">Doğrulama ({a.verification.verifiedAt}): {a.verification.sources.join(" · ")}</p>
              {!a.detect.installed && a.detect.hint && <p className="text-[11px] text-modified">{a.detect.hint}</p>}
              {a.id !== "custom" ? (
                <Input
                  className="text-xs"
                  value={form.commandPaths[a.id] ?? ""}
                  onChange={(e) => set("commandPaths", { ...form.commandPaths, [a.id]: e.target.value })}
                  placeholder={`Komutun tam yolu (boşsa PATH'te aranır), ör. /home/kullanici/.local/bin/${a.id === "claude-code" ? "claude" : a.id}`}
                />
              ) : (
                <div className="space-y-1.5">
                  <Input className="text-xs" value={form.customCommand} onChange={(e) => set("customCommand", e.target.value)} placeholder="Komut (mutlak yol ya da PATH'te bulunan ad)" />
                  <Input className="text-xs" value={form.customArgs} onChange={(e) => set("customArgs", e.target.value)} placeholder={`Argümanlar, ör. --mod "ince ayar" {TASK_FILE}`} />
                  <p className="text-[10px] text-muted">Kabuk yoktur; argümanlar boşluktan bölünür, tırnak desteklenir. Görev metni stdin'den verilir, {"{TASK_FILE}"} görev dosyasının yoludur.</p>
                </div>
              )}
              <p className="text-[10px] text-muted/80">{a.supportsCustomModel ? "Model bağlantısı: " : "Model bağlantısı kapalı. "}{a.customModelNote}</p>
            </li>
          ))}
        </ul>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted">İzin düzeyi ({defAgent.label})</legend>
          {defAgent.permissionOptions.map((o) => (
            <label key={o.id} className="flex cursor-pointer items-start gap-2 text-xs">
              <input type="radio" name="perm" className="mt-0.5 accent-indigo-500" checked={form.permission === o.id} onChange={() => { set("permission", o.id); setAck(false); }} />
              <span>{o.label}</span>
            </label>
          ))}
          {!permOpt && form.permission !== "varsayilan" && <p className="text-[11px] text-muted">Seçili düzey bu ajanda yok; çalıştırmada varsayılan düzey kullanılır.</p>}
          {permOpt?.warning && (
            <div className="space-y-1.5 rounded-md border border-removed/40 bg-removed/10 p-2.5">
              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-removed"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{permOpt.warning}</p>
              {needsAck && (
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <input type="checkbox" className="accent-indigo-500" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Riski anladım, bu düzeyi açmak istiyorum
                </label>
              )}
            </div>
          )}
          {permOpt?.note && <p className="rounded-md border border-modified/40 bg-modified/10 p-2 text-[11px] leading-relaxed text-modified">{permOpt.note}</p>}
          {form.permission === "komut-izinli" && permOpt && (
            <Field label="İzinli komut önekleri (her satıra bir tane)" hint="Örn. npm test, npm run build. Önek ve sonrasındaki argümanlar çalışır (npm test --watch dahil). Zincirlenen komutlarda (&&, |, ;) her parça izinli olmalı. ( ) * , karakterleri kullanılamaz.">
              <Textarea rows={4} value={allowedText} onChange={(e) => setAllowedText(e.target.value)} placeholder={"npm test\nnpm run build"} className="font-mono text-xs" />
            </Field>
          )}
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Süre sınırı (dakika)">
            <Input type="number" min={1} max={1440} value={Math.round(form.timeoutSeconds / 60)} onChange={(e) => set("timeoutSeconds", Math.max(60, Math.round(Number(e.target.value) * 60)))} />
          </Field>
          <Field label="Çıktı sınırı (MB)">
            <Input type="number" min={1} max={1024} value={form.maxLogMb} onChange={(e) => set("maxLogMb", Math.max(1, Math.round(Number(e.target.value))))} />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Düzeltme turu" hint="Testler kalınca ustaya verilecek en çok tur. 0 = kapalı.">
            <Input type="number" min={0} max={10} value={form.fixRounds} onChange={(e) => set("fixRounds", Math.min(10, Math.max(0, Math.round(Number(e.target.value)))))} data-testid="fix-rounds" />
          </Field>
          <Field label="Çıktı satırı" hint="Düzeltme görevine eklenen test çıktısının son satır sayısı.">
            <Input type="number" min={5} max={2000} value={form.fixTailLines} onChange={(e) => set("fixTailLines", Math.min(2000, Math.max(5, Math.round(Number(e.target.value)))))} />
          </Field>
          <Field label="Test süre sınırı (dk)">
            <Input type="number" min={1} max={1440} value={Math.round(form.testTimeoutSeconds / 60)} onChange={(e) => set("testTimeoutSeconds", Math.max(60, Math.round(Number(e.target.value) * 60)))} />
          </Field>
        </div>
        <div className="space-y-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input type="checkbox" className="accent-indigo-500" checked={form.memoryLimitEnabled} onChange={(e) => set("memoryLimitEnabled", e.target.checked)} /> Ajana bellek sınırı koy (systemd-run)
          </label>
          {form.memoryLimitEnabled && (
            <Field label="Bellek sınırı" hint="Örn. 8G ya da 4096M. Bellek dolunca ajan durdurulur; bilgisayarın geri kalanı etkilenmez.">
              <Input value={form.memoryMax} onChange={(e) => set("memoryMax", e.target.value)} />
            </Field>
          )}
        </div>

        {error && <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{error}</p>}
        <div className="flex justify-end">
          <Button variant="primary" onClick={save} busy={saving} disabled={needsAck && !ack}>{flash ? "Kaydedildi ✓" : "Ajan ayarlarını kaydet"}</Button>
        </div>
      </section>

      <hr className="border-edge" />
      <ProfilesSection />
    </div>
  );
}

/** Kodlama modeli bağlantıları (K-02b). Anahtar yalnız sunucuda; burada hiç görünmez. */
function ProfilesSection() {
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

  const remove = async (p: ProfileDto) => {
    if (!confirm(`"${p.label}" bağlantısı silinsin mi? Bu bağlantıyı seçen projelerde seçim kalkar.`)) return;
    try {
      await clientApi.deleteProfile(p.id);
      await load();
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Kodlama modeli bağlantıları</h3>
        <p className="text-[11px] text-muted">Ücretsiz yol: yerel ya da verdiğiniz adresteki OpenAI uyumlu bir modelle kodlama (özel model destekleyen ajanlarla). Anahtar yalnız sunucuda saklanır ve istemciye hiç dönmez.</p>
      </div>

      {profiles === null ? <Spinner className="h-5 w-5 text-accent2" /> : profiles.length === 0 && !editing ? <p className="text-xs text-muted">Henüz bağlantı yok.</p> : (
        <ul className="space-y-1.5">
          {profiles.map((p) => (
            <li key={p.id} className="flex items-center gap-2 rounded-lg border border-edge bg-panel2/50 px-2.5 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.label}</p>
                <p className="truncate font-mono text-[10px] text-muted">{p.baseUrl} · {p.modelName}{p.hasApiKey ? ` · ${p.apiKeyMasked}` : " · anahtarsız"}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => edit({ id: p.id, form: { label: p.label, baseUrl: p.baseUrl, modelName: p.modelName, apiKey: "" } })} aria-label="Düzenle"><Pencil className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="sm" onClick={() => remove(p)} aria-label="Sil"><Trash2 className="h-3.5 w-3.5" /></Button>
            </li>
          ))}
        </ul>
      )}

      {!editing && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted">Yeni bağlantı (şablon seç):</p>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATES.map((t) => (
              <Button key={t.id} size="sm" onClick={() => edit({ form: { label: t.id === "custom" ? "" : t.label.replace("Yerel: ", ""), baseUrl: t.baseUrl, modelName: "", apiKey: "" } })}><Plus className="h-3 w-3" /> {t.label}</Button>
            ))}
            <Button size="sm" onClick={fromApp} busy={busy === "app"}><Plus className="h-3 w-3" /> Uygulamanın kendi LLM ayarını kullan</Button>
          </div>
        </div>
      )}

      {editing && (
        <div className="space-y-2.5 rounded-lg border border-accent/40 bg-panel2/60 p-3">
          <p className="text-xs font-semibold">{editing.id ? "Bağlantıyı düzenle" : "Yeni bağlantı"}</p>
          <Field label="Ad"><Input value={editing.form.label} onChange={(e) => setField("label", e.target.value)} placeholder="örn. LM Studio" /></Field>
          <Field label="Adres (OpenAI uyumlu)" hint="Adres varsayılan bir şablon değeridir; değiştirebilirsiniz.">
            <Input value={editing.form.baseUrl} onChange={(e) => setField("baseUrl", e.target.value)} placeholder="http://localhost:1234/v1" />
          </Field>
          <Field label="API anahtarı" hint={cur?.hasApiKey ? `Kayıtlı anahtar: ${cur.apiKeyMasked}. Boş bırakırsanız korunur; adresi değiştirirseniz yeniden girmeniz gerekir.` : "Yerel sunucular için genelde gerekmez."}>
            <Input type="password" autoComplete="off" value={editing.form.apiKey} onChange={(e) => setField("apiKey", e.target.value)} placeholder={cur?.hasApiKey ? "(değiştirmek için yazın)" : "(isteğe bağlı)"} />
          </Field>
          <Field label="Model adı" hint="Listeden seçin ya da elle yazın.">
            <div className="flex gap-2">
              <Input list="profile-model-options" value={editing.form.modelName} onChange={(e) => setField("modelName", e.target.value)} placeholder="model adı" />
              <datalist id="profile-model-options">{models.map((m) => <option key={m} value={m} />)}</datalist>
              <Button size="sm" onClick={fetchModels} busy={busy === "models"} disabled={!editing.form.baseUrl}>Modelleri getir</Button>
            </div>
          </Field>
          {test && (
            <ul className={`space-y-1 rounded-md border p-2.5 text-xs ${test.ok ? "border-added/40 bg-added/10" : "border-removed/40 bg-removed/10"}`}>
              {test.steps.map((s) => (
                <li key={s.id} className="flex items-start gap-1.5">
                  {s.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-added" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-removed" />}
                  <span>{s.label}{s.message ? `: ${s.message}` : ""}</span>
                </li>
              ))}
              {test.ok && <li className="text-[11px] text-muted">Bağlantı hazır ({test.latencyMs} ms).</li>}
            </ul>
          )}
          {error && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => edit(null)}>Vazgeç</Button>
            <Button variant="subtle" onClick={runTest} busy={busy === "test"} disabled={!editing.form.baseUrl || !editing.form.modelName}><PlugZap className="h-3.5 w-3.5" /> Bağlantıyı test et</Button>
            <Button variant="primary" onClick={saveProfile} busy={busy === "save"} disabled={!editing.form.label.trim() || !editing.form.baseUrl || !editing.form.modelName}>Kaydet</Button>
          </div>
        </div>
      )}
      {!editing && error && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{error}</p>}
    </section>
  );
}
