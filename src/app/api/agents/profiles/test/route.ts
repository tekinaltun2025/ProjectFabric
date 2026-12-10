import { ok, handlerError, guardWrite, readJson } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { resolveForTest } from "@/lib/agents/profiles";
import { preflightProfile } from "@/lib/agents/preflight";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST {id?, baseUrl, modelName, apiKey?}: "Bağlantıyı test et" (kaydetmeden). Üç adımlı ön denetim (K-02b) + model listesi.
 * `id` verilir ve anahtar boşsa kayıtlı anahtar kullanılır; adres değiştiyse anahtar yeni adrese gitmez (400).
 */
export async function POST(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    const body = await readJson<Record<string, unknown>>(req);
    const id = typeof body.id === "string" ? body.id : undefined;
    // Test için etiket zorunlu değil.
    const target = resolveForTest(userId, { ...body, label: "test" }, id);
    return ok(await preflightProfile(target));
  } catch (err) {
    return handlerError(err);
  }
}
