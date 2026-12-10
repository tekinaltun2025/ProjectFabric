import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { startClarify } from "@/lib/clarify";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { getActiveClarify } from "@/lib/clarify-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    getProjectRow(id, userId);
    return ok({ session: getActiveClarify(id) });
  } catch (err) {
    return handlerError(err);
  }
}

const bodySchema = z.object({ userInput: z.string().min(1, "Ekleme metni boş olamaz.") });

export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    const session = await startClarify(id, body.userInput, userId);
    return ok({ session }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz istek.");
    return handlerError(err);
  }
}