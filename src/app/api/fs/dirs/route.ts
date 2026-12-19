import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { browseDirs, makeFolder } from "@/lib/runs/folders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?path=: klasör gezgini (yalnız ev dizini içi, yalnız klasörler). path boşsa Documents. */
export async function GET(req: Request) {
  try {
    await getCurrentUserId();
    return ok(await browseDirs(new URL(req.url).searchParams.get("path") ?? undefined));
  } catch (err) {
    return handlerError(err);
  }
}

const bodySchema = z.object({ parent: z.string().min(1).max(4096), name: z.string().min(1).max(200) });

/** POST {parent, name}: parent altında yeni klasör açar; yeni klasörün yolunu döndürür. */
export async function POST(req: Request) {
  try {
    guardWrite(req);
    await getCurrentUserId();
    const body = bodySchema.parse(await readJson(req));
    return ok({ path: await makeFolder(body.parent, body.name) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail("Geçersiz istek.");
    return handlerError(err);
  }
}
