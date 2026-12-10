/** Geçici dosya yardımcısı: süreç başarıyla, hatayla ya da process.exit ile bitse de klasör ve -wal/-shm dosyaları silinir. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TSX = path.join(__dirname, "..", "node_modules", "tsx", "dist", "cli.mjs");
for (const ending of ["return", "throw", "exit"]) {
  const code = `
    const { mkTmp, tmpDbFile } = require(${JSON.stringify(path.join(__dirname, "tmp.ts"))});
    const fs = require("node:fs");
    const d = mkTmp("studio-tmptest-"); fs.writeFileSync(d + "/x", "x");
    const f = tmpDbFile("studio-tmptest-db"); for (const s of ["", "-wal", "-shm"]) fs.writeFileSync(f + s, "x");
    console.log(JSON.stringify([d, f]));
    ${ending === "throw" ? 'throw new Error("beklenen hata");' : ending === "exit" ? "process.exit(3);" : ""}
  `;
  const r = spawnSync(process.execPath, [TSX, "-e", code], { encoding: "utf8" });
  const [d, f] = JSON.parse(r.stdout.trim().split("\n").at(-1)!) as [string, string];
  assert.equal(r.status, ending === "return" ? 0 : ending === "exit" ? 3 : 1, `${ending}: çıkış kodu`);
  assert.ok(!fs.existsSync(d), `${ending}: klasör silinmeli`);
  for (const s of ["", "-wal", "-shm"]) assert.ok(!fs.existsSync(f + s), `${ending}: ${f + s} silinmeli`);
}
console.log("PASS: mkTmp/tmpDbFile çıkışta (dönüş, hata, process.exit) klasör ve -wal/-shm dosyalarını siler");
