/**
 * Tema kontrast testi (tasarım belgesi 7.4). WCAG göreli parlaklık formülü, bağımlılıksız.
 * Her tema için: fg/bg ve fg/panel >= 7; muted/bg ve muted/panel >= 4,5; onPrimary/primary ve onAccent/accent >= 4,5;
 * accent2/bg ve accent2/panel >= 4,5; added|modified|removed / panel >= 4,5; edgeStrong/panel >= 3.
 * Ek (belge dışı, yeni tasarımın ihtiyacı): fg|muted / panel2 >= 4,5 (seçili satır), odak halkası / bg ve panel >= 3,
 * düğüm türü şeritleri / panel >= 3, tür ve tema kimlikleri benzersiz.
 */
import assert from "node:assert/strict";
import { TERMINAL, THEMES, TYPE_COLORS, themeById, themesCss } from "../src/lib/themes";

const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Geçersiz renk: ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * lin(((n >> 16) & 255) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

type Rule = { a: string; b: string; min: number };
const RULES: Rule[] = [
  { a: "fg", b: "bg", min: 7 }, { a: "fg", b: "panel", min: 7 },
  { a: "muted", b: "bg", min: 4.5 }, { a: "muted", b: "panel", min: 4.5 },
  { a: "onPrimary", b: "primary", min: 4.5 }, { a: "onAccent", b: "accent", min: 4.5 },
  { a: "accent2", b: "bg", min: 4.5 }, { a: "accent2", b: "panel", min: 4.5 },
  { a: "added", b: "panel", min: 4.5 }, { a: "modified", b: "panel", min: 4.5 }, { a: "removed", b: "panel", min: 4.5 },
  { a: "edgeStrong", b: "panel", min: 3 },
  // ek
  { a: "fg", b: "panel2", min: 7 }, { a: "muted", b: "panel2", min: 4.5 },
  { a: "focus", b: "bg", min: 3 }, { a: "focus", b: "panel", min: 3 },
];

const fails: string[] = [];
const css0 = themesCss();
const rows: string[] = [];
for (const t of THEMES) {
  const tok = t.tokens as unknown as Record<string, string>;
  let worst = Infinity;
  for (const r of RULES) {
    const c = contrast(tok[r.a], tok[r.b]);
    worst = Math.min(worst, c / r.min);
    if (c < r.min) fails.push(`${t.id}: ${r.a}/${r.b} = ${c.toFixed(2)} (en az ${r.min})`);
  }
  for (const [k, v] of Object.entries(TYPE_COLORS[t.dark ? "dark" : "light"])) {
    const c = contrast(v, tok.panel);
    if (c < 3) fails.push(`${t.id}: tür rengi ${k}/panel = ${c.toFixed(2)} (en az 3)`);
  }
  rows.push(`${t.id.padEnd(12)} ${t.dark ? "koyu " : "açık "} fg/bg ${contrast(tok.fg, tok.bg).toFixed(1).padStart(5)}  muted/panel ${contrast(tok.muted, tok.panel).toFixed(1).padStart(4)}  onPrimary ${contrast(tok.onPrimary, tok.primary).toFixed(1).padStart(5)}  onAccent ${contrast(tok.onAccent, tok.accent).toFixed(1).padStart(4)}  accent2/bg ${contrast(tok.accent2, tok.bg).toFixed(1).padStart(4)}  edgeStrong/panel ${contrast(tok.edgeStrong, tok.panel).toFixed(1).padStart(4)}  durum(min) ${Math.min(...["added", "modified", "removed"].map((k) => contrast(tok[k], tok.panel))).toFixed(1)}`);
}
console.log(rows.join("\n"));

// Kodla bölümünün koyu çıktı alanı (tema başına değişmez): yazı ≥ 7, ikincil ve vurgu renkleri ≥ 4,5.
for (const [k, min] of [["termFg", 7], ["termMuted", 4.5], ["termTool", 4.5], ["termError", 4.5], ["termAdded", 4.5]] as const) {
  const c = contrast(TERMINAL[k], TERMINAL.termBg);
  if (c < min) fails.push(`terminal: ${k}/termBg = ${c.toFixed(2)} (en az ${min})`);
}
for (const t of THEMES) if (!css0.includes(`--color-term-bg:${TERMINAL.termBg}`)) fails.push(`${t.id}: terminal token CSS'e basılmadı`);

assert.equal(THEMES.length, 12, "on iki tema");
assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length, "tema kimlikleri benzersiz");
assert.equal(themeById("yok").id, "kagit", "bilinmeyen kimlik Kâğıt'a düşer");
assert.ok(THEMES.every((t) => Object.values(t.tokens).every((v) => /^#[0-9a-f]{6}$/i.test(v))), "tüm değerler #RRGGBB");
const css = themesCss();
for (const t of THEMES) assert.ok(css.includes(`[data-theme="${t.id}"]`), `${t.id} için CSS bloğu`);
assert.equal(fails.length, 0, `Kontrast ihlalleri:\n${fails.join("\n")}`);
console.log(`PASS: ${THEMES.length} tema, ${RULES.length} kontrast kuralı + tür renkleri geçti`);
