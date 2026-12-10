import type { ZodType, ZodTypeDef } from "zod";
import { chatCompletion, LlmError, type ChatMessage, type ChatOptions } from "./client";
import type { Settings } from "../types";
import { reportStage } from "./stage";

/** Markdown kod çitlerini ve çevresindeki gevezeliği temizleyip JSON gövdesini çıkarır. */
export function extractJson(text: string): string {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  if (first !== -1 && last > first) t = t.slice(first, last + 1);
  return t;
}

/**
 * JSON doğrulama + otomatik onarım döngüsü.
 * Bozuk JSON veya şema hatası gelirse modele hata açıklamasıyla birlikte
 * en fazla 2 onarım turu daha yaptırılır.
 * `validate`: Zod'dan geçen çıktının anlamsal denetimi; hata fırlatırsa iletisi de onarım turuna gider.
 */
export async function chatJson<T>(
  cfg: Settings,
  messages: ChatMessage[],
  schema: ZodType<T, ZodTypeDef, any>,
  opts: ChatOptions = {},
  validate?: (data: T) => void
): Promise<T> {
  const history: ChatMessage[] = [...messages];
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    reportStage(attempt === 0 ? "Model yanıtı bekleniyor" : `Onarım turu ${attempt}/2: model yanıtı bekleniyor`);
    const raw = await chatCompletion(cfg, history, opts);
    reportStage(attempt === 0 ? "Yanıt doğrulanıyor" : `Onarım turu ${attempt}/2: yanıt doğrulanıyor`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(extractJson(raw));
    } catch (err) {
      parsed = undefined;
      lastError = `JSON ayrıştırılamadı: ${err instanceof Error ? err.message : String(err)}`;
    }
    if (parsed !== undefined) {
      const result = schema.safeParse(parsed);
      if (result.success) {
        try {
          validate?.(result.data);
          return result.data;
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
        }
      } else {
        lastError = result.error.issues
          .slice(0, 8)
          .map((i) => `${i.path.join(".") || "(kök)"}: ${i.message}`)
          .join("; ");
      }
    }
    history.push(
      { role: "assistant", content: raw.slice(0, 12000) },
      {
        role: "user",
        content:
          `Önceki çıktın geçersiz. Hata: ${lastError}\n` +
          "Aynı içeriği, istenen şemaya TAM uyan geçerli bir JSON olarak yeniden üret. " +
          "Yalnızca JSON yaz; açıklama, markdown veya kod çiti ekleme. " +
          "Mevcut düğüm ID'lerini aynen koru.",
      }
    );
  }
  throw new LlmError(`LLM çıktısı 3 denemede de doğrulanamadı. Son hata: ${lastError}`);
}
