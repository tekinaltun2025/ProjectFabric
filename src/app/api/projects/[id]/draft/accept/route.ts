import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { acceptDraft } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Onaylanan silmeler ("node:<id>" anahtarları). Boş liste = hiçbir silme uygulanmaz.
const bodySchema = z.object({ approvedRemovals: z.array(z.string()).default([]) });

/** POST = "Kabul et": taslak yeni sürüme dönüşür (yalnız onaylanan silmelerle). */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    return ok({ version: acceptDraft(id, body.approvedRemovals, userId) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail("approvedRemovals: string dizisi olmalı.");
    return handlerError(err);
  }
}
