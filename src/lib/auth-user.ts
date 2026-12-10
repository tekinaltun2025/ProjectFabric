import { auth } from "@/auth";
import { ApiError } from "./api-utils";
import { GUEST_USER_ID } from "./users";

export { GUEST_USER_ID };

/**
 * Geçerli isteğin kullanıcı kimliği: yerel parola girişi `local`, Google girişi Google `sub`.
 * Oturum yoksa (ya da doğrulanamıyorsa) 401 hatası verir; "misafir" kavramı yoktur.
 * Middleware'e ek ikinci savunma katmanıdır.
 */
export async function getCurrentUserId(): Promise<string> {
  let id: string | undefined;
  try {
    const session = await auth();
    id = session?.user?.id;
  } catch (err) {
    console.error("[auth] oturum okunamadı", err instanceof Error ? err.message : err);
  }
  if (!id) throw new ApiError("Oturum gerekli.", 401);
  return id;
}

/** Google OAuth kimlik bilgileri tanımlı mı? (istemciye göstermek için) */
export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
