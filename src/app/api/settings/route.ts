import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getSettings, saveSettings, publicSettings } from "@/lib/settings";
import { getCurrentUserId } from "@/lib/auth-user";
import { settingsSchema } from "@/lib/types";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: gerçek API anahtarı ASLA dönmez; yalnızca maskeli gösterim. */
export async function GET() {
  try {
    const userId = await getCurrentUserId();
    return ok({ settings: publicSettings(getSettings(userId)) });
  } catch (err) {
    return handlerError(err);
  }
}

export async function PUT(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    const body = settingsSchema.parse(await readJson(req));
    const saved = saveSettings(userId, body);
    return ok({ settings: publicSettings(saved) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz ayarlar.");
    return handlerError(err);
  }
}
