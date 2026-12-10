import { ok, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { getRunRow, runDto } from "@/lib/runs/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id, runId } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    return ok({ run: runDto(getRunRow(id, runId)) });
  } catch (err) {
    return handlerError(err);
  }
}
