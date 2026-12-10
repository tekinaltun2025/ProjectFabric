import { ok, handlerError, guardWrite } from "@/lib/api-utils";
import { commitClarify } from "@/lib/clarify";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string; sid: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id, sid } = await ctx.params;
    const userId = await getCurrentUserId();
    const result = await commitClarify(id, sid, userId);
    return ok(result, 201); // { draft, session }: sürüm kabulde yazılır
  } catch (err) {
    return handlerError(err);
  }
}