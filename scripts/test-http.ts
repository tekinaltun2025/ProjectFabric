/**
 * Uçtan uca HTTP testi (G-02, G-03, G-06): uygulamayı derleyip 3100 portunda geçici bir
 * veritabanıyla başlatır, sahte LLM 3101'de çalışır. Gerçek veriye ve gerçek LLM'e dokunmaz.
 * Gereken: .devdata/ornek-gercek-veri.db (kopyası kullanılır).
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { startFakeLlm } from "./fake-llm";

const ROOT = path.join(__dirname, "..");
const BASE = "http://127.0.0.1:3100";
const FAKE = "http://127.0.0.1:3101";
const PASSWORD = "http-test-parolasi-42";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-http-"));
const dbPath = path.join(tmp, "http.db");
const node = process.execPath;
const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
let server: ChildProcess | null = null;
let serverLog = "";

/** Set-Cookie başlıklarını "ad=değer; ad=değer" biçimine çevirir (aynı ad varsa sonuncu geçerli). */
const cookieOf = (res: Response) => {
  const jar = new Map<string, string>();
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    jar.set(pair.slice(0, pair.indexOf("=")), pair);
  }
  return [...jar.values()].join("; ");
};

async function main() {
  // --- hazırlık ---
  const sample = path.join(ROOT, ".devdata", "ornek-gercek-veri.db");
  assert.ok(fs.existsSync(sample), ".devdata/ornek-gercek-veri.db yok");
  fs.copyFileSync(sample, dbPath);
  const env = { ...process.env, STUDIO_DB_PATH: dbPath };
  const sp = spawnSync(node, [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), path.join(__dirname, "set-password.ts")], {
    env: { ...env, AUTH_NEW_PASSWORD: PASSWORD }, encoding: "utf8",
  });
  assert.equal(sp.status, 0, sp.stderr);

  console.log("next build ...");
  const build = spawnSync(node, [nextBin, "build"], { cwd: ROOT, env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  assert.equal(build.status, 0, `build başarısız:\n${(build.stdout + build.stderr).slice(-2000)}`);

  const llm = await startFakeLlm(3101);
  server = spawn(node, [nextBin, "start", "-p", "3100", "-H", "0.0.0.0"], {
    cwd: ROOT,
    env: { ...env, NODE_ENV: "production", AUTH_SECRET: crypto.randomBytes(32).toString("base64"), LLM_BASE_URL: FAKE, LLM_API_KEY: "" },
  });
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${BASE}/giris`)).status === 200) break; } catch { /* henüz açılmadı */ }
    assert.ok(i < 60, `sunucu açılmadı:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }

  const jpost = (url: string, body: unknown, cookie: string, headers: Record<string, string> = {}, method = "POST") =>
    fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", cookie, ...headers }, body: JSON.stringify(body), redirect: "manual" });

  async function login(password: string): Promise<{ res: Response; location: string; cookie: string }> {
    const c = await fetch(`${BASE}/api/auth/csrf`);
    const { csrfToken } = (await c.json()) as { csrfToken: string };
    const jar = cookieOf(c);
    const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1", cookie: jar },
      body: new URLSearchParams({ csrfToken, password }).toString(),
    });
    // istemci kitaplığının kullandığı yol: yönlendirme adresi JSON içinde döner
    const location = ((await res.json().catch(() => ({}))) as { url?: string }).url ?? "";
    return { res, location, cookie: [jar, cookieOf(res)].filter(Boolean).join("; ") };
  }

  // --- G-02: oturumsuz erişim ---
  let r = await fetch(`${BASE}/api/projects`);
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { error: "Oturum gerekli." });
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
  if (lan) assert.equal((await fetch(`http://${lan}:3100/api/projects`)).status, 401, "LAN adresinden de 401");
  for (const [m, u] of [["GET", "/api/settings"], ["GET", "/api/projects/x"], ["POST", "/api/projects/x/iterate"], ["PUT", "/api/settings"], ["DELETE", "/api/projects/x"]]) {
    assert.equal((await fetch(`${BASE}${u}`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "GET" || m === "DELETE" ? undefined : "{}" })).status, 401, `${m} ${u}`);
  }
  r = await fetch(`${BASE}/api/projects`, { headers: { "x-middleware-subrequest": "middleware:middleware:middleware:middleware:middleware" } });
  assert.equal(r.status, 401, "x-middleware-subrequest ile atlatılamaz");
  r = await fetch(`${BASE}/`, { redirect: "manual" });
  assert.equal(r.status, 307);
  assert.equal(r.headers.get("location"), `${BASE}/giris?callbackUrl=%2F`);
  assert.equal((await fetch(`${BASE}/giris`)).status, 200);
  assert.equal((await fetch(`${BASE}/api/auth/config`)).status, 200);
  console.log(`PASS G-02: oturumsuz istek 401 (127.0.0.1${lan ? ` ve ${lan}` : ""}), sayfa /giris'e yönlenir`);

  // --- G-02: giriş ---
  const bad = await login("yanlis-parola-1");
  assert.match(bad.location, /error=CredentialsSignin/);
  assert.ok(!/session-token/.test(bad.res.headers.getSetCookie().join(";")), "yanlış parolada oturum çerezi yok");
  const good = await login(PASSWORD);
  const sessionCookie = good.res.headers.getSetCookie().find((c) => /session-token=/.test(c));
  assert.ok(sessionCookie, "doğru parolada oturum çerezi gelmeli");
  assert.match(sessionCookie!, /HttpOnly/i);
  assert.match(sessionCookie!, /SameSite=Lax/i);
  const cookie = good.cookie;
  r = await fetch(`${BASE}/api/projects`, { headers: { cookie } });
  assert.equal(r.status, 200);
  const list = ((await r.json()) as { projects: { title: string }[] }).projects;
  assert.equal(list.length, 3, "örnek veride 3 proje görünmeli");
  console.log("PASS G-02: yanlış parola reddedildi; doğru parola → çerez (HttpOnly, SameSite=Lax) → /api/projects 200,", list.map((p) => p.title).join(", "));
  assert.equal((await fetch(`${BASE}/`, { headers: { cookie } })).status, 200);
  const sess = await (await fetch(`${BASE}/api/auth/session`, { headers: { cookie } })).json();
  assert.equal((sess as { user: { id: string } }).user.id, "local");

  // Parola ve özeti hiçbir yanıtta yok
  for (const u of ["/api/projects", "/api/settings", "/api/auth/session", "/api/auth/config", "/giris"]) {
    const body = await (await fetch(`${BASE}${u}`, { headers: { cookie } })).text();
    assert.ok(!body.includes(PASSWORD) && !body.includes("scrypt$"), `${u} yanıtında parola/özet var`);
  }

  // --- G-03 ---
  r = await jpost("/api/settings", { provider: "custom", baseUrl: FAKE, apiKey: "GIZLI-ANAHTAR-123", modelName: "fake-model", temperature: 0 }, cookie, {}, "PUT");
  assert.equal(r.status, 200);
  assert.ok(!(await r.text()).includes("GIZLI-ANAHTAR-123"), "kayıt yanıtında anahtar yok");
  llm.reset();
  // Anahtarsız, başka adrese test: sahte sunucuya HİÇ ulaşmamalı
  r = await jpost("/api/settings/test", { provider: "custom", baseUrl: "http://localhost:3101", apiKey: "", modelName: "fake-model", temperature: 0 }, cookie);
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /yeniden girin/);
  assert.equal(llm.requests.length, 0, "sahte sunucuya istek gitmemeli");
  r = await jpost("/api/settings", { provider: "custom", baseUrl: "http://localhost:3101", apiKey: "", modelName: "fake-model", temperature: 0 }, cookie, {}, "PUT");
  assert.equal(r.status, 400);
  assert.equal(llm.requests.length, 0);
  // Kayıtlı adrese test (gövdesiz ve aynı adresli): çalışır, kayıtlı anahtar gider
  r = await fetch(`${BASE}/api/settings/test`, { method: "POST", headers: { cookie } });
  assert.equal(r.status, 200);
  assert.equal(llm.requests.at(-1)?.authorization, "Bearer GIZLI-ANAHTAR-123");
  r = await jpost("/api/settings/test", { provider: "custom", baseUrl: `${FAKE}/`, apiKey: "", modelName: "fake-model", temperature: 0 }, cookie);
  assert.equal(r.status, 200, "aynı adres + boş anahtar: 'Bağlantıyı Test Et' çalışır");
  assert.equal(llm.requests.at(-1)?.authorization, "Bearer GIZLI-ANAHTAR-123");
  r = await jpost("/api/settings/test", { provider: "custom", baseUrl: FAKE, apiKey: "YENI-ANAHTAR", modelName: "fake-model", temperature: 0 }, cookie);
  assert.equal(r.status, 200);
  assert.equal(llm.requests.at(-1)?.authorization, "Bearer YENI-ANAHTAR");
  r = await jpost("/api/settings", { provider: "custom", baseUrl: FAKE, apiKey: "", modelName: "fake-model-2", temperature: 0 }, cookie, {}, "PUT");
  assert.equal(r.status, 200, "kaydet çalışır");
  console.log("PASS G-03: anahtarsız farklı adres sahte sunucuya ulaşmadı (400); test ve kaydet çalışıyor");
  // Origin / Content-Type
  r = await jpost("/api/projects", { title: "x" }, cookie, { Origin: "https://baska.example" });
  assert.equal(r.status, 403);
  r = await fetch(`${BASE}/api/settings/test`, { method: "POST", headers: { cookie, Origin: "https://baska.example", "Content-Type": "text/plain" }, body: "{}" });
  assert.equal(r.status, 403);
  r = await fetch(`${BASE}/api/projects`, { method: "POST", headers: { cookie, "Content-Type": "text/plain" }, body: '{"title":"x"}' });
  assert.equal(r.status, 415);
  r = await jpost("/api/projects", { title: "Origin-tamam" }, cookie, { Origin: BASE });
  assert.equal(r.status, 201);
  const created = ((await r.json()) as { project: { id: string } }).project.id;
  r = await fetch(`${BASE}/api/projects/${created}`, { method: "DELETE", headers: { cookie, Origin: "https://baska.example" } });
  assert.equal(r.status, 403, "gövdesiz DELETE de Origin denetler");
  r = await fetch(`${BASE}/api/projects/${created}`, { method: "DELETE", headers: { cookie, Origin: BASE } });
  assert.equal(r.status, 200);
  console.log("PASS G-03: yabancı Origin 403, text/plain 415, aynı Origin çalışır");

  // --- Çıkış: oturum çerezi silinir, /api/projects yeniden 401 ---
  const again = await login(PASSWORD);
  const out = await fetch(`${BASE}/api/auth/csrf`, { headers: { cookie: again.cookie } });
  const { csrfToken: outCsrf } = (await out.json()) as { csrfToken: string };
  const so = await fetch(`${BASE}/api/auth/signout`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1", cookie: [again.cookie, cookieOf(out)].join("; ") },
    body: new URLSearchParams({ csrfToken: outCsrf }).toString(),
    redirect: "manual",
  });
  assert.ok(so.status < 400, `signout ${so.status}`);
  assert.equal((await fetch(`${BASE}/api/projects`, { headers: { cookie: cookieOf(so) } })).status, 401, "çıkıştan sonra 401");
  console.log("PASS: çıkış isteği sonrası /api/projects yeniden 401");

  // --- G-02: deneme sınırı ---
  for (let i = 1; i <= 5; i++) {
    const t = await login(`yanlis-parola-${i}`);
    assert.match(t.location, /code=credentials/, `${i}. hatalı deneme normal reddedilmeli`);
  }
  const blocked = await login(PASSWORD); // DOĞRU parola bile bekleme sürerken reddedilir
  assert.match(blocked.location, /code=rate_limited/, "6. denemede bekleme uygulanmalı");
  assert.ok(!blocked.res.headers.getSetCookie().some((c) => /session-token=[^;]+/.test(c)));
  console.log("PASS G-02: 5 hatadan sonra 6. deneme (doğru parolayla bile) rate_limited");

  // Oturum çerezi hâlâ geçerli; kayıtlı veriye dokunulmadı
  const check = new Database(dbPath, { readonly: true });
  const owners = check.prepare("SELECT user_id, COUNT(*) c FROM projects GROUP BY user_id").all();
  check.close();
  assert.ok(owners.some((o: any) => o.user_id === "local" && o.c === 3) && owners.length === 1, "projects.user_id değişmemeli");
  console.log("PASS G-02: projects.user_id değerleri değişmedi");

  // --- G-06: proje başına tek üretim isteği (HTTP) ---
  r = await jpost("/api/projects", { title: "Kilit testi" }, cookie);
  const pid = ((await r.json()) as { project: { id: string } }).project.id;
  llm.setScenario("valid", 900);
  const slow = jpost(`/api/projects/${pid}/iterate`, { userInput: "birinci" }, cookie);
  await new Promise((res) => setTimeout(res, 200));
  const t0 = Date.now();
  const second = await jpost(`/api/projects/${pid}/iterate`, { userInput: "ikinci" }, cookie);
  assert.equal(second.status, 409);
  assert.ok(Date.now() - t0 < 500, "409 hemen dönmeli");
  assert.equal((await slow).status, 201);
  llm.setScenario("valid", 0);
  r = await jpost(`/api/projects/${pid}/iterate`, { userInput: "üçüncü" }, cookie);
  assert.equal(r.status, 201);
  assert.equal(((await r.json()) as { version: { versionNumber: number } }).version.versionNumber, 2);
  console.log("PASS G-06: eşzamanlı ikinci iterate HTTP 409 (hemen), sonrası 201");

  // --- G-04: SIGTERM'de WAL checkpoint ---
  const wal = `${dbPath}-wal`;
  const walBefore = fs.existsSync(wal) ? fs.statSync(wal).size : 0;
  assert.ok(walBefore > 0, "sınama anlamlı olsun: SIGTERM öncesi WAL dolu olmalı");
  server!.kill("SIGTERM");
  await new Promise((r) => server!.once("exit", r));
  server = null;
  assert.ok(!fs.existsSync(wal) || fs.statSync(wal).size === 0, "SIGTERM sonrası WAL boş olmalı");
  console.log(`PASS G-04: SIGTERM öncesi WAL ${walBefore} bayt, sonrası boş/yok`);
  await llm.close();
}

main()
  .catch((e) => {
    console.error(e);
    if (serverLog) console.error("--- sunucu logu ---\n" + serverLog.slice(-1500));
    process.exitCode = 1;
  })
  .finally(() => {
    if (server) server.kill("SIGKILL");
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode ?? 0), 200);
  });
