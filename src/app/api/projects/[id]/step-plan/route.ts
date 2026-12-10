import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { cancelStepPlan, createStepPlan, getActiveStepPlan } from "@/lib/runs/step-plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET: etkin adım planı ya da null. */
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return ok({ stepPlan: getActiveStepPlan(id, await getCurrentUserId()) });
  } catch (err) {
    return handlerError(err);
  }
}

/** POST: işi adımlara böler (hiçbir çalıştırma başlatmaz). 409: etkin plan ya da süren çalıştırma var. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    return ok({ stepPlan: createStepPlan(id, userId) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}

/** DELETE: adım adım kodlamayı bırakır; kodlanmış durum, düğüm durumları ve commit'ler kalır. */
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    cancelStepPlan(id, userId);
    return ok({ stepPlan: null });
  } catch (err) {
    return handlerError(err);
  }
}
