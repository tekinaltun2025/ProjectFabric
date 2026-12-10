/**
 * Testlerin geçici dosya ve klasörleri: süreç nasıl biterse bitsin ('exit' olayı: başarı, hata, process.exit,
 * yakalanmamış istisna) silinir; veritabanı dosyalarının -wal/-shm yanları da dahil. SIGKILL'de çalışmaz.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dirs = new Set<string>();
const files = new Set<string>();
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  process.on("exit", () => {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
    for (const f of files) for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(f + suffix, { force: true });
  });
}

/** Benzersiz geçici klasör (`/tmp/<prefix>XXXXXX`); süreç çıkarken silinir. */
export function mkTmp(prefix: string): string {
  hook();
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.add(d);
  return d;
}

/** Geçici veritabanı dosya yolu (`/tmp/<prefix>-<pid>.db`); süreç çıkarken -wal/-shm ile birlikte silinir. */
export function tmpDbFile(prefix: string): string {
  hook();
  const f = path.join(os.tmpdir(), `${prefix}-${process.pid}.db`);
  files.add(f);
  return f;
}
