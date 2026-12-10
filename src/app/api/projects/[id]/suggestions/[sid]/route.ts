import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { applySuggestion, setSuggestionStatus } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string; sid: string }> };

/** POST = "Projeye Ekle": öneriyi yeni ekleme olarak işleyip TASLAK üretir (kabulde versiyon). */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, sid } = await ctx.params;
    const userId = await getCurrentUserId();
    const draft = await applySuggestion(id, sid, userId);
    return ok({ draft }, 201);
  } catch (err) {
    return handlerError(err);
  }
}

const patchSchema = z.object({ status: z.enum(["dismissed", "pending"]) });

/** PATCH = öneriyi reddet / geri al. */
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, sid } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = patchSchema.parse(await readJson(req));
    setSuggestionStatus(id, sid, body.status, userId);
    return ok({ updated: true });
  } catch (err) {
    if (err instanceof z.ZodError) return fail("status: dismissed | pending olmalı.");
    return handlerError(err);
  }
}
