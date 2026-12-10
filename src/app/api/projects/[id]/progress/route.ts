import { ok, handlerError } from "@/lib/api-utils";
import { getProgress, getProjectRow } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Sürmekte olan üretim işinin aşaması (C-07). Arayüz iş sürerken birkaç saniyede bir sorar. */
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    getProjectRow(id, userId);
    return ok(getProgress(id));
  } catch (err) {
    return handlerError(err);
  }
}
