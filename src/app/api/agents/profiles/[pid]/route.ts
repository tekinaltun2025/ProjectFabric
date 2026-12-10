import { ok, handlerError, guardWrite, readJson } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { deleteProfile, updateProfile } from "@/lib/agents/profiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ pid: string }> };

/** PUT: düzenle. Anahtar boşsa kayıtlı anahtar korunur; adres değiştiyse korunmaz (400, anahtarı yeniden girin). */
export async function PUT(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { pid } = await ctx.params;
    return ok({ profile: updateProfile(await getCurrentUserId(), pid, await readJson(req)) });
  } catch (err) {
    return handlerError(err);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    guardWrite(req);
    const { pid } = await ctx.params;
    deleteProfile(await getCurrentUserId(), pid);
    return ok({ deleted: true });
  } catch (err) {
    return handlerError(err);
  }
}
