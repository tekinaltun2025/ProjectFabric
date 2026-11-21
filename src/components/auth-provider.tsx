"use client";

import { SessionProvider } from "next-auth/react";
import type { ReactNode } from "react";

/** Google oturumunu tüm istemci ağacına sağlar (useSession / signIn / signOut). */
export default function AuthProvider({ children }: { children: ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
