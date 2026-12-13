import { ok, handlerError } from "@/lib/api-utils";
import { getCurrentUserId } from "@/lib/auth-user";
import { ADAPTERS } from "@/lib/agents";
import { commandOverrideFor, getAgentConfigWithNotices } from "@/lib/agents/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: ajan listesi (kurulu mu, sürüm, güvenlik ve doğrulama bilgisi) ve ayarlar. */
export async function GET() {
  try {
    const userId = await getCurrentUserId();
    const { config, notices } = getAgentConfigWithNotices(userId);
    const agents = await Promise.all(
      ADAPTERS.map(async (a) => ({
        id: a.id,
        label: a.label,
        description: a.description,
        installHint: a.installHint,
        sandbox: a.sandbox,
        sandboxNote: a.sandboxNote,
        permissionOptions: a.permissionOptions,
        taskTransport: a.taskTransport,
        verification: a.verification,
        supportsCustomModel: a.supportsCustomModel,
        customModelNote: a.customModelNote,
        detect: await a.detect(commandOverrideFor(config, a.id)),
      }))
    );
    return ok({ agents, config, notices });
  } catch (err) {
    return handlerError(err);
  }
}
