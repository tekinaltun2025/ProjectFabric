import { ok, fail, handlerError, readJson } from "@/lib/api-utils";
import { getSettings, saveSettings, publicSettings } from "@/lib/settings";
import { settingsSchema } from "@/lib/types";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: gerçek API anahtarı ASLA dönmez; yalnızca maskeli gösterim. */
export async function GET() {
  try {
    return ok({ settings: publicSettings(getSettings()) });
  } catch (err) {
    return handlerError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const body = settingsSchema.parse(await readJson(req));
    const saved = saveSettings(body);
    return ok({ settings: publicSettings(saved) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz ayarlar.");
    return handlerError(err);
  }
}
