/**
 * K-02b ön denetim: "Kodla"dan önce (ve "Bağlantıyı test et" ile) model bağlantısı üç adımda sınanır:
 *   1. adres yanıt veriyor mu (GET <adres>/models),
 *   2. model listede mi,
 *   3. model araç çağrısı (tool calling) destekliyor mu (küçük POST <adres>/chat/completions, tool_choice zorunlu).
 * İletiler anahtarı içermez.
 */

export interface PreflightStep {
  id: "reach" | "model" | "tools";
  label: string;
  ok: boolean;
  /** Başarısızsa nedeni. */
  message?: string;
}
export interface PreflightResult {
  ok: boolean;
  steps: PreflightStep[];
  /** Adresin /models ucundan gelen model kimlikleri (alınabildiyse). */
  models: string[];
  latencyMs: number;
}

export interface PreflightTarget {
  baseUrl: string;
  modelName: string;
  apiKey: string;
}

const LABELS = { reach: "Adres yanıt veriyor", model: "Model listede", tools: "Araç çağrısı destekleniyor" } as const;

const headers = (key: string): Record<string, string> => ({ "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) });

function netMessage(e: unknown, timeoutMs: number): string {
  const err = e as { name?: string; cause?: { code?: string } };
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return `Adres ${Math.round(timeoutMs / 1000)} sn içinde yanıt vermedi.`;
  const code = err?.cause?.code;
  if (code === "ECONNREFUSED") return "Bağlantı reddedildi: adreste çalışan bir sunucu yok.";
  if (code === "ENOTFOUND") return "Adres çözümlenemedi (alan adı bulunamadı).";
  return "Adrese bağlanılamadı.";
}

export async function preflightProfile(t: PreflightTarget, opts: { listTimeoutMs?: number; toolTimeoutMs?: number } = {}): Promise<PreflightResult> {
  const t0 = Date.now();
  const listMs = opts.listTimeoutMs ?? 8_000;
  const toolMs = opts.toolTimeoutMs ?? 90_000;
  const steps: PreflightStep[] = [];
  const done = (models: string[]): PreflightResult => ({ ok: steps.length === 3 && steps.every((s) => s.ok), steps, models, latencyMs: Date.now() - t0 });
  const base = t.baseUrl.replace(/\/+$/, "");
  const fail = (id: PreflightStep["id"], message: string) => steps.push({ id, label: LABELS[id], ok: false, message });
  const pass = (id: PreflightStep["id"]) => steps.push({ id, label: LABELS[id], ok: true });

  // 1) adres
  let models: string[] = [];
  try {
    const res = await fetch(`${base}/models`, { headers: headers(t.apiKey), signal: AbortSignal.timeout(listMs) });
    if (res.status === 401 || res.status === 403) {
      fail("reach", `Adres yanıt verdi ama anahtarı reddetti (HTTP ${res.status}). API anahtarını kontrol edin.`);
      return done(models);
    }
    if (!res.ok) {
      fail("reach", `Adres HTTP ${res.status} döndü (${base}/models). OpenAI uyumlu bir adres mi?`);
      return done(models);
    }
    const j = (await res.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
    models = Array.isArray(j?.data) ? j!.data!.map((m) => m?.id).filter((x): x is string => typeof x === "string") : [];
    pass("reach");
  } catch (e) {
    fail("reach", netMessage(e, listMs));
    return done(models);
  }

  // 2) model
  if (models.includes(t.modelName)) pass("model");
  else {
    const shown = models.slice(0, 8).join(", ");
    fail("model", `"${t.modelName}" adresin model listesinde yok.${models.length ? ` Listedekiler: ${shown}${models.length > 8 ? ", …" : ""}` : " Adres model listesi döndürmedi."}`);
    return done(models);
  }

  // 3) araç çağrısı
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: headers(t.apiKey),
      signal: AbortSignal.timeout(toolMs),
      body: JSON.stringify({
        model: t.modelName,
        max_tokens: 128,
        temperature: 0,
        messages: [{ role: "user", content: "Bağlantı denemesi: dosya_yaz aracını 'a.txt' dosya adıyla çağır." }],
        tools: [
          {
            type: "function",
            function: {
              name: "dosya_yaz",
              description: "Bir dosya yazar.",
              parameters: { type: "object", properties: { yol: { type: "string" } }, required: ["yol"] },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "dosya_yaz" } },
      }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 300);
      fail("tools", /tool/i.test(body) ? `Model araç çağrısını desteklemiyor (HTTP ${res.status}): ${body.replace(/\s+/g, " ")}` : `Deneme isteği HTTP ${res.status} döndü: ${body.replace(/\s+/g, " ")}`);
      return done(models);
    }
    const j = (await res.json().catch(() => null)) as { choices?: { message?: { tool_calls?: unknown[] } }[] } | null;
    const calls = j?.choices?.[0]?.message?.tool_calls;
    if (Array.isArray(calls) && calls.length > 0) pass("tools");
    else fail("tools", "Model araç çağırmak yerine düz metin yanıtladı; araç çağrısı desteklemiyor. Kod ajanları araç çağrısı olmadan çalışmaz.");
  } catch (e) {
    fail("tools", netMessage(e, toolMs));
  }
  return done(models);
}

/** Başarısız adımların tek satırlık özeti ("Kodla" hata iletisi için). */
export function preflightSummary(r: PreflightResult): string {
  return r.steps.filter((s) => !s.ok).map((s) => s.message ?? `${s.label}: başarısız`).join(" ");
}
