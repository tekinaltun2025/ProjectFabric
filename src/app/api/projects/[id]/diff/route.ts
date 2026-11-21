import { ok, fail, handlerError } from "@/lib/api-utils";
import { getProjectRow, getVersions } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";
import { computeProjectDiff } from "@/lib/diff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** İki versiyon arası deterministik fark: /api/projects/:id/diff?from=2&to=4 */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    getProjectRow(id, userId);
    const url = new URL(req.url);
    const from = Number(url.searchParams.get("from"));
    const to = Number(url.searchParams.get("to"));
    const versions = getVersions(id);
    const fromV = versions.find((v) => v.versionNumber === from);
    const toV = versions.find((v) => v.versionNumber === to);
    if (!toV) return fail(`Hedef versiyon bulunamadı: v${to}`, 404);
    if (from !== 0 && !fromV) return fail(`Kaynak versiyon bulunamadı: v${from}`, 404);
    const diff = computeProjectDiff(fromV?.structure ?? null, toV.structure);
    return ok({ from, to, diff });
  } catch (err) {
    return handlerError(err);
  }
}
