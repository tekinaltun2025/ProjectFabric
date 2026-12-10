import { ok, fail, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { runFileDiff } from "@/lib/runs/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** GET ?path=<depo içi göreli yol>: tek dosyanın farkı (salt-okunur). Depo dışına çıkan yol 400. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id, runId } = await ctx.params;
    const p = new URL(req.url).searchParams.get("path");
    if (!p) return fail("path gerekli.");
    return ok(await runFileDiff(id, runId, await getCurrentUserId(), p));
  } catch (err) {
    return handlerError(err);
  }
}
