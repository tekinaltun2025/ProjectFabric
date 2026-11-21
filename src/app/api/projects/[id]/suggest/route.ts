import { ok, handlerError } from "@/lib/api-utils";
import { suggestProject } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    return ok({ suggestions: await suggestProject(id, userId) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}
