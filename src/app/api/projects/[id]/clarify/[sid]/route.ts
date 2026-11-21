import { ok, handlerError } from "@/lib/api-utils";
import { cancelClarify } from "@/lib/clarify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; sid: string }> };

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id, sid } = await ctx.params;
    cancelClarify(id, sid);
    return ok({ cancelled: true });
  } catch (err) {
    return handlerError(err);
  }
}