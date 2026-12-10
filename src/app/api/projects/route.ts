import { z } from "zod";
import { ok, fail, handlerError, readJson, guardWrite } from "@/lib/api-utils";
import { listProjects, createProject } from "@/lib/projects";
import { getCurrentUserId } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const userId = await getCurrentUserId();
    const q = new URL(req.url).searchParams.get("q") ?? undefined;
    return ok({ projects: listProjects(q, userId) });
  } catch (err) {
    return handlerError(err);
  }
}

const createSchema = z.object({
  title: z.string().min(1, "Proje başlığı gerekli."),
  description: z.string().default(""),
});

export async function POST(req: Request) {
  try {
    guardWrite(req);
    const userId = await getCurrentUserId();
    const body = createSchema.parse(await readJson(req));
    return ok({ project: createProject(body.title, body.description, userId) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz istek.");
    return handlerError(err);
  }
}
