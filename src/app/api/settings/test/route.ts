import { ok, handlerError, readJson } from "@/lib/api-utils";
import { getSettings } from "@/lib/settings";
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
    const userId = await getCurrentUserId();
    const current = getSettings(userId);
    let cfg = current;
    try {
      const body = await readJson<unknown>(req);
      const parsed = settingsSchema.safeParse(body);
      if (parsed.success) {
        cfg = { ...parsed.data, apiKey: parsed.data.apiKey || current.apiKey };
      }
    } catch {
      // gövde yoksa kayıtlı ayarlarla test et
    }
    const result = await testConnection(cfg);
    return ok(result, result.ok ? 200 : 502);
  } catch (err) {
    return handlerError(err);
  }
}
