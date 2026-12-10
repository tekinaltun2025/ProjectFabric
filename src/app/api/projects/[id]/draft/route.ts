import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { rejectDraft } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** DELETE = "Reddet": bekleyen taslak silinir, hiçbir sürüm yazılmaz. */
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    rejectDraft(id, userId);
    return ok({ rejected: true });
  } catch (err) {
    return handlerError(err);
  }
}
