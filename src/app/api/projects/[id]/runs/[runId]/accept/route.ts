import { z } from "zod";
import { ok, fail, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { acceptRun } from "@/lib/runs/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

const bodySchema = z.object({ nodeIds: z.array(z.string().min(1).max(200)).max(1000).optional(), force: z.boolean().optional() });

/** POST {nodeIds?, force?}: kabul. nodeIds yoksa zincirin bildirdikleri; [] verilirse sürüm yazılmaz. force: testler geçmese de kabul (düğümler "yapıldı"). */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, runId } = await ctx.params;
    const userId = await getCurrentUserId();
    const raw = req.headers.get("content-length") === "0" || !req.headers.has("content-type") ? {} : await req.json().catch(() => ({}));
    const body = bodySchema.parse(raw);
    return ok(await acceptRun(id, runId, userId, body.nodeIds, { force: body.force }));
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}
