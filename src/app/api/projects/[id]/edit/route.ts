import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { editProject } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";
import { opsSchema } from "@/lib/ops";
import { overviewPatchSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  ops: opsSchema.refine((o) => o.length <= 500, "En fazla 500 işlem gönderilebilir."),
  overview: overviewPatchSchema.optional(),
});

/** POST = elle düzenleme (U-01): yama LLM'siz tek yeni sürüm olur. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    return ok({ version: await editProject(id, body.ops, body.overview, userId) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") || "Geçersiz istek.");
    return handlerError(err);
  }
}
