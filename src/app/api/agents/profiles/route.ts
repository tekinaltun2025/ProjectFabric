import { ok, handlerError, guardWrite, readJson } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { createProfile, listProfiles } from "@/lib/agents/profiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: model bağlantıları (anahtar maskeli). */
export async function GET() {
  try {
    return ok({ profiles: listProfiles(await getCurrentUserId()) });
  } catch (err) {
    return handlerError(err);
  }
}

/** POST {label, baseUrl, modelName, apiKey?} ya da {fromApp: true, label?}: uygulamanın kendi LLM ayarını sunucuda kopyalar. */
export async function POST(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    const body = await readJson<Record<string, unknown>>(req);
    return ok({ profile: createProfile(userId, body, body?.fromApp === true) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}
