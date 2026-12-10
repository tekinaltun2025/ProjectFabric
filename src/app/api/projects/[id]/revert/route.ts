import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { revertToVersion } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({ versionNumber: z.number().int().min(1) });

/** POST = "Bu sürüme dön": seçilen sürümün yapısı yeni sürüm olarak kopyalanır (LLM yok). */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    return ok({ version: await revertToVersion(id, body.versionNumber, userId) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail("versionNumber: pozitif tam sayı olmalı.");
    return handlerError(err);
  }
}
