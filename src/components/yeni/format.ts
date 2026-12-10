import { diffCounts, type ProjectDiff } from "@/lib/diff";

const DATIVE_UNITS = ["'a", "'e", "'ye", "'e", "'e", "'e", "'ya", "'ye", "'e", "'a"]; // 0..9: sıfır'a, bir'e, iki'ye, üç'e, dört'e, beş'e, altı'ya, yedi'ye, sekiz'e, dokuz'a
const DATIVE_TENS = ["", "'a", "'ye", "'a", "'a", "'ye", "'a", "'e", "'e", "'a"]; // 10: on'a, 20: yirmi'ye, 30: otuz'a ...

/** "Sürüm 12'ye": sayının okunuşuna göre yönelme eki. */
export function dative(n: number): string {
  const d = n % 10;
  if (d !== 0) return `${n}${DATIVE_UNITS[d]}`;
  const t = Math.floor(n / 10) % 10;
  return `${n}${t === 0 ? "'e" : DATIVE_TENS[t]}`;
}

/** "3 yeni, 1 değişti" (yazı dili: Bölüm 5). Silinecek varsa "2 silinecek" eklenir. Hiç fark yoksa "Değişiklik yok". */
export function diffSummary(diff: ProjectDiff): string {
  const c = diffCounts(diff);
  const parts: string[] = [];
  if (c.added > 0) parts.push(`${c.added} yeni`);
  if (c.modified > 0) parts.push(`${c.modified} değişti`);
  if (c.removed > 0) parts.push(`${c.removed} silinecek`);
  return parts.length > 0 ? parts.join(", ") : "Değişiklik yok";
}

export const TYPE_LABEL = { module: "Modül", feature: "Özellik", screen: "Ekran", data_model: "Veri", integration: "Entegrasyon", rule: "Kural" } as const;
export const STATUS_TEXT = { planned: "Planlandı", in_progress: "Yapılıyor", done: "Yapıldı", verified: "Doğrulandı" } as const;
export const PRIORITY_TEXT = { low: "Düşük", medium: "Orta", high: "Yüksek" } as const;

export const CATEGORY_TEXT = { feature: "Yeni özellik", architecture: "Mimari ve teknik", ux: "Kullanıcı deneyimi", quick_win: "Hızlı kazanım" } as const;
export const FORMAT_TEXT = {
  master: "Tek parça",
  phased: "Aşamalı plan",
  steps: "Çok aşamalı",
  docs: "Belge paketi",
  all: "Hepsi",
  delta: "İki sürüm arası fark",
} as const;

/** Usta durum sözleri: özel komut kurulmaz, yazılır; bu yüzden "kurulu değil" yerine "ayarlanmadı" denir (yalnız gösterim, sunucu metni değişmez). */
export const notReady = (id: string) => (id === "custom" ? "ayarlanmadı" : "kurulu değil");
export const agentTitle = (a: { id: string; label: string; detect: { installed: boolean } }) => a.label + (a.detect.installed ? "" : ` (${notReady(a.id)})`);

/** Telefonda (768 px altı) Plan varsayılanı "Liste": harita yazıları orada okunmuyor. Kullanıcı seçerse o seçim bu tarayıcıda hatırlanır. */
export const NARROW_PLAN_VIEW_KEY = "pes-plan-gorunum-dar";
export const isNarrowPlan = () => typeof window !== "undefined" && window.innerWidth < 768;
export function readNarrowPlanView(): "map" | "tree" {
  try {
    return localStorage.getItem(NARROW_PLAN_VIEW_KEY) === "map" ? "map" : "tree";
  } catch {
    return "tree";
  }
}
export function saveNarrowPlanView(v: "map" | "tree") {
  try {
    if (isNarrowPlan()) localStorage.setItem(NARROW_PLAN_VIEW_KEY, v);
  } catch {
    // depolama engelli: seçim yalnız bu oturumda geçerli
  }
}
