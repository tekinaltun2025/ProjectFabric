import fs from "node:fs";
import path from "node:path";

/**
 * T-06: dar, bağımlılıksız JUnit XML ayrıştırıcısı. Yalnız şunları okur: <testcase name classname> ve altındaki
 * <failure>/<error>/<skipped>. Genel amaçlı XML ayrıştırıcı DEĞİLDİR (DTD/varlık tanımı işlenmez; yalnız beş
 * standart varlık ve sayısal karakter başvuruları çözülür). Girdi boyutu ve testcase sayısı sınırlıdır.
 */

export const MAX_JUNIT_BYTES = 5 * 1024 * 1024;
const MAX_CASES = 20_000;
const KEEP_PASSED = 3000;
const KEEP_FAILED = 1000;

export interface JUnitCase {
  /** classname (yoksa boş). */
  c: string;
  /** testcase name. */
  n: string;
}

export interface JUnitResult {
  total: number;
  skipped: number;
  passed: JUnitCase[];
  failed: JUnitCase[];
  /** Listeler sınırlandıysa true. */
  truncated: boolean;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, g: string) => {
    if (g[0] === "#") {
      const code = g[1] === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[g] ?? m;
  });
}

function attrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (let m = re.exec(src); m; m = re.exec(src)) out[m[1]] = decode(m[2] ?? m[3] ?? "");
  return out;
}

/** JUnit XML metnini ayrıştırır. Geçersiz/ilgisiz içerikte Türkçe iletiyle Error fırlatır. */
export function parseJUnit(xml: string): JUnitResult {
  if (xml.length > MAX_JUNIT_BYTES) throw new Error("Sonuç dosyası çok büyük.");
  // Yorumlar, CDATA, işlem yönergeleri ve DOCTYPE atılır (içlerinde '<' olabilir).
  const body = xml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "");
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let sawSuite = false;
  const res: JUnitResult = { total: 0, skipped: 0, passed: [], failed: [], truncated: false };
  let cur: { c: string; n: string; failed: boolean; skipped: boolean } | null = null;
  const finish = () => {
    if (!cur) return;
    res.total++;
    const item = { c: cur.c, n: cur.n };
    if (cur.failed) {
      if (res.failed.length < KEEP_FAILED) res.failed.push(item);
      else res.truncated = true;
    } else if (cur.skipped) res.skipped++;
    else if (res.passed.length < KEEP_PASSED) res.passed.push(item);
    else res.truncated = true;
    cur = null;
  };
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    const [, closing, name, rest, selfClose] = m;
    if (name === "testsuite" || name === "testsuites") sawSuite = true;
    if (name === "testcase") {
      if (closing) finish();
      else {
        finish(); // beklenmedik iç içe durumda öncekini kapat
        const a = attrs(rest);
        if (res.total >= MAX_CASES) throw new Error("Sonuç dosyasında çok fazla test var.");
        cur = { c: a.classname ?? "", n: a.name ?? "", failed: false, skipped: false };
        if (selfClose) finish();
      }
    } else if (cur && !closing) {
      if (name === "failure" || name === "error") cur.failed = true;
      else if (name === "skipped") cur.skipped = true;
    }
  }
  finish();
  if (!sawSuite) throw new Error("Dosya geçerli bir JUnit XML değil (testsuite bulunamadı).");
  return res;
}

export type JUnitRead = { ok: true; result: JUnitResult } | { ok: false; reason: string };

/**
 * Sonuç dosyasını güvenle okur: yol çalışma klasörüne GÖRELİ olmalı, gerçek yol (sembolik bağ sonrası) klasörün içinde
 * kalmalı, düz dosya olmalı, boyut sınırı, ve dosya bu test çalıştırmasından SONRA yazılmış olmalı (eski sonuç sayılmaz).
 */
export function readJUnitFile(cwd: string, rel: string, startedAtMs: number): JUnitRead {
  try {
    if (!rel || rel.includes("\0") || path.isAbsolute(rel)) return { ok: false, reason: "Sonuç dosyası yolu göreli olmalı." };
    const base = fs.realpathSync(cwd);
    const full = path.resolve(base, rel);
    const real = fs.realpathSync(full);
    if (real !== base && !real.startsWith(base + path.sep)) return { ok: false, reason: "Sonuç dosyası çalışma klasörünün dışında." };
    const st = fs.statSync(real);
    if (!st.isFile()) return { ok: false, reason: "Sonuç yolu bir dosya değil." };
    if (st.size > MAX_JUNIT_BYTES) return { ok: false, reason: "Sonuç dosyası çok büyük (en fazla 5 MB)." };
    if (st.mtimeMs < startedAtMs - 2000) return { ok: false, reason: "Sonuç dosyası bu çalıştırmadan önce yazılmış (eski); okunmadı." };
    return { ok: true, result: parseJUnit(fs.readFileSync(real, "utf8")) };
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "ENOENT") return { ok: false, reason: "Sonuç dosyası bulunamadı." };
    return { ok: false, reason: `Sonuç dosyası okunamadı: ${err.message}` };
  }
}

/** Sonuç dosyası yolu ayarının doğrulaması (kayıt anında): göreli, ".." yok. Hata: Türkçe ileti. */
export function validateResultFileSetting(raw: string): string {
  const v = raw.trim();
  if (v === "") return "";
  if (v.length > 300 || v.includes("\0")) throw new Error("Sonuç dosyası yolu geçersiz.");
  if (path.isAbsolute(v)) throw new Error("Sonuç dosyası yolu çalışma klasörüne göreli olmalı (/ ile başlamamalı).");
  if (path.normalize(v).split(path.sep).includes("..")) throw new Error("Sonuç dosyası yolunda '..' olamaz.");
  return v;
}
