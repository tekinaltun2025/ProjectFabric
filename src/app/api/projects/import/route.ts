import { ok, handlerError, guardWrite, ApiError } from "@/lib/api-utils";
import { getDb } from "@/lib/db";
import { importProject, parseExport, MAX_IMPORT_BYTES } from "@/lib/export-import";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST = dışa aktarma dosyasını yeni kimliklerle YENİ proje olarak ekler (G-05); mevcut proje değişmez. */
export async function POST(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    if (Number(req.headers.get("content-length") ?? 0) > MAX_IMPORT_BYTES) throw new ApiError("Dosya çok büyük (en fazla 20 MB).", 413);
    const text = await req.text();
    const data = parseExport(text);
    return ok({ project: importProject(getDb(), data, userId) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}
