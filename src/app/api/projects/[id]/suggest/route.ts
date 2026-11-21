import { ok, handlerError } from "@/lib/api-utils";
import { suggestProject } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return ok({ suggestions: await suggestProject(id) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}
