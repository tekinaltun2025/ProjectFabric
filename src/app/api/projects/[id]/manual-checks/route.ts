import { ok, fail, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getLatestVersion, getProjectRow } from "@/lib/projects";
import { listManualChecks } from "@/lib/runs/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET ?versionId=: bir sürümün elle test listesi. versionId verilmezse en son sürüm. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    const versionId = new URL(req.url).searchParams.get("versionId") ?? getLatestVersion(id)?.id;
    if (!versionId) return fail("Projede sürüm yok.");
    return ok({ versionId, checks: listManualChecks(id, versionId) });
  } catch (err) {
    return handlerError(err);
  }
}
