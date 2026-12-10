import { fail, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { testStream } from "@/lib/runs/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; testRunId: string }> };

/** GET: test çıktısı (SSE; ajan akışıyla aynı düzen). `?offset=N` ya da Last-Event-ID ile kaldığı bayttan devam eder. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id, testRunId } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    const url = new URL(req.url);
    const offset = Number(url.searchParams.get("offset") ?? req.headers.get("last-event-id") ?? "0");
    if (!Number.isFinite(offset) || offset < 0) return fail("Geçersiz offset.");
    return testStream(id, testRunId, offset, req.signal);
  } catch (err) {
    return handlerError(err);
  }
}
