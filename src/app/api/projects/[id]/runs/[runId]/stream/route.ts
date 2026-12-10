import { fail, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { runStream } from "@/lib/runs/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** GET: canlı çıktı (SSE). `?offset=N` ya da Last-Event-ID ile kaldığı bayttan devam eder. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id, runId } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    const url = new URL(req.url);
    const raw = url.searchParams.get("offset") ?? req.headers.get("last-event-id") ?? "0";
    const offset = Number(raw);
    if (!Number.isFinite(offset) || offset < 0) return fail("Geçersiz offset.");
    return runStream(id, runId, offset, req.signal);
  } catch (err) {
    return handlerError(err);
  }
}
