import { z } from "zod";
import { ok, fail, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { getActiveRun, startRun } from "@/lib/runs/runner";
import { listRuns } from "@/lib/runs/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET: çalıştırma geçmişi (yeniden eskiye) ve bu projede sürmekte olan çalıştırma kimliği (panel yeniden bağlanır). */
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    const active = getActiveRun();
    const mine = active && active.projectId === id ? active : null;
    return ok({
      runs: listRuns(id),
      activeRunId: mine?.runId ?? null,
      /** Bağımsız (ajansız) test çalışıyorsa kimliği; panel çıktısını buradan izler. */
      activeTestRunId: mine?.testRunId ?? null,
      busyElsewhere: Boolean(active && active.projectId !== id),
    });
  } catch (err) {
    return handlerError(err);
  }
}

const bodySchema = z.object({ planId: z.string().min(1).max(64).optional() });

/** POST: "Kodla". Gövde gerekmez; adım adım kodlamada {planId}. 409: başka çalıştırma sürüyor, çalışma ağacı kirli ya da adım planı var. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const raw = req.headers.get("content-length") === "0" || !req.headers.has("content-type") ? {} : await req.json().catch(() => ({}));
    const body = bodySchema.parse(raw);
    return ok({ run: await startRun(id, userId, { planId: body.planId }) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}
