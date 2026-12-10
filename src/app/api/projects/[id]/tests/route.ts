import { z } from "zod";
import { ok, fail, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getLatestVersion, getProjectRow } from "@/lib/projects";
import { startTestRun } from "@/lib/runs/runner";
import { listTestRuns, testHealth } from "@/lib/runs/test-store";
import type { Structure } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET: test çalıştırmaları (yeniden eskiye) ve proje test sağlığı (son sonuç, bozulan düğümler). */
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    const latest = getLatestVersion(id);
    return ok({ tests: listTestRuns(id), health: testHealth(id, latest ? (JSON.parse(latest.structureJson) as Structure) : null) });
  } catch (err) {
    return handlerError(err);
  }
}

const bodySchema = z.object({ runId: z.string().min(1).max(100).optional() });

/** POST {runId?}: test komutunu şimdi çalıştırır. runId verilirse o (bitmiş, son) ajan çalıştırmasına bağlanır. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const raw = req.headers.get("content-length") === "0" || !req.headers.has("content-type") ? {} : await req.json().catch(() => ({}));
    const body = bodySchema.parse(raw);
    return ok({ test: await startTestRun(id, userId, body.runId) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}
