import { ok, handlerError } from "@/lib/api-utils";
import { isGoogleConfigured } from "@/lib/auth-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** İstemcinin Google giriş butonunu etkinleştirmek için yapılandırma durumu. */
export async function GET() {
  try {
    return ok({ googleConfigured: isGoogleConfigured() });
  } catch (err) {
    return handlerError(err);
  }
}
