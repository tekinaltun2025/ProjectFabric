import { ok, handlerError } from "@/lib/api-utils";
import { commitClarify } from "@/lib/clarify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string; sid: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id, sid } = await ctx.params;
    const result = await commitClarify(id, sid);
    return ok(result, 201);
  } catch (err) {
    return handlerError(err);
  }
}