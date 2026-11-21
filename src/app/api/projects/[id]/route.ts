import { z } from "zod";
import { ok, fail, handlerError, readJson } from "@/lib/api-utils";
import { getProjectDetail, renameProject, deleteProject } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return ok(getProjectDetail(id));
  } catch (err) {
    return handlerError(err);
  }
}

const patchSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
});

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = patchSchema.parse(await readJson(req));
    if (!body.title && body.description === undefined) return fail("Güncellenecek alan yok.");
    return ok({ project: renameProject(id, body.title ?? "", body.description) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz istek.");
    return handlerError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    deleteProject(id);
    return ok({ deleted: true });
  } catch (err) {
    return handlerError(err);
  }
}
