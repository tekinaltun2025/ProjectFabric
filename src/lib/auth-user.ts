import { auth } from "@/auth";
import { GUEST_USER_ID } from "./users";

export { GUEST_USER_ID };

/**
 * Geçerli isteğin kullanıcı kimliği: Google oturumu varsa Google `sub`,
 * yoksa misafir ("local"). Yapılandırma hatasında da misafire düşer ki
 * uygulama Google OAuth kurulmadan da çalışsın.
 */
export async function getCurrentUserId(): Promise<string> {
  try {
    const session = await auth();
    return session?.user?.id || GUEST_USER_ID;
  } catch {
    return GUEST_USER_ID;
  }
}

/** Google OAuth kimlik bilgileri tanımlı mı? (istemciye göstermek için) */
export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
