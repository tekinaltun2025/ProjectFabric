import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { answerClarify } from "@/lib/clarify";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string; sid: string }> };

const bodySchema = z.object({
  answers: z.array(z.object({ questionId: z.string().min(1), answer: z.string() })),
});

export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, sid } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    const session = await answerClarify(id, sid, body.answers, userId);
    return ok({ session });
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz istek.");
    return handlerError(err);
  }
}