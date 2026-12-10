import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { generatePrompt } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";
import { PROMPT_FORMATS } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  format: z.enum(PROMPT_FORMATS),
  fromVersion: z.number().int().min(0).optional(),
  toVersion: z.number().int().min(1).optional(),
});

export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    return ok({ prompt: await generatePrompt(id, body.format, userId, { fromVersion: body.fromVersion, toVersion: body.toVersion }) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz format. master | phased | steps | docs | all | delta olmalı (fromVersion, toVersion tam sayı).");
    return handlerError(err);
  }
}
