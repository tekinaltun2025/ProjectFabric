import fs from "node:fs";

/** Log dosyası okuma yardımcıları (SSE ve sonuç bloğu için). */

/** Buffer'ın sonunda yarım kalmış UTF-8 dizisi varsa onu hariç tutan uzunluk. */
export function completeUtf8Length(buf: Buffer): number {
  let i = buf.length - 1;
  let back = 0;
  while (i >= 0 && back < 4 && (buf[i] & 0xc0) === 0x80) { i--; back++; }
  if (i < 0) return buf.length;
  const b = buf[i];
  const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
  return need > back + 1 ? i : buf.length;
}

export async function readRange(file: string, offset: number, maxBytes: number): Promise<Buffer> {
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(file, "r");
    const { size } = await fh.stat();
    if (offset >= size) return Buffer.alloc(0);
    const len = Math.min(maxBytes, size - offset);
    const buf = Buffer.alloc(len);
    const { bytesRead } = await fh.read(buf, 0, len, offset);
    return buf.subarray(0, bytesRead);
  } catch {
    return Buffer.alloc(0);
  } finally {
    await fh?.close();
  }
}

export function logSize(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/** Logun son kısmı, satır satır (başlangıç satırı yarımsa atılır). */
export async function readTailLines(file: string, maxBytes = 2 * 1024 * 1024): Promise<string[]> {
  const size = logSize(file);
  const start = Math.max(0, size - maxBytes);
  const buf = await readRange(file, start, maxBytes);
  const lines = buf.toString("utf8").split("\n");
  if (start > 0) lines.shift();
  return lines;
}
