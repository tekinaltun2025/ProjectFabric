import { z } from "zod";
import { ok, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { applySuggestions } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const batchSchema = z.object({ suggestionIds: z.array(z.string()).min(1) });

type Ctx = { params: Promise<{ id: string }> };

/** POST = "Toplu Önerileri Uygula": seçilen önerileri TEK iterasyonda tek yeni versiyona işler. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = batchSchema.parse(await readJson(req));
    const version = await applySuggestions(id, body.suggestionIds, userId);
    return ok({ version }, 201);
  } catch (err) {
    return handlerError(err);
  }
}