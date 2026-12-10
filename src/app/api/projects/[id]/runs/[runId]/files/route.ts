import { ok, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { runFiles } from "@/lib/runs/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** GET: başlangıç commit'inden bu yana değişen dosyalar (git diff + izlenmeyenler). */
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id, runId } = await ctx.params;
    return ok({ files: await runFiles(id, runId, await getCurrentUserId()) });
  } catch (err) {
    return handlerError(err);
  }
}
