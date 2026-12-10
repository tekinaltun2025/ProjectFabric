/** G-03 birim testleri: guardWrite (Origin + Content-Type) ve kayıtlı anahtarın adres değişince kullanılmaması. */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = tmpDbFile("studio-test-guard");

import { ApiError, guardWrite, readJson } from "../src/lib/api-utils";
import { getSettings, saveSettings, mergeStoredKey } from "../src/lib/settings";
import { tmpDbFile } from "./tmp";

const req = (headers: Record<string, string>, body?: string) =>
  new Request("http://localhost:3000/api/x", { method: "POST", headers: { host: "localhost:3000", ...(body ? { "content-length": String(body.length) } : {}), ...headers }, body });
const status = (fn: () => unknown) => {
  try { fn(); return 0; } catch (e) { return e instanceof ApiError ? e.status : -1; }
};

(async () => {
  // Origin
  assert.equal(status(() => guardWrite(req({ "content-type": "application/json" }, "{}"))), 0, "Origin yoksa geçer (curl)");
  assert.equal(status(() => guardWrite(req({ origin: "http://localhost:3000", "content-type": "application/json" }, "{}"))), 0);
  assert.equal(status(() => guardWrite(req({ origin: "https://baska.example", "content-type": "application/json" }, "{}"))), 403);
  assert.equal(status(() => guardWrite(req({ origin: "null", "content-type": "application/json" }, "{}"))), 403);
  assert.equal(status(() => guardWrite(req({ origin: "http://localhost:3001", "content-type": "application/json" }, "{}"))), 403, "port farklıysa 403");
  // Content-Type
  assert.equal(status(() => guardWrite(req({ "content-type": "text/plain" }, "{}"))), 415);
  assert.equal(status(() => guardWrite(req({ "content-type": "application/x-www-form-urlencoded" }, "a=1"))), 415);
  assert.equal(status(() => guardWrite(req({ "content-type": "application/json; charset=utf-8" }, "{}"))), 0);
  assert.equal(status(() => guardWrite(req({}))), 0, "gövdesiz istek Content-Type istemez");
  await assert.rejects(readJson(req({ "content-type": "text/plain" }, "{}")), (e: unknown) => e instanceof ApiError && e.status === 415);
  assert.deepEqual(await readJson(req({ "content-type": "application/json" }, '{"a":1}')), { a: 1 });
  console.log("PASS: guardWrite / readJson");

  // Anahtar yalnız kayıtlı adrese gider
  const base = { provider: "custom" as const, modelName: "m", temperature: 0.3 };
  saveSettings("u1", { ...base, baseUrl: "http://127.0.0.1:3101", apiKey: "GIZLI-ANAHTAR-123" });
  assert.equal(getSettings("u1").apiKey, "GIZLI-ANAHTAR-123");
  const stored = getSettings("u1");
  assert.equal(mergeStoredKey(stored, { ...base, baseUrl: "http://127.0.0.1:3101/", apiKey: "" }), "GIZLI-ANAHTAR-123", "aynı adres (sondaki / farkı) anahtarı korur");
  assert.throws(() => mergeStoredKey(stored, { ...base, baseUrl: "http://evil.example/v1", apiKey: "" }), (e: unknown) => e instanceof ApiError && e.status === 400 && /yeniden girin/.test(e.message));
  assert.equal(mergeStoredKey(stored, { ...base, baseUrl: "http://evil.example/v1", apiKey: "YENI" }), "YENI", "gövdedeki anahtar kullanılır");
  // Kayıt ucu: adres değişip anahtar boşsa reddedilir, kayıtlı satır değişmez
  assert.throws(() => saveSettings("u1", { ...base, baseUrl: "http://evil.example/v1", apiKey: "" }), /yeniden girin/);
  assert.equal(getSettings("u1").baseUrl, "http://127.0.0.1:3101");
  assert.equal(getSettings("u1").apiKey, "GIZLI-ANAHTAR-123");
  // Aynı adres + boş anahtar: model değişir, anahtar korunur
  saveSettings("u1", { ...base, modelName: "m2", baseUrl: "http://127.0.0.1:3101", apiKey: "" });
  assert.equal(getSettings("u1").apiKey, "GIZLI-ANAHTAR-123");
  assert.equal(getSettings("u1").modelName, "m2");
  // Adres + yeni anahtar birlikte: kabul
  saveSettings("u1", { ...base, baseUrl: "http://yeni.example/v1", apiKey: "K2" });
  assert.equal(getSettings("u1").apiKey, "K2");
  console.log("PASS: kayıtlı anahtar adres değişince kullanılmaz");
})();
