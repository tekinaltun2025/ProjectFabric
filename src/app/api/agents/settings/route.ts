import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getAgentConfig, saveAgentConfig } from "@/lib/agents/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok({ config: getAgentConfig(await getCurrentUserId()) });
  } catch (err) {
    return handlerError(err);
  }
}

/** PUT: kod ajanı ayarlarının tamamı (eksik alanlar varsayılan olur). */
export async function PUT(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    return ok({ config: saveAgentConfig(userId, await readJson(req)) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") || "Geçersiz ayarlar.");
    return handlerError(err);
  }
}
