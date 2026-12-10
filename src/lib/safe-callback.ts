/**
 * Girişten sonra gidilecek adres: yalnız aynı kaynaklı göreli yol kabul edilir.
 * "//" ya da "/\" ile başlayanlar, ters eğik çizgi ve kontrol karakteri (tarayıcılar
 * "/\t/evil" içindeki sekmeyi atıp "//evil" yapar) içerenler reddedilir; varsayılan "/".
 */
export function safeCallback(cb: string | null): string {
  if (!cb || !cb.startsWith("/") || cb.startsWith("//") || /[\u0000-\u001f\\]/.test(cb)) return "/";
  try {
    return new URL(cb, "http://x").origin === "http://x" ? cb : "/";
  } catch {
    return "/";
  }
}
