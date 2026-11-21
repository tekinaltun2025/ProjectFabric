import { z } from "zod";
import { ok, fail, handlerError, readJson } from "@/lib/api-utils";
import { listProjects, createProject } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams.get("q") ?? undefined;
    return ok({ projects: listProjects(q) });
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
    const body = createSchema.parse(await readJson(req));
    return ok({ project: createProject(body.title, body.description) }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return fail(err.issues[0]?.message ?? "Geçersiz istek.");
    return handlerError(err);
  }
}
