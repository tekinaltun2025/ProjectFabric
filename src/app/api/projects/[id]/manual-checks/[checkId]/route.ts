import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { setManualChecked } from "@/lib/runs/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; checkId: string }> };

const bodySchema = z.object({ checked: z.boolean() });

/** PATCH {checked}: elle kontrol maddesini işaretler / işareti kaldırır. */
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, checkId } = await ctx.params;
    getProjectRow(id, await getCurrentUserId());
    const body = bodySchema.parse(await readJson(req));
    return ok({ check: setManualChecked(id, checkId, body.checked) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}
