import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { now } from "./api-utils";

/** Giriş yapmamış (misafir) kullanıcının kimliği. Mevcut yerel veriler buna bağlıdır. */
export const GUEST_USER_ID = "local";

export interface UserProfile {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

/** Google profilini users tablosuna yazar (varsa günceller). */
export function upsertUser(u: UserProfile): void {
  const db = getDb();
  const existing = db.select().from(schema.users).where(eq(schema.users.id, u.id)).get();
  if (existing) {
    db.update(schema.users)
      .set({ email: u.email, name: u.name, image: u.image })
      .where(eq(schema.users.id, u.id))
      .run();
  } else {
    db.insert(schema.users)
      .values({ id: u.id, email: u.email, name: u.name, image: u.image, createdAt: now() })
      .run();
  }
}

export function getUser(id: string) {
  const db = getDb();
  return db.select().from(schema.users).where(eq(schema.users.id, id)).get() ?? null;
}
