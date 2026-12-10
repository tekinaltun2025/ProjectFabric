import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { clearWorkspace, getWorkspace, setWorkspace } from "@/lib/runs/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({ path: z.string().max(4096).optional(), agentId: z.string().max(64).nullable().optional(), modelProfileId: z.string().max(64).nullable().optional(), testCommand: z.string().max(1000).nullable().optional(), testResultFile: z.string().max(300).nullable().optional() });

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return ok({ workspace: getWorkspace(id, await getCurrentUserId()) });
  } catch (err) {
    return handlerError(err);
  }
}

/** PUT {path?, agentId?, modelProfileId?, testCommand?, testResultFile?}: çalışma klasörünü (doğrulanarak), proje ajanını (null = genel ayar) ve model bağlantısını (null = yok) kaydeder. */
export async function PUT(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    return ok({ workspace: await setWorkspace(id, userId, body) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    clearWorkspace(id, await getCurrentUserId());
    return ok({ ok: true });
  } catch (err) {
    return handlerError(err);
  }
}
