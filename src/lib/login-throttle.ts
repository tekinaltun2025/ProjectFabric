/**
 * Giriş deneme sınırı (bellek içi). Hatalar kayan pencereyle sayılır: bir anahtarın
 * son hatasından 15 dk geçmişse kaydı sıfırdan başlar. Pencere içinde 5 başarısız
 * denemeden sonra bekleme başlar: 1 dk, sonraki her hatada iki katı, en çok 15 dk.
 * Bekleme sürerken yapılan deneme (doğru parolayla bile) reddedilir. Anahtar istek adresidir; adres başlıkları
 * taklit edilebildiği için tüm adresleri kapsayan ortak bir sayaç da vardır.
 */

const FREE_TRIES = 5;
const GLOBAL_FREE_TRIES = 20;
const BASE_LOCK_MS = 60_000;
const MAX_LOCK_MS = 15 * 60_000;
const WINDOW_MS = 15 * 60_000;

interface Entry { fails: number; lastFail: number; lockedUntil: number }
const g = globalThis as unknown as { __loginThrottle?: Map<string, Entry> };
const store = () => (g.__loginThrottle ??= new Map());

const lockFor = (fails: number, free: number) => Math.min(BASE_LOCK_MS * 2 ** (fails - free), MAX_LOCK_MS);

/** Bekleme sürüyorsa kalan milisaniye, değilse 0. */
export function lockedFor(key: string, now = Date.now()): number {
  const s = store();
  return Math.max(0, (s.get(key)?.lockedUntil ?? 0) - now, (s.get("*")?.lockedUntil ?? 0) - now);
}

export function recordFailure(key: string, now = Date.now()): void {
  const s = store();
  for (const [k, free] of [[key, FREE_TRIES], ["*", GLOBAL_FREE_TRIES]] as const) {
    let e = s.get(k) ?? { fails: 0, lastFail: now, lockedUntil: 0 };
    if (now - e.lastFail >= WINDOW_MS) e = { fails: 0, lastFail: now, lockedUntil: 0 };
    e.fails++;
    e.lastFail = now;
    if (e.fails >= free) e.lockedUntil = now + lockFor(e.fails, free);
    s.set(k, e);
  }
}

export function recordSuccess(key: string): void {
  store().delete(key);
}

export function resetThrottle(): void {
  store().clear();
}
