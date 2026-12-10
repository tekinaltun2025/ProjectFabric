import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { stopActive } from "@/lib/runs/runner";
import { getTestRunRow, testRunDto } from "@/lib/runs/test-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; testRunId: string }> };

/** POST: çalışan testi durdurur; bağlı olduğu otomatik zincir de biter (yeni düzeltme turu başlamaz). */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, testRunId } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    getTestRunRow(id, testRunId);
    stopActive(id, { testRunId });
    return ok({ test: testRunDto(getTestRunRow(id, testRunId)), stopping: true }, 202);
  } catch (err) {
    return handlerError(err);
  }
}
