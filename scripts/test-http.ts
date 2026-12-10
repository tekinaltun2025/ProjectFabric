/**
 * Uçtan uca HTTP testi (G-02, G-03, G-06): uygulamayı derleyip 3100 portunda geçici bir
 * veritabanıyla başlatır, sahte LLM 3101'de çalışır. Gerçek veriye ve gerçek LLM'e dokunmaz.
 * Gereken: .devdata/ornek-gercek-veri.db (kopyası kullanılır).
 */
import { APP_PORT, APP_URL, LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { startFakeLlm } from "./fake-llm";
import { listApiRoutes } from "./route-scan";
import { mkTmp } from "./tmp";

const ROOT = path.join(__dirname, "..");
const BASE = APP_URL;
const FAKE = LLM_URL;
const PASSWORD = "http-test-parolasi-42";
const tmp = mkTmp("studio-http-");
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

  const llm = await startFakeLlm(LLM_PORT);
  server = spawn(node, [nextBin, "start", "-p", String(APP_PORT), "-H", "0.0.0.0"], {
    cwd: ROOT,
    env: { ...env, LLM_RETRY_BASE_MS: "50", NODE_ENV: "production", AUTH_SECRET: crypto.randomBytes(32).toString("base64"), LLM_BASE_URL: FAKE, LLM_API_KEY: "" },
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
  if (lan) assert.equal((await fetch(`http://${lan}:${APP_PORT}/api/projects`)).status, 401, "LAN adresinden de 401");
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

  // src/app/api ağacı taranır: her uç, her yöntemle oturumsuz 401 döner (yeni korumasız uç eklenirse test kırılır)
  {
    const routes = listApiRoutes();
    let n = 0;
    for (const route of routes) {
      for (const m of route.methods) {
        const res = await fetch(`${BASE}${route.url}`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "GET" || m === "DELETE" || m === "HEAD" ? undefined : "{}", redirect: "manual" });
        assert.equal(res.status, 401, `${m} ${route.url} (${route.file}) oturumsuz 401 olmalı, ${res.status} döndü`);
        n++;
      }
    }
    console.log(`PASS Q-01: src/app/api taraması: ${routes.length} route dosyası, ${n} yöntem oturumsuz 401`);
  }

  // proje yeniden adlandırma ve silme (HTTP)
  {
    const cr = await jpost("/api/projects", { title: "Adlandırılacak" }, cookie);
    assert.equal(cr.status, 201);
    const id = ((await cr.json()) as { project: { id: string } }).project.id;
    let pr = await jpost(`/api/projects/${id}`, { title: "Yeni Ad" }, cookie, {}, "PATCH");
    assert.equal(pr.status, 200);
    assert.equal(((await pr.json()) as { project: { title: string } }).project.title, "Yeni Ad");
    assert.equal((await jpost(`/api/projects/${id}`, {}, cookie, {}, "PATCH")).status, 400, "alan yok");
    assert.equal((await jpost(`/api/projects/${id}`, { title: "" }, cookie, {}, "PATCH")).status, 400, "boş başlık");
    assert.equal((await jpost(`/api/projects/${id}`, { title: "Ele geçti" }, cookie, { Origin: "https://baska.example" }, "PATCH")).status, 403);
    assert.equal((await fetch(`${BASE}/api/projects/${id}`, { method: "DELETE", headers: { cookie, Origin: "https://baska.example" } })).status, 403, "yabancı Origin silemez");
    assert.equal(((await (await fetch(`${BASE}/api/projects/${id}`, { headers: { cookie } })).json()) as { project: { title: string } }).project.title, "Yeni Ad", "reddedilen istekler veriyi değiştirmedi");
    assert.equal((await fetch(`${BASE}/api/projects/${id}`, { method: "DELETE", headers: { cookie } })).status, 200);
    assert.equal((await fetch(`${BASE}/api/projects/${id}`, { headers: { cookie } })).status, 404);
    assert.equal((await fetch(`${BASE}/api/projects/${id}`, { method: "DELETE", headers: { cookie } })).status, 404, "ikinci silme 404");
    assert.equal((await jpost(`/api/projects/${id}`, { title: "x" }, cookie, {}, "PATCH")).status, 404, "silinmiş projeyi adlandırma 404");
    console.log("PASS Q-01 (HTTP): proje yeniden adlandırma ve silme; boş alan 400, yabancı Origin 403, silinmiş proje 404");
  }

  // --- G-03 ---
  r = await jpost("/api/settings", { provider: "custom", baseUrl: FAKE, apiKey: "GIZLI-ANAHTAR-123", modelName: "fake-model", temperature: 0 }, cookie, {}, "PUT");
  assert.equal(r.status, 200);
  assert.ok(!(await r.text()).includes("GIZLI-ANAHTAR-123"), "kayıt yanıtında anahtar yok");
  r = await fetch(`${BASE}/api/settings`, { headers: { cookie } });
  assert.equal(r.status, 200);
  {
    const raw = await r.text();
    assert.ok(!raw.includes("GIZLI-ANAHTAR-123"), "GET /api/settings gerçek anahtarı döndürmemeli");
    const st = (JSON.parse(raw) as { settings: { hasApiKey: boolean; apiKeyMasked: string; apiKey?: string } }).settings;
    assert.equal(st.hasApiKey, true);
    assert.equal(st.apiKeyMasked, "GIZL••••-123", "anahtar maskeli");
    assert.ok(!("apiKey" in st), "yanıtta apiKey alanı yok");
  }
  llm.reset();
  // Anahtarsız, başka adrese test: sahte sunucuya HİÇ ulaşmamalı
  r = await jpost("/api/settings/test", { provider: "custom", baseUrl: `http://localhost:${LLM_PORT}`, apiKey: "", modelName: "fake-model", temperature: 0 }, cookie);
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /yeniden girin/);
  assert.equal(llm.requests.length, 0, "sahte sunucuya istek gitmemeli");
  r = await jpost("/api/settings", { provider: "custom", baseUrl: `http://localhost:${LLM_PORT}`, apiKey: "", modelName: "fake-model", temperature: 0 }, cookie, {}, "PUT");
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
  r = await jpost(`/api/projects/${pid}/draft/accept`, {}, cookie);
  assert.equal(r.status, 201);
  assert.equal(((await r.json()) as { version: { versionNumber: number } }).version.versionNumber, 1);
  r = await jpost(`/api/projects/${pid}/iterate`, { userInput: "üçüncü" }, cookie);
  assert.equal(r.status, 201);
  r = await jpost(`/api/projects/${pid}/draft/accept`, {}, cookie);
  assert.equal(((await r.json()) as { version: { versionNumber: number } }).version.versionNumber, 2);
  console.log("PASS G-06: eşzamanlı ikinci iterate HTTP 409 (hemen), sonrası taslak + kabul ile v2");

  // --- C-02/C-03/C-04/C-07: taslak, önizleme, silme koruması, geri dönüş, aşama (HTTP) ---
  const detail = async (id: string) => (await (await fetch(`${BASE}/api/projects/${id}`, { headers: { cookie } })).json()) as {
    project: { currentVersionNumber: number }; versions: { versionNumber: number; structure: { nodes: { id: string }[] } }[]; draft: null | { removals: { key: string }[]; diff: { counts: { added: number } }; structure: { nodes: unknown[] } };
  };
  const vcount = async (id: string) => (await detail(id)).versions.length;
  // oturumsuz yeni uçlar 401
  for (const [m, u] of [["POST", `/api/projects/${pid}/draft/accept`], ["DELETE", `/api/projects/${pid}/draft`], ["POST", `/api/projects/${pid}/revert`], ["GET", `/api/projects/${pid}/progress`]]) {
    assert.equal((await fetch(`${BASE}${u}`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "POST" ? "{}" : undefined })).status, 401, `${m} ${u} oturumsuz`);
  }
  // ekleme -> taslak görünür -> reddet -> sürüm sayısı değişmedi
  const n0 = await vcount(pid);
  r = await jpost(`/api/projects/${pid}/iterate`, { userInput: "reddedilecek" }, cookie);
  assert.equal(r.status, 201);
  let d = await detail(pid);
  assert.ok(d.draft, "taslak proje ayrıntısında görünür");
  assert.equal(d.draft!.diff.counts.added, 1);
  assert.equal(d.versions.length, n0, "taslak sürüm eklemez");
  r = await jpost(`/api/projects/${pid}/iterate`, { userInput: "ikinci taslak" }, cookie);
  assert.equal(r.status, 409);
  assert.match(((await r.json()) as { error: string }).error, /kabul edin ya da reddedin/);
  r = await jpost(`/api/projects/${pid}/revert`, { versionNumber: 1 }, cookie);
  assert.equal(r.status, 409, "taslak varken geri dönüş 409");
  r = await fetch(`${BASE}/api/projects/${pid}/draft`, { method: "DELETE", headers: { cookie } });
  assert.equal(r.status, 200);
  d = await detail(pid);
  assert.equal(d.draft, null);
  assert.equal(await vcount(pid), n0, "reddedilince sürüm sayısı değişmedi");
  console.log(`PASS C-03 (HTTP): ekleme -> taslak görünür -> reddet -> sürüm sayısı ${n0} (değişmedi)`);
  // ekleme -> kabul -> yeni sürüm
  await jpost(`/api/projects/${pid}/iterate`, { userInput: "kabul edilecek" }, cookie);
  r = await jpost(`/api/projects/${pid}/draft/accept`, { approvedRemovals: [] }, cookie);
  assert.equal(r.status, 201);
  assert.equal(((await r.json()) as { version: { versionNumber: number } }).version.versionNumber, n0 + 1);
  console.log(`PASS C-03 (HTTP): ekleme -> kabul -> v${n0 + 1}`);
  // modelin remove'u: onaysız kabul -> düğüm duruyor; onaylı -> gider
  llm.setScenario("ops-remove");
  await jpost(`/api/projects/${pid}/iterate`, { userInput: "sil" }, cookie);
  d = await detail(pid);
  assert.equal(d.draft!.removals.length, 1);
  const victimKey = d.draft!.removals[0].key;
  const victimId = victimKey.split(":")[1];
  r = await jpost(`/api/projects/${pid}/draft/accept`, { approvedRemovals: [] }, cookie);
  assert.equal(r.status, 201);
  d = await detail(pid);
  assert.ok(d.versions.at(-1)!.structure.nodes.some((n) => n.id === victimId), "onay verilmeden kabul: düğüm duruyor");
  await jpost(`/api/projects/${pid}/iterate`, { userInput: "yine sil" }, cookie);
  d = await detail(pid);
  const key2 = d.draft!.removals[0].key;
  r = await jpost(`/api/projects/${pid}/draft/accept`, { approvedRemovals: ["node:yok-boyle"] }, cookie);
  assert.equal(r.status, 400, "taslakta olmayan silme anahtarı reddedilir");
  r = await jpost(`/api/projects/${pid}/draft/accept`, { approvedRemovals: [key2] }, cookie);
  assert.equal(r.status, 201);
  d = await detail(pid);
  assert.ok(!d.versions.at(-1)!.structure.nodes.some((n) => n.id === key2.split(":")[1]), "onaylı silme uygulandı");
  console.log("PASS C-02 (HTTP): remove onaysız kabulde düğüm duruyor; onaylı kabulde gidiyor");
  llm.setScenario("valid");
  // sürüme dön
  const before = await vcount(pid);
  r = await jpost(`/api/projects/${pid}/revert`, { versionNumber: 1 }, cookie);
  assert.equal(r.status, 201);
  assert.equal(await vcount(pid), before + 1);
  d = await detail(pid);
  assert.deepEqual(d.versions.at(-1)!.structure, d.versions[0].structure);
  console.log("PASS C-04 (HTTP): v1'e dönüş -> yeni sürüm, yapı v1 ile aynı");
  // aşama bilgisi (C-07): yavaş iş sürerken /progress aşamayı verir
  llm.setScenario("valid", 1200);
  const slow2 = jpost(`/api/projects/${pid}/iterate`, { userInput: "aşama" }, cookie);
  await new Promise((res) => setTimeout(res, 400));
  const prog = (await (await fetch(`${BASE}/api/projects/${pid}/progress`, { headers: { cookie } })).json()) as { busy: boolean; stage?: string; elapsedMs?: number };
  assert.equal(prog.busy, true);
  assert.equal(prog.stage, "Model yanıtı bekleniyor");
  await slow2;
  assert.deepEqual(await (await fetch(`${BASE}/api/projects/${pid}/progress`, { headers: { cookie } })).json(), { busy: false });
  llm.setScenario("valid", 0);
  await fetch(`${BASE}/api/projects/${pid}/draft`, { method: "DELETE", headers: { cookie } });
  console.log("PASS C-07 (HTTP): iş sürerken /progress aşamayı verir, bitince busy=false");

  // --- U-01, U-04, G-05 (HTTP) ---
  for (const [m, u] of [["POST", `/api/projects/${pid}/edit`], ["GET", `/api/projects/${pid}/export`], ["POST", "/api/projects/import"]]) {
    assert.equal((await fetch(`${BASE}${u}`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "POST" ? "{}" : undefined })).status, 401, `${m} ${u} oturumsuz`);
  }
  d = await detail(pid);
  const aNode = d.versions.at(-1)!.structure.nodes.find((n) => n.id !== "root")!.id;
  const llmBefore = llm.requests.length;
  r = await jpost(`/api/projects/${pid}/edit`, { ops: [{ op: "update", kind: "node", id: aNode, changes: { status: "done" } }, { op: "add", kind: "node", item: { id: "elle-eklenen", parentId: aNode, type: "feature", title: "Elle", description: "", priority: "low", status: "planned" } }] }, cookie);
  assert.equal(r.status, 201);
  const ev = ((await r.json()) as { version: { versionNumber: number; userInput: string; diff: { modified: { nodes: string[] }; added: { nodes: string[] } } } }).version;
  assert.deepEqual(ev.diff.modified.nodes, [aNode]);
  assert.deepEqual(ev.diff.added.nodes, ["elle-eklenen"]);
  assert.equal(ev.userInput, "[Elle düzenleme] 1 düğüm değişti, 1 eklendi");
  assert.equal(llm.requests.length, llmBefore, "elle düzenleme sahte LLM'e istek göndermedi");
  r = await jpost(`/api/projects/${pid}/edit`, { ops: [{ op: "remove", kind: "node", id: "root" }] }, cookie);
  assert.equal(r.status, 400);
  r = await jpost(`/api/projects/${pid}/edit`, { ops: [{ op: "bozuk" }] }, cookie);
  assert.equal(r.status, 400);
  console.log("PASS U-01 (HTTP): edit -> yeni sürüm (durum 'değişti', düğüm eklendi), LLM isteği yok; kök silme ve bozuk işlem 400; oturumsuz 401");
  // fark promptu
  const lastNo = ev.versionNumber;
  r = await jpost(`/api/projects/${pid}/generate-prompt`, { format: "delta", fromVersion: 0 }, cookie);
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /en az iki sürüm gerekir/);
  llm.reset();
  r = await jpost(`/api/projects/${pid}/generate-prompt`, { format: "delta", fromVersion: lastNo - 1, toVersion: lastNo }, cookie);
  assert.equal(r.status, 201);
  const dp = ((await r.json()) as { prompt: { format: string; fromVersionNumber: number; versionNumber: number } }).prompt;
  assert.deepEqual([dp.format, dp.fromVersionNumber, dp.versionNumber], ["delta", lastNo - 1, lastNo]);
  assert.equal(llm.requests.length, 1);
  console.log(`PASS U-04 (HTTP): delta v${lastNo - 1} → v${lastNo}; fromVersion 0 anlaşılır 400`);
  // dışa aktar -> içe aktar -> kopya listede
  r = await fetch(`${BASE}/api/projects/${pid}/export`, { headers: { cookie } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-disposition") ?? "", /attachment/);
  const exported = await r.text();
  assert.ok(!exported.includes("GIZLI-ANAHTAR") && !exported.includes("api_key"), "dışa aktarımda anahtar yok");
  const nb = await vcount(pid);
  r = await fetch(`${BASE}/api/projects/import`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: exported });
  assert.equal(r.status, 201);
  const imp = ((await r.json()) as { project: { id: string; versions: number } }).project;
  assert.equal(imp.versions, nb);
  assert.match((imp as unknown as { title: string }).title, / \(içe aktarıldı\)$/, "içe aktarılan proje başlığı işaretlenir");
  assert.notEqual(imp.id, pid);
  assert.equal(await vcount(imp.id), nb);
  const copyList = ((await (await fetch(`${BASE}/api/projects`, { headers: { cookie } })).json()) as { projects: { id: string }[] }).projects;
  assert.ok(copyList.some((p) => p.id === imp.id) && copyList.some((p) => p.id === pid));
  r = await fetch(`${BASE}/api/projects/import`, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: "{\"bozuk\":1}" });
  assert.equal(r.status, 400);
  // boyut sınırı gövde okunurken uygulanır: Content-Length YOK (chunked), 20 MB aşılınca 413
  {
    const status = await new Promise<number>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: APP_PORT, path: "/api/projects/import", method: "POST", headers: { "Content-Type": "application/json", "Transfer-Encoding": "chunked", cookie } });
      req.on("response", (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      req.on("error", (e) => reject(e));
      const chunk = Buffer.alloc(1024 * 1024, 0x20);
      let sent = 0;
      const pump = () => {
        while (sent < 25) {
          sent++;
          if (!req.write(chunk)) return void req.once("drain", pump);
        }
        req.end();
      };
      pump();
      setTimeout(() => reject(new Error("zaman aşımı")), 20000).unref();
    });
    assert.equal(status, 413, "Content-Length vermeden sınırı aşan gövde 413 olmalı");
  }
  console.log(`PASS G-05 (HTTP): dışa aktar -> içe aktar: ${nb} sürümlü kopya listede; bozuk dosya 400`);
  llm.setScenario("valid", 0);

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
