import { ok, handlerError } from "@/lib/api-utils";
import { cancelClarify } from "@/lib/clarify";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; sid: string }> };

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id, sid } = await ctx.params;
    const userId = await getCurrentUserId();
    cancelClarify(id, sid, userId);
    return ok({ cancelled: true });
  } catch (err) {
    return handlerError(err);
  }
}