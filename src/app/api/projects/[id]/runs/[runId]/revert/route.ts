import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { revertRun } from "@/lib/runs/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** POST: çalışma klasörünü başlangıç commit'ine döndürür (git reset --hard + clean -fd). Sürüm yazılmaz. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, runId } = await ctx.params;
    return ok({ run: await revertRun(id, runId, await getCurrentUserId()) });
  } catch (err) {
    return handlerError(err);
  }
}
