import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { suggestProject } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    return ok({ suggestions: await suggestProject(id, userId) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}
