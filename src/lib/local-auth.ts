import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { GUEST_USER_ID } from "./users";

/**
 * Yerel parola girişi: tek kullanıcı, tek parola. Yalnız scrypt özeti saklanır
 * (auth_credentials tablosu). Parolayla giren kullanıcı `local` kimliğini alır.
 * Biçim: scrypt$N$r$p$tuz(b64)$özet(b64)
 */

export const LOCAL_USER_ID = GUEST_USER_ID;
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(salt, "base64"), expected.length, { N: +n, r: +r, p: +p });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function hasLocalPassword(): boolean {
  return Boolean(getDb().select().from(schema.authCredentials).where(eq(schema.authCredentials.id, LOCAL_USER_ID)).get());
}

export function setLocalPassword(password: string): void {
  const db = getDb();
  const values = { passwordHash: hashPassword(password), updatedAt: Date.now() };
  const exists = db.select().from(schema.authCredentials).where(eq(schema.authCredentials.id, LOCAL_USER_ID)).get();
  if (exists) db.update(schema.authCredentials).set(values).where(eq(schema.authCredentials.id, LOCAL_USER_ID)).run();
  else db.insert(schema.authCredentials).values({ id: LOCAL_USER_ID, ...values }).run();
}

/** Parola belirlenmemişse hiçbir parola kabul edilmez. */
export function checkLocalPassword(password: string): boolean {
  const row = getDb().select().from(schema.authCredentials).where(eq(schema.authCredentials.id, LOCAL_USER_ID)).get();
  if (!row) return false;
  return verifyPasswordHash(password, row.passwordHash);
}
