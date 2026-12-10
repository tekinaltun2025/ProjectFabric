import { ok, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getSettings, mergeStoredKey } from "@/lib/settings";
import { getCurrentUserId } from "@/lib/auth-user";
import { testConnection } from "@/lib/llm/client";
import { settingsSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Bağlantıyı Test Et": kaydedilmemiş form değerleriyle de test edilebilir.
 * apiKey boş gelirse sunucudaki kayıtlı anahtar kullanılır.
 */
export async function POST(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    const current = getSettings(userId);
    let cfg = current;
    let body: unknown = null;
    try {
      body = await readJson<unknown>(req);
    } catch {
      // gövde yoksa kayıtlı ayarlarla test et
    }
    const parsed = settingsSchema.safeParse(body);
    if (parsed.success) cfg = { ...parsed.data, apiKey: mergeStoredKey(current, parsed.data) };
    const result = await testConnection(cfg);
    return ok(result, result.ok ? 200 : 502);
  } catch (err) {
    return handlerError(err);
  }
}
