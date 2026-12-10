/** G-02 birim testleri: parola özeti, set-password betiği, deneme sınırı. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-auth-"));
process.env.STUDIO_DB_PATH = path.join(tmp, "a.db");
const PW = "test-parolasi-9876";

import { hashPassword, verifyPasswordHash, checkLocalPassword, hasLocalPassword } from "../src/lib/local-auth";
import { safeCallback } from "../src/lib/safe-callback";
import { lockedFor, recordFailure, recordSuccess, resetThrottle } from "../src/lib/login-throttle";

// Özet: tuzlu, doğrulanır, yanlış parola ve bozuk özet reddedilir.
const h1 = hashPassword(PW);
const h2 = hashPassword(PW);
assert.notEqual(h1, h2, "her özet farklı tuz kullanmalı");
assert.ok(!h1.includes(PW));
assert.ok(verifyPasswordHash(PW, h1));
assert.ok(!verifyPasswordHash("yanlis-parola", h1));
assert.ok(!verifyPasswordHash(PW, "bozuk"));
assert.ok(!verifyPasswordHash(PW, "scrypt$16384$8$1$AAAA"));
console.log("PASS: scrypt özeti");

// Parola belirlenmeden hiçbir şey kabul edilmez.
assert.equal(hasLocalPassword(), false);
assert.equal(checkLocalPassword(PW), false);

// Betik (etkileşimsiz test yolu): parola ne çıktıda ne de DB'de düz görünür.
const run = (pw: string) =>
  spawnSync(process.execPath, [path.join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), path.join(__dirname, "set-password.ts")], {
    env: { ...process.env, AUTH_NEW_PASSWORD: pw },
    encoding: "utf8",
  });
const short = run("kisa");
assert.notEqual(short.status, 0);
assert.match(short.stderr, /en az 8/);
const ok = run(PW);
assert.equal(ok.status, 0, ok.stderr);
assert.ok(!(ok.stdout + ok.stderr).includes(PW), "parola çıktıda görünmemeli");
assert.equal(hasLocalPassword(), true);
assert.ok(checkLocalPassword(PW));
assert.ok(!checkLocalPassword("baska-parola-123"));
const raw = new Database(process.env.STUDIO_DB_PATH!, { readonly: true });
const rows = raw.prepare("SELECT * FROM auth_credentials").all() as { id: string; password_hash: string }[];
raw.close();
assert.equal(rows.length, 1);
assert.equal(rows[0].id, "local");
assert.ok(rows[0].password_hash.startsWith("scrypt$") && !rows[0].password_hash.includes(PW));
// Parola değişimi: eski parola geçmez.
assert.equal(run("yeni-parola-5555").status, 0);
assert.ok(!checkLocalPassword(PW) && checkLocalPassword("yeni-parola-5555"));
console.log("PASS: set-password betiği, özet tabloda, düz parola yok");

// Deneme sınırı: 5 hatadan sonra bekleme; bekleme sürerken kilitli; süre dolunca açılır ve artar.
resetThrottle();
const t0 = 1_000_000;
for (let i = 0; i < 5; i++) {
  assert.equal(lockedFor("a", t0), 0, `${i + 1}. deneme serbest`);
  recordFailure("a", t0);
}
assert.equal(lockedFor("a", t0 + 1), 60_000 - 1, "6. deneme: 1 dk bekleme");
assert.equal(lockedFor("b", t0 + 1), 0, "başka adres etkilenmez");
assert.equal(lockedFor("a", t0 + 60_000), 0, "süre dolunca açılır");
recordFailure("a", t0 + 60_000);
assert.equal(lockedFor("a", t0 + 60_000), 120_000, "sonraki hata bekleme süresini ikiye katlar");
recordSuccess("a");
assert.equal(lockedFor("a", t0 + 60_000), 0, "başarılı girişte sayaç sıfırlanır");
// Ortak sayaç: adres taklit edilse de 20 hatadan sonra herkes bekler.
resetThrottle();
for (let i = 0; i < 20; i++) recordFailure(`ip-${i}`, t0);
assert.ok(lockedFor("yepyeni-adres", t0 + 1) > 0, "ortak sınır");
console.log("PASS: deneme sınırı");

// Kayan pencere: eski hatalar zamanla düşer.
resetThrottle();
const MIN = 60_000;
for (let i = 0; i < 20; i++) recordFailure(`ip-${i}`, t0);
assert.ok(lockedFor("yeni", t0 + 1) > 0, "20 hata sonrası ortak kilit var");
recordFailure("a2", t0 + 16 * MIN);
assert.equal(lockedFor("a2", t0 + 16 * MIN), 0, "(a) 16 dk sonra tek hata kilit üretmez");
assert.equal(lockedFor("baska", t0 + 16 * MIN), 0, "(a) ortak kayıt da sıfırlandı");
resetThrottle();
for (let i = 0; i < 5; i++) recordFailure("w", t0 + i * MIN);
assert.ok(lockedFor("w", t0 + 4 * MIN + 1) > 0, "(b) pencere içinde 6. deneme kilitli");
resetThrottle();
for (let i = 0; i < 30; i++) {
  const t = t0 + i * 16 * MIN;
  assert.equal(lockedFor("bilinmeyen", t), 0, `(c) ${i + 1}. tekil hata öncesi kilit yok`);
  recordFailure("bilinmeyen", t);
  assert.equal(lockedFor("bilinmeyen", t), 0, `(c) ${i + 1}. tekil hata kilit üretmez`);
}
console.log("PASS: kayan pencere (a, b, c)");

// callbackUrl: yalnız aynı kaynaklı göreli yol
for (const [input, want] of [
  ["/", "/"], ["/projeler?a=1", "/projeler?a=1"], [null, "/"], ["", "/"],
  ["//evil.example", "/"], ["/\\evil.example", "/"], ["https://evil.example", "/"], ["evil", "/"],
  ["/\t/evil.example", "/"], ["/\n/evil.example", "/"], ["/a\\b", "/"], ["javascript:alert(1)", "/"],
] as const) assert.equal(safeCallback(input), want, String(input));
console.log("PASS: safeCallback açık yönlendirmeyi engeller");

// İkinci katman: istek bağlamı/oturum yokken getCurrentUserId misafire düşmez, 401 hatası verir.
process.env.AUTH_SECRET = "test-secret-test-secret-test-secret";
(async () => {
  const { getCurrentUserId } = await import("../src/lib/auth-user");
  const { ApiError } = await import("../src/lib/api-utils");
  await assert.rejects(getCurrentUserId(), (e: unknown) => e instanceof ApiError && e.status === 401);
  console.log("PASS: getCurrentUserId oturumsuz 401 verir (local'e düşmez)");
  fs.rmSync(tmp, { recursive: true, force: true });
})();
