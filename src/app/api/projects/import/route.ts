import { ok, handlerError, guardWrite, readTextLimited } from "@/lib/api-utils";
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
    const text = await readTextLimited(req, MAX_IMPORT_BYTES, "Dosya çok büyük (en fazla 20 MB).");
    const data = parseExport(text);
    return ok({ project: importProject(getDb(), data, userId) }, 201);
  } catch (err) {
    return handlerError(err);
  }
}
