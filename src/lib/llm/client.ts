import type { Settings } from "../types";
import { Agent, fetch as undiciFetch } from "undici";
import { reportStage } from "./stage";

/**
 * Node undici fetch'in varsayılan bodyTimeout/headersTimeout'u 300s'dir.
 * Reasoning modelleri büyük yapı üretiminde JSON'dan önce binlerce token
 * düşündüğü için yanıt 300s'yi aşabilir ve undici bağlantıyı keser ("fetch failed").
 * Zaman aşımını tamamen AbortController'a (opts.timeoutMs) bırakıyoruz.
 */
const llmDispatcher = new Agent({
  headersTimeout: 0, // 0 = devre dışı
  bodyTimeout: 0, // 0 = devre dışı
  connectTimeout: 30_000,
});

/**
 * Sağlayıcıdan bağımsız LLM istemcisi.
 * Tüm sağlayıcılar OpenAI-uyumlu /chat/completions uç noktası üzerinden konuşur:
 * - OpenAI: https://api.openai.com/v1
 * - Gemini: https://generativelanguage.googleapis.com/v1beta/openai (OpenAI uyumluluk katmanı)
 * - Anthropic: https://api.anthropic.com/v1 (OpenAI uyumluluk katmanı)
 * - Özel / Yerel: Ollama, llama.cpp, LM Studio vb. (Base URL serbest)
 */

export { PROVIDER_PRESETS } from "./providers";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class LlmError extends Error {
  constructor(message: string, public status?: number, public timeout = false) {
    super(message);
    this.name = "LlmError";
  }
}

export interface ChatOptions {
  maxTokens?: number;
  timeoutMs?: number;
  temperature?: number;
}

/** Geçici sayılan HTTP durumları: bunlarda ve bağlantı hatasında yeniden denenir. */
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const MAX_WAIT_MS = 60_000;

/** İlk bekleme süresi (ms); her denemede iki katına çıkar. Testlerde LLM_RETRY_BASE_MS ile kısaltılır. */
const retryBaseMs = () => {
  const raw = process.env.LLM_RETRY_BASE_MS;
  const v = raw ? Number(raw) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : 1000;
};

/** Retry-After: saniye sayısı ya da HTTP tarihi. Geçersizse null. */
function retryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

class RetryableError extends LlmError {
  constructor(message: string, status: number | undefined, public waitHintMs: number | null) {
    super(message, status);
  }
}

export async function chatCompletion(
  cfg: Settings,
  messages: ChatMessage[],
  opts: ChatOptions = {}
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await chatOnce(cfg, messages, opts);
    } catch (err) {
      if (!(err instanceof RetryableError) || attempt >= MAX_ATTEMPTS) throw toPlainError(err);
      const wait = Math.min(err.waitHintMs ?? retryBaseMs() * 2 ** (attempt - 1), MAX_WAIT_MS);
      reportStage(`Geçici sağlayıcı hatası (${err.status ?? "bağlantı"}); ${Math.ceil(wait / 1000)} sn sonra yeniden denenecek (${attempt + 1}/${MAX_ATTEMPTS})`);
      await new Promise((r) => setTimeout(r, wait));
      reportStage(`Yeniden deneme ${attempt + 1}/${MAX_ATTEMPTS}: model yanıtı bekleniyor`);
    }
  }
}

/** Yeniden deneme sarmalını dışarıya sızdırma: çağıranlar düz LlmError görür. */
const toPlainError = (err: unknown) => (err instanceof RetryableError ? new LlmError(err.message, err.status) : err);

async function chatOnce(cfg: Settings, messages: ChatMessage[], opts: ChatOptions): Promise<string> {
  const baseUrl = cfg.baseUrl.replace(/\/+$/, "");
  const url = `${baseUrl}/chat/completions`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 300_000);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cfg.apiKey) headers["Authorization"] = `Bearer ${cfg.apiKey}`;
    const res = await undiciFetch(url, {
      method: "POST",
      headers,
      signal: controller.signal,
      dispatcher: llmDispatcher,
      body: JSON.stringify({
        model: cfg.modelName,
        messages,
        temperature: opts.temperature ?? cfg.temperature,
        max_tokens: opts.maxTokens ?? 8000,
        stream: false,
      }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 600);
      const message = `LLM sağlayıcısı ${res.status} döndürdü: ${body}`;
      if (RETRY_STATUSES.has(res.status)) throw new RetryableError(message, res.status, retryAfterMs(res.headers.get("retry-after")));
      throw new LlmError(message, res.status);
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      error?: { message?: string };
    };
    if (data.error) throw new LlmError(`LLM hatası: ${data.error.message ?? "bilinmiyor"}`);
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim() === "") {
      if (data.choices?.[0]?.finish_reason === "length") {
        throw new LlmError("Model, yanıtı tamamlayamadan token sınırına ulaştı (max_tokens artırılmalı; reasoning modelleri daha yüksek sınır ister).");
      }
      throw new LlmError("LLM boş yanıt döndürdü.");
    }
    return content;
  } catch (err) {
    if (err instanceof LlmError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new LlmError("LLM isteği zaman aşımına uğradı (model yavaş veya sunucu yanıt vermiyor).", undefined, true);
    }
    // Bağlantı hatası (DNS, reddedilen bağlantı, kopma): geçici sayılır.
    throw new RetryableError(
      `LLM sunucusuna bağlanılamadı (${url}): ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      null
    );
  } finally {
    clearTimeout(timeout);
  }
}

/** Ayarlar ekranındaki "Bağlantıyı Test Et". */
export async function testConnection(cfg: Settings): Promise<{ ok: boolean; latencyMs: number; reply?: string; error?: string }> {
  const start = Date.now();
  try {
    const reply = await chatCompletion(
      cfg,
      [{ role: "user", content: "Bağlantı testi. Yalnızca 'OK' yaz." }],
      { maxTokens: 2000, timeoutMs: 60_000, temperature: 0 }
    );
    return { ok: true, latencyMs: Date.now() - start, reply: reply.trim().slice(0, 100) };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
