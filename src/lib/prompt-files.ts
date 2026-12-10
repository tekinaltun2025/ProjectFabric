/**
 * U-05: "docs" ve "Herşey" çıktılarındaki `# DOSYA: <ad>` bölümlerini ayrı dosyalara ayırır (istemci tarafı, zip yok).
 * Bölüm bir sonraki `# DOSYA:` ya da `# BÖLÜM:` başlığında biter; aradaki `---` ayracı dosyaya girmez.
 * Hiç bölüm bulunamazsa boş dizi döner (çağıran tek ".md İndir" davranışına düşer).
 */
export interface PromptFile {
  name: string;
  content: string;
}

const FILE_HEADING = /^#\s*DOSYA:\s*(.+?)\s*$/;
const PART_HEADING = /^#\s*BÖLÜM:/;

/** Model çıktısındaki ad güvenli bir dosya adına çevrilir (yol ayracı yok, uzantı yoksa .md). */
export function safeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[`*_"']/g, "")
    .split(/[\\/]/)
    .pop()!
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[-.]+|-+$/g, "")
    .slice(0, 80);
  if (!cleaned) return "dosya.md";
  return /\.[A-Za-z0-9]{1,8}$/.test(cleaned) ? cleaned : `${cleaned}.md`;
}

export function splitPromptFiles(markdown: string): PromptFile[] {
  const files: PromptFile[] = [];
  let cur: { name: string; lines: string[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const content = cur.lines.join("\n").replace(/\n\s*---\s*$/, "").trim();
    files.push({ name: cur.name, content });
    cur = null;
  };
  for (const line of markdown.split("\n")) {
    const m = line.match(FILE_HEADING);
    if (m) {
      flush();
      cur = { name: safeFileName(m[1]), lines: [] };
    } else if (PART_HEADING.test(line)) {
      flush();
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  flush();
  // Aynı ad iki kez geçerse ikincisine sayı eki ver (indirmeler ezilmesin).
  const seen = new Map<string, number>();
  return files
    .filter((f) => f.content.length > 0)
    .map((f) => {
      const k = seen.get(f.name) ?? 0;
      seen.set(f.name, k + 1);
      return k === 0 ? f : { ...f, name: f.name.replace(/(\.[^.]+)?$/, `-${k + 1}$1`) };
    });
}
