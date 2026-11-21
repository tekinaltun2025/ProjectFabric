import { z } from "zod";
import { ok, fail, handlerError, readJson } from "@/lib/api-utils";
import { startClarify } from "@/lib/clarify";
import { getActiveClarify } from "@/lib/clarify-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return ok({ session: getActiveClarify(id) });
  } catch (err) {
    return handlerError(err);
  }
}

const bodySchema = z.object({ userInput: z.string().min(1, "Ekleme metni boş olamaz.") });

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = bodySchema.parse(await readJson(req));
    const session = await startClarify(id, body.userInput);
    return ok({ session }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz istek.");
    return handlerError(err);
  }
}