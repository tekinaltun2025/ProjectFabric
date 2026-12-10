import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { stopActiveRun } from "@/lib/runs/runner";
import { getRunRow, runDto } from "@/lib/runs/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** POST: süreç grubunu durdurur (önce SIGTERM, kısa süre sonra SIGKILL). Durum bir an sonra "durduruldu" olur. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, runId } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    getRunRow(id, runId);
    stopActiveRun(id, runId);
    return ok({ run: runDto(getRunRow(id, runId)), stopping: true }, 202);
  } catch (err) {
    return handlerError(err);
  }
}
