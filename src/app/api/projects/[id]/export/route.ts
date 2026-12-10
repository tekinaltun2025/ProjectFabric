import { handlerError } from "@/lib/api-utils";
import { getDb } from "@/lib/db";
import { exportProject } from "@/lib/export-import";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET = projeyi (sürümler, analizler, öneriler, promptlar) tek JSON dosyası olarak indirir (G-05). */
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const userId = await getCurrentUserId();
    const data = exportProject(getDb(), id, userId);
    const slug = data.project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "proje";
    return new Response(JSON.stringify(data), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug}.proje-evrim.json"; filename*=UTF-8''${encodeURIComponent(data.project.title)}.proje-evrim.json`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handlerError(err);
  }
}
