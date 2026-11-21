import { z } from "zod";
import { ok, fail, handlerError, readJson } from "@/lib/api-utils";
import { applySuggestion, setSuggestionStatus } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string; sid: string }> };

/** POST = "Projeye Ekle": öneriyi yeni ekleme olarak işleyip versiyonu ilerletir. */
export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id, sid } = await ctx.params;
    const version = await applySuggestion(id, sid);
    return ok({ version }, 201);
  } catch (err) {
    return handlerError(err);
  }
}

const patchSchema = z.object({ status: z.enum(["dismissed", "pending"]) });

/** PATCH = öneriyi reddet / geri al. */
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id, sid } = await ctx.params;
    const body = patchSchema.parse(await readJson(req));
    setSuggestionStatus(id, sid, body.status);
    return ok({ updated: true });
  } catch (err) {
    if (err instanceof z.ZodError) return fail("status: dismissed | pending olmalı.");
    return handlerError(err);
  }
}
