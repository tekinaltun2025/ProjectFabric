import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { getProjectRow } from "@/lib/projects";
import { setWorkspace } from "@/lib/runs/actions";
import { autoFolder, initRepo } from "@/lib/runs/folders";
import { validateWorkspacePath } from "@/lib/runs/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({ path: z.string().max(4096).optional() });

/**
 * POST {path?}: yol yoksa proje başlığından yeni bir klasör açıp git deposu yapar; yol varsa o klasörü git deposu yapar
 * (zaten depoysa dokunmaz). İkisinde de klasör çalışma klasörü olarak kaydedilir ve doğrulama kuralları aynen geçerlidir.
 */
export async function POST(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    const project = getProjectRow(id, userId);
    // Yol kuralları (ev dizini, gizli, sistem, uygulama klasörü…) git init'ten ÖNCE sınanır.
    const dir = body.path ? await initRepo(await validateWorkspacePath(body.path, { allowNonGit: true })) : await autoFolder(project.title);
    return ok({ workspace: await setWorkspace(id, userId, { path: dir }) });
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}
