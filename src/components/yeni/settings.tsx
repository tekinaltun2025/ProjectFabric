"use client";

import { useState } from "react";
import { CheckCircle2, PlugZap, XCircle } from "lucide-react";
import clsx from "clsx";
import type { Provider } from "@/lib/types";
import { PROVIDER_PRESETS } from "@/lib/llm/providers";
import { Badge, Button, Checkbox, ChoiceList, Field, Fold, Input, Notice, Page, PageHeader, Select, Spinner, Textarea } from "./ui";
import { useLlmSettings } from "../use-llm-settings";
import { agentTitle } from "./format";
import { PROFILE_TEMPLATES, commandName, useAgentSettings, useProfiles } from "../use-agent-settings";

type Part = "model" | "agent" | "profiles";
const PARTS: { id: Part; label: string }[] = [
  { id: "model", label: "Model" },
  { id: "agent", label: "Kod ustası" },
  { id: "profiles", label: "Kodlama modeli bağlantıları" },
];

/**
 * Ayarlar (tasarım belgesi 4.8): tam sayfa; solda alt başlıklar (telefonda üstte alt alta liste, yatay kaydırma yok).
 * Her bölüm tek sütun form: alan başına bir satır, etiket üstte. Mantık klasik ayar ekranıyla ortak kancalarda
 * (use-llm-settings.ts, use-agent-settings.ts).
 */
export default function SettingsPage() {
  const [part, setPart] = useState<Part>("model");
  return (
    <Page wide>
      <PageHeader title="Ayarlar" />
      <div className="grid gap-6 min-[900px]:grid-cols-[200px_minmax(0,1fr)] min-[900px]:gap-12">
        <nav aria-label="Ayar bölümleri" className="space-y-1 self-start min-[900px]:sticky min-[900px]:top-0">
          {PARTS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-current={part === p.id ? "page" : undefined}
              onClick={() => setPart(p.id)}
              className={clsx(
                "flex min-h-11 w-full cursor-pointer items-center rounded-[10px] px-3 text-left text-base transition-colors hover:bg-panel2",
                part === p.id ? "bg-panel2 font-semibold shadow-[inset_3px_0_0_var(--color-accent)]" : "text-fg"
              )}
            >
              {p.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 max-w-[760px]">
          {part === "model" && <ModelPart />}
          {part === "agent" && <AgentPart />}
          {part === "profiles" && <ProfilesPart />}
        </div>
      </div>
    </Page>
  );
}

function PartTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-xl font-bold leading-7">{title}</h2>
      {hint && <p className="mt-1 max-w-[72ch] text-base text-muted">{hint}</p>}
    </div>
  );
}

/* ---------------- Model ---------------- */

function ModelPart() {
  const { form, setForm, saved, loading, saving, testing, testResult, savedFlash, error, setProvider, test, save } = useLlmSettings(true);
  if (loading) return <div className="flex justify-center py-12"><Spinner className="h-6 w-6 text-accent2" /></div>;
  const preset = PROVIDER_PRESETS[form.provider];
  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.baseUrl && form.modelName) void save();
      }}
    >
      <PartTitle title="Model" hint="Planını düşünen, soru soran ve analiz yapan yapay zekâ modeli." />
      <Field label="Sağlayıcı">
        <Select className="block w-full" value={form.provider} onChange={(e) => setProvider(e.target.value as Provider)}>
          {(Object.keys(PROVIDER_PRESETS) as Provider[]).map((k) => <option key={k} value={k}>{PROVIDER_PRESETS[k].label}</option>)}
        </Select>
      </Field>
      {preset.note && <Notice>{preset.note}</Notice>}
      <Field label="Adres" hint="Sağlayıcıyı seçince kendiliğinden dolar. Yerel örnekler: http://localhost:11434/v1 (Ollama), http://localhost:8080/v1 (llama.cpp).">
        <Input value={form.baseUrl} onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))} placeholder="https://api.openai.com/v1" autoComplete="off" spellCheck={false} />
      </Field>
      <Field label="API anahtarı" hint={saved?.hasApiKey ? `Kayıtlı anahtar: ${saved.apiKeyMasked}. Boş bırakırsan korunur.` : "Yerel modeller için gerekmez."}>
        <Input type="password" value={form.apiKey} onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))} placeholder={saved?.hasApiKey ? "Değiştirmek için yaz" : "İsteğe bağlı"} autoComplete="off" />
      </Field>
      <Field label="Model adı" hint="Aşağıdan seç ya da kendi model adını yaz.">
        <Input list="llm-model-options" value={form.modelName} onChange={(e) => setForm((f) => ({ ...f, modelName: e.target.value }))} placeholder="gemini-3.5-flash-lite" autoComplete="off" spellCheck={false} />
        <datalist id="llm-model-options">{preset.models.map((m) => <option key={m} value={m} />)}</datalist>
      </Field>
      {preset.models.length > 0 && (
        <div role="group" aria-label="Hazır model adları" className="-mt-3 flex flex-wrap gap-2">
          {preset.models.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={form.modelName === m}
              onClick={() => setForm((f) => ({ ...f, modelName: m }))}
              className={clsx("min-h-11 cursor-pointer rounded-full border px-4 text-base transition-colors", form.modelName === m ? "border-accent bg-panel2 font-semibold text-fg" : "border-edge-strong bg-panel text-muted hover:bg-panel2 hover:text-fg")}
            >
              {m}
            </button>
          ))}
        </div>
      )}
      <Field label="Yaratıcılık (0 ile 2 arası)" hint="Düşük değer daha tutarlı, yüksek değer daha çeşitli yanıt verir. Plan işi için 0,3 iyi bir başlangıç.">
        <Input type="number" min={0} max={2} step={0.1} value={form.temperature} onChange={(e) => setForm((f) => ({ ...f, temperature: Number(e.target.value) }))} className="max-w-32" />
      </Field>

      {testResult && (
        <Notice tone={testResult.ok ? "added" : "removed"} role={testResult.ok ? "status" : "alert"} icon={testResult.ok ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}>
          {testResult.ok ? <p>Bağlantı çalışıyor ({testResult.latencyMs} ms). Modelin yanıtı: “{testResult.reply}”</p> : <p className="break-words">{testResult.error}</p>}
        </Notice>
      )}
      {error && <Notice tone="removed" role="alert">{error}</Notice>}
      <p className="text-sm text-muted">API anahtarı yalnız sunucuda saklanır, tarayıcıya hiç gönderilmez. Tüm sağlayıcılar OpenAI uyumlu uç noktayla kullanılır.</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" type="submit" busy={saving} disabled={!form.baseUrl || !form.modelName}>{savedFlash ? "Kaydedildi" : "Kaydet"}</Button>
        <Button onClick={() => void test()} busy={testing} disabled={!form.baseUrl || !form.modelName}><PlugZap aria-hidden className="h-4 w-4" /> Bağlantıyı test et</Button>
      </div>
    </form>
  );
}

/* ---------------- Kod ustası ---------------- */

function AgentPart() {
  const { agents, notices, saved, form, allowedText, setAllowedText, ack, setAck, saving, flash, error, set, defAgent, permOpt, needsAck, save } = useAgentSettings();
  if (!form || !agents || !saved || !defAgent) {
    return error ? <Notice tone="removed" role="alert">{error}</Notice> : <div className="flex justify-center py-12"><Spinner className="h-6 w-6 text-accent2" /></div>;
  }
  // "Özel komut" seçilince seçeneğin hemen altında, ayrıca ustalar listesinde (seçili değilken) gösterilir.
  const customFields = (
    <div className="space-y-4 rounded-[14px] border border-edge p-4" data-testid="custom-fields">
      <Field label="Komut" hint="Tam yol ya da bilgisayarda kurulu bir komut adı. Yalnız komutun kendisi. Özel komut varsayılansa ve burası boşsa Kaydet reddeder.">
        <Input value={form.customCommand} onChange={(e) => set("customCommand", e.target.value)} placeholder="/usr/local/bin/benim-ustam" autoComplete="off" spellCheck={false} />
      </Field>
      <Field label="Argümanlar" hint="Boşlukla bölünür, tırnak kullanılabilir. Görev metni ustaya yazı akışıyla verilir; görev dosyasının yolu için {TASK_FILE} yaz.">
        <Input value={form.customArgs} onChange={(e) => set("customArgs", e.target.value)} placeholder={`--mod "ince ayar" {TASK_FILE}`} autoComplete="off" spellCheck={false} />
      </Field>
    </div>
  );
  return (
    <form
      className="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (!(needsAck && !ack)) void save();
      }}
    >
      <PartTitle title="Kod ustası" hint="Kodla, seçtiğin ustayı bilgisayarında başlatır. Her usta kendi hesabıyla çalışır. Ücret ve kota o sağlayıcıya aittir." />

      <section aria-label="Varsayılan usta" className="space-y-3">
        <h3 className="text-[17px] font-semibold leading-6">Varsayılan usta</h3>
        <p className="text-base text-muted">Projeler, Kodla bölümünde kendi ustasını seçmedikçe bunu kullanır. Kurulu olmayan seçilemez. Kendi komutunu kullanacaksan Özel komut'u seç; komut alanları seçeneğin altında açılır.</p>
        {notices.map((n) => <Notice key={n} tone="modified">{n}</Notice>)}
        <ChoiceList
          label="Varsayılan usta"
          value={form.defaultAgentId}
          onChange={(v) => set("defaultAgentId", v)}
          options={agents.map((a) => ({
            value: a.id,
            title: agentTitle(a),
            hint: a.description,
            // Özel komut her zaman seçilebilir (komutu seçtikten sonra yazarsın); kurulu olmayan öteki ustalar kilitli kalır.
            disabled: a.id !== "custom" && !a.detect.installed && a.id !== saved.defaultAgentId && !form.commandPaths[a.id],
            extra: a.id === "custom" ? customFields : undefined,
          }))}
        />
      </section>

      <section aria-label="Ustalar" className="space-y-1">
        <h3 className="text-[17px] font-semibold leading-6">Ustaların durumu ve komutları</h3>
        <div className="divide-y divide-edge border-y border-edge">
          {agents.map((a) => (
            <div key={a.id} className="py-1">
              <Fold title={a.label}>
                <div className="space-y-4 pb-2 pl-6">
                  <p className="flex flex-wrap items-center gap-2 text-base">
                    {a.detect.installed ? <Badge tone="added">Kurulu</Badge> : <Badge tone="removed">{a.id === "custom" ? "Ayarlanmadı" : "Kurulu değil"}</Badge>}
                    {a.detect.version && <span className="text-sm text-muted">{a.detect.version}</span>}
                    {a.sandbox === "yok" ? <Badge tone="removed">Klasörle sınırlı değil</Badge> : a.sandbox === "kismi" ? <Badge tone="modified">Kısmen sınırlı</Badge> : <Badge>Klasörle sınırlı</Badge>}
                    {a.supportsCustomModel && <Badge tone="accent">Kendi modelini kullanabilir</Badge>}
                    {!a.verification.realRunTested && <Badge>Gerçek işte denenmedi</Badge>}
                  </p>
                  {!a.detect.installed && a.detect.hint && <p className="text-base text-modified">{a.detect.hint}</p>}
                  {a.id !== "custom" ? (
                    <Field label="Komutun tam yolu" hint="Boşsa bilgisayarda kurulu olarak aranır.">
                      <Input
                        value={form.commandPaths[a.id] ?? ""}
                        onChange={(e) => set("commandPaths", { ...form.commandPaths, [a.id]: e.target.value })}
                        placeholder={`/home/kullanici/.local/bin/${commandName(a.id)}`}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </Field>
                  ) : form.defaultAgentId === "custom" ? (
                    <p className="text-base text-muted">Komut ve argümanlar yukarıda, Özel komut seçeneğinin altında.</p>
                  ) : (
                    customFields
                  )}
                  <p className="text-sm text-muted">{a.supportsCustomModel ? "Model bağlantısı: " : "Model bağlantısı kapalı. "}{a.customModelNote}</p>
                  <p className="text-sm text-muted">Doğrulama ({a.verification.verifiedAt}): {a.verification.sources.join(" · ")}</p>
                </div>
              </Fold>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="İzin düzeyi" className="space-y-3">
        <h3 className="text-[17px] font-semibold leading-6">İzin düzeyi ({defAgent.label})</h3>
        <ChoiceList
          label="İzin düzeyi"
          value={defAgent.permissionOptions.some((o) => o.id === form.permission) ? form.permission : null}
          onChange={(v) => {
            set("permission", v);
            setAck(false);
          }}
          options={defAgent.permissionOptions.map((o) => ({ value: o.id, title: o.label }))}
        />
        {!permOpt && form.permission !== "varsayilan" && <p className="text-base text-muted">Seçili düzey bu ustada yok. Çalıştırmada varsayılan düzey kullanılır.</p>}
        {permOpt?.warning && (
          <Notice tone="removed" role="alert">
            <p>{permOpt.warning}</p>
            {needsAck && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 pt-1 text-base">
                <Checkbox checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0" /> Riski anladım, bu düzeyi açmak istiyorum
              </label>
            )}
          </Notice>
        )}
        {permOpt?.note && <Notice tone="modified">{permOpt.note}</Notice>}
        {form.permission === "komut-izinli" && permOpt && (
          <Field label="İzinli komut önekleri (her satıra bir tane)" hint="Örnek: npm test, npm run build. Önek ve sonrasındaki argümanlar çalışır (npm test --watch dahil). Zincirlenen komutlarda (&&, |, ;) her parça izinli olmalı. ( ) * , karakterleri kullanılamaz.">
            <Textarea rows={4} value={allowedText} onChange={(e) => setAllowedText(e.target.value)} placeholder={"npm test\nnpm run build"} className="font-mono text-sm" />
          </Field>
        )}
      </section>

      <section aria-label="Sınırlar" className="space-y-6">
        <h3 className="text-[17px] font-semibold leading-6">Sınırlar</h3>
        <Field label="Süre sınırı (dakika)" hint="Usta bu süre dolunca durdurulur.">
          <Input type="number" min={1} max={1440} value={Math.round(form.timeoutSeconds / 60)} onChange={(e) => set("timeoutSeconds", Math.max(60, Math.round(Number(e.target.value) * 60)))} className="max-w-40" />
        </Field>
        <Field label="Çıktı sınırı (MB)" hint="Ustanın çıktısı bu boyutu aşarsa kesilir.">
          <Input type="number" min={1} max={1024} value={form.maxLogMb} onChange={(e) => set("maxLogMb", Math.max(1, Math.round(Number(e.target.value))))} className="max-w-40" />
        </Field>
        <Field label="Düzeltme turu" hint="Testler kalınca ustaya verilecek en çok tur. 0 yazarsan kapalı.">
          <Input type="number" min={0} max={10} value={form.fixRounds} onChange={(e) => set("fixRounds", Math.min(10, Math.max(0, Math.round(Number(e.target.value)))))} className="max-w-40" data-testid="fix-rounds" />
        </Field>
        <Field label="Düzeltmede gösterilecek çıktı satırı" hint="Düzeltme görevine eklenen test çıktısının son satır sayısı.">
          <Input type="number" min={5} max={2000} value={form.fixTailLines} onChange={(e) => set("fixTailLines", Math.min(2000, Math.max(5, Math.round(Number(e.target.value)))))} className="max-w-40" />
        </Field>
        <Field label="Test süre sınırı (dakika)">
          <Input type="number" min={1} max={1440} value={Math.round(form.testTimeoutSeconds / 60)} onChange={(e) => set("testTimeoutSeconds", Math.max(60, Math.round(Number(e.target.value) * 60)))} className="max-w-40" />
        </Field>
        <div className="space-y-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
            <Checkbox checked={form.memoryLimitEnabled} onChange={(e) => set("memoryLimitEnabled", e.target.checked)} className="mt-0" /> Ustaya bellek sınırı koy
          </label>
          {form.memoryLimitEnabled && (
            <Field label="Bellek sınırı" hint="Örnek: 8G ya da 4096M. Bellek dolunca usta durdurulur, bilgisayarın geri kalanı etkilenmez.">
              <Input value={form.memoryMax} onChange={(e) => set("memoryMax", e.target.value)} className="max-w-40" autoComplete="off" />
            </Field>
          )}
        </div>
      </section>

      {error && <Notice tone="removed" role="alert">{error}</Notice>}
      <Button variant="primary" type="submit" busy={saving} disabled={needsAck && !ack}>{flash ? "Kaydedildi" : "Kaydet"}</Button>
    </form>
  );
}

/* ---------------- Kodlama modeli bağlantıları ---------------- */

function ProfilesPart() {
  const { profiles, editing, models, test, busy, error, edit, cur, setField, runTest, fetchModels, saveProfile, fromApp, remove } = useProfiles();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  return (
    <div className="space-y-6">
      <PartTitle title="Kodlama modeli bağlantıları" hint="Ücretsiz yol: yerel ya da verdiğin adresteki OpenAI uyumlu bir modelle kodlama. Yalnız kendi modelini kullanabilen ustalarla çalışır. Anahtar yalnız sunucuda saklanır, tarayıcıya hiç dönmez." />

      {profiles === null ? (
        <Spinner className="h-5 w-5 text-accent2" />
      ) : profiles.length === 0 && !editing ? (
        <p className="text-base text-muted">Henüz bağlantı yok. Aşağıdan bir şablon seçip ekle.</p>
      ) : (
        <ul className="space-y-3">
          {profiles.map((p) => (
            <li key={p.id} className="rounded-[14px] border border-edge bg-panel p-4">
              <p className="text-[17px] font-semibold leading-6">{p.label}</p>
              <p className="break-all font-mono text-sm text-muted">{p.baseUrl} · {p.modelName}{p.hasApiKey ? ` · ${p.apiKeyMasked}` : " · anahtarsız"}</p>
              {confirmId === p.id ? (
                <div className="mt-2 space-y-2">
                  <p className="text-base">“{p.label}” silinsin mi? Bu bağlantıyı seçen projelerde seçim kalkar.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="danger" onClick={() => { setConfirmId(null); void remove(p, () => true); }}>Evet, sil</Button>
                    <Button variant="text" onClick={() => setConfirmId(null)}>Vazgeç</Button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button onClick={() => edit({ id: p.id, form: { label: p.label, baseUrl: p.baseUrl, modelName: p.modelName, apiKey: "" } })} aria-label={`Düzenle: ${p.label}`}>Düzenle</Button>
                  <Button variant="text" onClick={() => setConfirmId(p.id)} aria-label={`Sil: ${p.label}`}>Sil</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {!editing && (
        <section aria-label="Yeni bağlantı" className="space-y-3">
          <h3 className="text-[17px] font-semibold leading-6">Yeni bağlantı</h3>
          <p className="text-base text-muted">Bir şablon seç, adresi ve model adını doldur.</p>
          <div className="flex flex-wrap gap-2">
            {PROFILE_TEMPLATES.map((t) => (
              <Button key={t.id} onClick={() => edit({ form: { label: t.id === "custom" ? "" : t.label.replace("Yerel: ", ""), baseUrl: t.baseUrl, modelName: "", apiKey: "" } })}>{t.label}</Button>
            ))}
            <Button onClick={() => void fromApp()} busy={busy === "app"}>Uygulamanın model ayarını kullan</Button>
          </div>
        </section>
      )}

      {editing && (
        <section aria-label={editing.id ? "Bağlantıyı düzenle" : "Yeni bağlantı"} className="space-y-6 rounded-[14px] border border-accent bg-panel p-4 min-[900px]:p-6">
          <h3 className="text-[17px] font-semibold leading-6">{editing.id ? "Bağlantıyı düzenle" : "Yeni bağlantı"}</h3>
          <Field label="Ad">
            <Input value={editing.form.label} onChange={(e) => setField("label", e.target.value)} placeholder="Örnek: LM Studio" autoComplete="off" />
          </Field>
          <Field label="Adres (OpenAI uyumlu)" hint="Şablondan gelen adresi değiştirebilirsin.">
            <Input value={editing.form.baseUrl} onChange={(e) => setField("baseUrl", e.target.value)} placeholder="http://localhost:1234/v1" autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="API anahtarı" hint={cur?.hasApiKey ? `Kayıtlı anahtar: ${cur.apiKeyMasked}. Boş bırakırsan korunur. Adresi değiştirirsen yeniden girmen gerekir.` : "Yerel sunucular için genelde gerekmez."}>
            <Input type="password" autoComplete="off" value={editing.form.apiKey} onChange={(e) => setField("apiKey", e.target.value)} placeholder={cur?.hasApiKey ? "Değiştirmek için yaz" : "İsteğe bağlı"} />
          </Field>
          <Field label="Model adı" hint="Listeden seç ya da elle yaz.">
            <Input list="profile-model-options" value={editing.form.modelName} onChange={(e) => setField("modelName", e.target.value)} placeholder="Model adı" autoComplete="off" spellCheck={false} />
            <datalist id="profile-model-options">{models.map((m) => <option key={m} value={m} />)}</datalist>
          </Field>
          <Button onClick={() => void fetchModels()} busy={busy === "models"} disabled={!editing.form.baseUrl} className="-mt-3">Modelleri getir</Button>
          {models.length > 0 && <p className="-mt-3 text-sm text-muted">{models.length} model bulundu. Model adı alanından seçebilirsin.</p>}
          {test && (
            <Notice tone={test.ok ? "added" : "removed"} role={test.ok ? "status" : "alert"}>
              <ul className="space-y-1.5">
                {test.steps.map((s) => (
                  <li key={s.id} className="flex items-start gap-2 text-base">
                    {s.ok ? <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-added" /> : <XCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-removed" />}
                    <span>{s.ok ? "Geçti" : "Geçmedi"}: {s.label}{s.message ? `. ${s.message}` : ""}</span>
                  </li>
                ))}
              </ul>
              {test.ok && <p className="pt-1 text-sm text-muted">Bağlantı hazır ({test.latencyMs} ms).</p>}
            </Notice>
          )}
          {error && <Notice tone="removed" role="alert">{error}</Notice>}
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" onClick={() => void saveProfile()} busy={busy === "save"} disabled={!editing.form.label.trim() || !editing.form.baseUrl || !editing.form.modelName}>Kaydet</Button>
            <Button onClick={() => void runTest()} busy={busy === "test"} disabled={!editing.form.baseUrl || !editing.form.modelName}><PlugZap aria-hidden className="h-4 w-4" /> Bağlantıyı test et</Button>
            <Button variant="text" onClick={() => edit(null)}>Vazgeç</Button>
          </div>
        </section>
      )}
      {!editing && error && <Notice tone="removed" role="alert">{error}</Notice>}
    </div>
  );
}
