/**
 * Tema kütüphanesi (yalnız "yeni" tasarım). Tema eklemek = THEMES dizisine tek bir veri nesnesi eklemek.
 * Her tema scripts/test-themes.ts içindeki kontrast kurallarını (tasarım belgesi 7.4) geçmek zorundadır.
 * Klasik tasarım kendi sabit renklerini kullanır (globals.css, [data-design="klasik"]).
 */

export interface ThemeTokens {
  /** Sayfa zemini */
  bg: string;
  /** Kart, çekmece, kenar çubuğu yüzeyi */
  panel: string;
  /** Üzerine gelme, seçili satır, soluk alan */
  panel2: string;
  /** Çizgi */
  edge: string;
  /** Alan kenarı, belirgin ayırıcı */
  edgeStrong: string;
  /** Ana yazı */
  fg: string;
  /** İkincil yazı */
  muted: string;
  primary: string;
  onPrimary: string;
  /** Seçim, odak halkası, bağlantı zemini */
  accent: string;
  onAccent: string;
  /** Zemin üstünde vurgu yazısı (bağlantı) */
  accent2: string;
  added: string;
  modified: string;
  removed: string;
  /** Odak halkası; çoğu temada accent ile aynıdır. */
  focus: string;
}

export interface Theme {
  id: string;
  name: string;
  dark: boolean;
  tokens: ThemeTokens;
}

export const THEMES: Theme[] = [
  {
    id: "kagit",
    name: "Kâğıt",
    dark: false,
    tokens: {
      bg: "#F5F6F8", panel: "#FFFFFF", panel2: "#EEF1F5", edge: "#DCE1E8", edgeStrong: "#8C929C",
      fg: "#1A2230", muted: "#5A6677", primary: "#1F2A3D", onPrimary: "#FFFFFF",
      accent: "#2F5BEA", onAccent: "#FFFFFF", accent2: "#1E45C4",
      added: "#18864B", modified: "#A86408", removed: "#C73A3A", focus: "#2F5BEA",
    },
  },
  {
    id: "gece",
    name: "Gece",
    dark: true,
    tokens: {
      bg: "#12161D", panel: "#1A1F28", panel2: "#232A35", edge: "#2F3845", edgeStrong: "#626C7B",
      fg: "#E9EDF3", muted: "#A3AEBD", primary: "#E9EDF3", onPrimary: "#12161D",
      accent: "#7C9CFF", onAccent: "#0E1320", accent2: "#A5BBFF",
      added: "#4CC38A", modified: "#E5A84B", removed: "#F07A7A", focus: "#7C9CFF",
    },
  },
  {
    id: "pafta-pro",
    name: "Pafta Pro",
    dark: true,
    tokens: {
      bg: "#0B1220", panel: "#111A2E", panel2: "#18243E", edge: "#22304F", edgeStrong: "#5B7099",
      fg: "#DBE5F5", muted: "#93A7C9", primary: "#F5B544", onPrimary: "#2A1A00",
      accent: "#F5B544", onAccent: "#2A1A00", accent2: "#F5B544",
      added: "#4CC38A", modified: "#F59E6B", removed: "#F07A7A", focus: "#F5B544",
    },
  },
  {
    id: "okyanus",
    name: "Okyanus Derinliği",
    dark: true,
    tokens: {
      bg: "#141C2A", panel: "#1A2332", panel2: "#243146", edge: "#2E3D54", edgeStrong: "#60799A",
      fg: "#F1FAEE", muted: "#A8DADC", primary: "#F1FAEE", onPrimary: "#1A2332",
      accent: "#4FB3B3", onAccent: "#0C1620", accent2: "#7FD1D1",
      added: "#4CC38A", modified: "#E5A84B", removed: "#F07A7A", focus: "#4FB3B3",
    },
  },
  {
    id: "gun-batimi",
    name: "Gün Batımı",
    dark: false,
    tokens: {
      bg: "#FBF4E4", panel: "#FFFDF8", panel2: "#F5E9CF", edge: "#E8D9B8", edgeStrong: "#A18C5C",
      fg: "#264653", muted: "#52666E", primary: "#264653", onPrimary: "#FFFFFF",
      accent: "#C4502F", onAccent: "#FFFFFF", accent2: "#A8401F",
      added: "#1F7A4D", modified: "#9A5A00", removed: "#B83A3A", focus: "#C4502F",
    },
  },
  {
    id: "orman",
    name: "Orman",
    dark: false,
    tokens: {
      bg: "#FAF9F6", panel: "#FFFFFF", panel2: "#EFEFE4", edge: "#DDDFD0", edgeStrong: "#8A9677",
      fg: "#2D4A2B", muted: "#5E6652", primary: "#2D4A2B", onPrimary: "#FAF9F6",
      accent: "#3E6B3B", onAccent: "#FFFFFF", accent2: "#2D4A2B",
      added: "#2A7A45", modified: "#9A6000", removed: "#B33A3A", focus: "#3E6B3B",
    },
  },
  {
    id: "modern-sade",
    name: "Modern Sade",
    dark: false,
    tokens: {
      bg: "#F4F5F6", panel: "#FFFFFF", panel2: "#E9ECEE", edge: "#D3D3D3", edgeStrong: "#88939E",
      fg: "#36454F", muted: "#5B6A77", primary: "#36454F", onPrimary: "#FFFFFF",
      accent: "#36454F", onAccent: "#FFFFFF", accent2: "#2B3944",
      added: "#1F7A4D", modified: "#9A5A00", removed: "#B83A3A", focus: "#36454F",
    },
  },
  {
    id: "altin-saat",
    name: "Altın Saat",
    dark: false,
    tokens: {
      bg: "#F7EFE3", panel: "#FFFBF4", panel2: "#EFE2CE", edge: "#E0CDB0", edgeStrong: "#A58C6B",
      fg: "#4A403A", muted: "#6B5E55", primary: "#4A403A", onPrimary: "#FFFFFF",
      accent: "#B0525A", onAccent: "#FFFFFF", accent2: "#9A3F48",
      added: "#2F7A47", modified: "#8F5A00", removed: "#B23A3A", focus: "#B0525A",
    },
  },
  {
    id: "kutup-ayazi",
    name: "Kutup Ayazı",
    dark: false,
    tokens: {
      bg: "#F7FAFC", panel: "#FFFFFF", panel2: "#E4EEF9", edge: "#D4E4F7", edgeStrong: "#7E94B1",
      fg: "#1E2B3A", muted: "#52637A", primary: "#1E2B3A", onPrimary: "#FFFFFF",
      accent: "#4A6FA5", onAccent: "#FFFFFF", accent2: "#35588A",
      added: "#1F7A4D", modified: "#9A5A00", removed: "#B83A3A", focus: "#4A6FA5",
    },
  },
  {
    id: "col-gulu",
    name: "Çöl Gülü",
    dark: false,
    tokens: {
      bg: "#F8F0E9", panel: "#FFFAF6", panel2: "#F0E1D4", edge: "#E4CFC0", edgeStrong: "#A9857A",
      fg: "#5D2E46", muted: "#7A5368", primary: "#5D2E46", onPrimary: "#FFFFFF",
      accent: "#9A5B4B", onAccent: "#FFFFFF", accent2: "#82463A",
      added: "#2A7A45", modified: "#945800", removed: "#B33A3A", focus: "#9A5B4B",
    },
  },
  {
    id: "teknoloji",
    name: "Teknoloji",
    dark: true,
    tokens: {
      bg: "#171717", panel: "#1E1E1E", panel2: "#2A2A2A", edge: "#333333", edgeStrong: "#6A6A6A",
      fg: "#FFFFFF", muted: "#A8A8A8", primary: "#FFFFFF", onPrimary: "#1E1E1E",
      accent: "#4D94FF", onAccent: "#0A1020", accent2: "#7AB0FF",
      added: "#4CC38A", modified: "#E5A84B", removed: "#F07A7A", focus: "#00FFFF",
    },
  },
  {
    id: "botanik",
    name: "Botanik Bahçe",
    dark: false,
    tokens: {
      bg: "#F5F3ED", panel: "#FCFBF7", panel2: "#EBE8DC", edge: "#DCD8C8", edgeStrong: "#86937C",
      fg: "#2C3A2A", muted: "#5B6755", primary: "#2C3A2A", onPrimary: "#FFFFFF",
      accent: "#4A7C59", onAccent: "#FFFFFF", accent2: "#356145",
      added: "#2E7D4F", modified: "#8F5A00", removed: "#B7472A", focus: "#4A7C59",
    },
  },
  {
    id: "galaksi",
    name: "Gece Yarısı Galaksisi",
    dark: true,
    tokens: {
      bg: "#1F1530", panel: "#2B1E3E", panel2: "#382A50", edge: "#46386A", edgeStrong: "#8678B0",
      fg: "#E6E6FA", muted: "#B4ABD0", primary: "#E6E6FA", onPrimary: "#1F1530",
      accent: "#A490C2", onAccent: "#1B1230", accent2: "#C3B3E0",
      added: "#5CCB93", modified: "#E8B25A", removed: "#F28B8B", focus: "#A490C2",
    },
  },
];

export const DEFAULT_THEME = "kagit";
export const DEFAULT_DESIGN = "yeni";
export type Design = "yeni" | "klasik";

export const themeById = (id: string | null | undefined): Theme => THEMES.find((t) => t.id === id) ?? THEMES[0];

/** Düğüm türü şeritleri: tema açık/koyu olmasına göre iki takım (panel yüzeyinde ≥ 3:1). */
export const TYPE_COLORS = {
  light: { module: "#4F5BD5", feature: "#0C7FB0", data_model: "#14825E", integration: "#BF3B84", rule: "#9A6A00", screen: "#7A4FC4" },
  dark: { module: "#9AA5FF", feature: "#5CC4F0", data_model: "#52D1A0", integration: "#F58BC0", rule: "#F0C050", screen: "#B79CF5" },
} as const;

/**
 * Kodla bölümünün canlı çıktı ve fark alanı: her temada koyu zeminli (terminal gibi). Tema başına değişmez, bu yüzden tek takım.
 * Kontrast kuralları scripts/test-themes.ts içinde (yazı ≥ 7, ikincil ve vurgu renkleri ≥ 4,5).
 */
export const TERMINAL = { termBg: "#0D1117", termFg: "#E6EDF3", termMuted: "#9AA7B6", termTool: "#8DB4FF", termError: "#FF9A9A", termAdded: "#5FD39A" } as const;

const kebab = (k: string) => k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());

/** Tüm temaların CSS'i: [data-design="yeni"][data-theme="<kimlik>"] altında değişkenler. layout.tsx <style> içine basar. */
export function themesCss(): string {
  return THEMES.map((t) => {
    const vars = Object.entries(t.tokens)
      .map(([k, v]) => `--color-${kebab(k)}:${v};`)
      .join("");
    const types = Object.entries(TYPE_COLORS[t.dark ? "dark" : "light"])
      .map(([k, v]) => `--type-${k.replace("_", "-")}:${v};`)
      .join("");
    const term = Object.entries(TERMINAL)
      .map(([k, v]) => `--color-${kebab(k)}:${v};`)
      .join("");
    const shadow = t.dark ? "0 10px 32px rgba(0,0,0,.45)" : "0 10px 32px rgba(26,34,48,.14)";
    return `[data-design="yeni"][data-theme="${t.id}"]{color-scheme:${t.dark ? "dark" : "light"};${vars}${term}${types}--shadow-float:${shadow};--scroll-thumb:${t.tokens.edgeStrong};--rf-dim:${t.tokens.muted};}`;
  }).join("\n");
}
