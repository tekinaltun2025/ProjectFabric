/**
 * Faz 5 uçtan uca HTTP testi: uygulama 3100'de, ÖRNEK GERÇEK VERİ KOPYASI üzerinde (eski sürümlerde `acceptance` yok);
 * sahte LLM 3101'de, sahte ajan "Özel komut" olarak. Oturumsuz 401, guardWrite, test komutu/sonuç dosyası ayarı,
 * ajan -> otomatik test -> Kabul et -> verified, elle liste, bozuldu, dışa/içe aktarma. Gerçek ajan ÇALIŞTIRILMAZ.
 */
import { APP_PORT, APP_URL, LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startFakeLlm } from "./fake-llm";
import { mkTmp } from "./tmp";

const ROOT = path.join(__dirname, "..");
const BASE = APP_URL;
const PASSWORD = "tests-http-parolasi-42";
const tmp = mkTmp("studio-tests-http-");
const dbPath = path.join(tmp, "http.db");
const runsDir = path.join(tmp, "runs");
const AGENT = path.join(__dirname, "fake-agent.mjs");
const node = process.execPath;
const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
let server: ChildProcess | null = null;
let serverLog = "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 30000, label = "koşul") => {
  const t0 = Date.now();
  while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error(`zaman aşımı: ${label}`); await sleep(100); }
};
const cookieOf = (res: Response) => {
  const jar = new Map<string, string>();
  for (const c of res.headers.getSetCookie()) { const [pair] = c.split(";"); jar.set(pair.slice(0, pair.indexOf("=")), pair); }
  return [...jar.values()].join("; ");
};
function newestMtime(dir: string): number {
  let m = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    m = Math.max(m, e.isDirectory() ? newestMtime(p) : fs.statSync(p).mtimeMs);
  }
  return m;
}
async function startServer(secret: string) {
  server = spawn(node, [nextBin, "start", "-p", String(APP_PORT), "-H", "0.0.0.0"], {
    cwd: ROOT,
    env: { ...process.env, STUDIO_DB_PATH: dbPath, STUDIO_RUNS_DIR: runsDir, STUDIO_KILL_GRACE_MS: "400", NODE_ENV: "production", AUTH_SECRET: secret, LLM_BASE_URL: LLM_URL, LLM_API_KEY: "SIR-LLM-ANAHTARI" },
  });
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${BASE}/giris`)).status === 200) break; } catch { /* henüz açılmadı */ }
    assert.ok(i < 60, `sunucu açılmadı:\n${serverLog}`);
    await sleep(500);
  }
}

async function main() {
  const sample = path.join(ROOT, ".devdata", "ornek-gercek-veri.db");
  assert.ok(fs.existsSync(sample), ".devdata/ornek-gercek-veri.db yok");
  fs.copyFileSync(sample, dbPath);
  for (const ext of ["-wal", "-shm"]) if (fs.existsSync(sample + ext)) fs.copyFileSync(sample + ext, dbPath + ext);
  const sp = spawnSync(node, [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), path.join(__dirname, "set-password.ts")], { env: { ...process.env, STUDIO_DB_PATH: dbPath, AUTH_NEW_PASSWORD: PASSWORD }, encoding: "utf8" });
  assert.equal(sp.status, 0, sp.stderr);

  const buildId = path.join(ROOT, ".next", "BUILD_ID");
  const srcNewest = Math.max(newestMtime(path.join(ROOT, "src")), fs.statSync(path.join(ROOT, "package.json")).mtimeMs, fs.statSync(path.join(ROOT, "next.config.ts")).mtimeMs);
  if (!fs.existsSync(buildId) || fs.statSync(buildId).mtimeMs < srcNewest) {
    console.log("next build ...");
    const build = spawnSync(node, [nextBin, "build"], { cwd: ROOT, env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
    assert.equal(build.status, 0, `build başarısız:\n${(build.stdout + build.stderr).slice(-2000)}`);
  } else console.log("derleme güncel, yeniden derlenmedi");

  const llm = await startFakeLlm(LLM_PORT);
  const secret = crypto.randomBytes(32).toString("base64");
  await startServer(secret);
  try {
    async function login(): Promise<string> {
      const c = await fetch(`${BASE}/api/auth/csrf`);
      const { csrfToken } = (await c.json()) as { csrfToken: string };
      const jar = cookieOf(c);
      const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
        method: "POST", redirect: "manual",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1", cookie: jar },
        body: new URLSearchParams({ csrfToken, password: PASSWORD }).toString(),
      });
      return [jar, cookieOf(res)].filter(Boolean).join("; ");
    }

    // --- oturumsuz: yeni uçlar 401 ---
    const PID = "x";
    const endpoints: [string, string][] = [
      ["GET", `/api/projects/${PID}/tests`], ["POST", `/api/projects/${PID}/tests`], ["GET", `/api/projects/${PID}/tests/t1/stream`], ["POST", `/api/projects/${PID}/tests/t1/stop`],
      ["GET", `/api/projects/${PID}/manual-checks`], ["PATCH", `/api/projects/${PID}/manual-checks/c1`],
      ["POST", `/api/projects/${PID}/runs/r1/accept`], ["PUT", `/api/projects/${PID}/workspace`], ["POST", `/api/projects/${PID}/edit`],
    ];
    for (const [m, u] of endpoints) {
      const r = await fetch(`${BASE}${u}`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "GET" ? undefined : "{}" });
      assert.equal(r.status, 401, `${m} ${u} oturumsuz 401 olmalı`);
    }
    console.log(`PASS (güvenlik): oturumsuz ${endpoints.length} yeni/değişen uç 401`);

    const cookie = await login();
    const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
      fetch(`${BASE}${url}`, { method, headers: { cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const j = async <T = any>(r: Response): Promise<T> => (await r.json()) as T;

    // --- eski veri kopyası: 3 proje, 31 sürüm, acceptance olmayan sürümler hatasız ---
    let r = await call("GET", "/api/projects");
    const list = (await j<{ projects: { id: string; title: string; testsFailing: boolean }[] }>(r)).projects;
    assert.equal(list.length, 3);
    assert.ok(list.every((p) => p.testsFailing === false));
    let total = 0;
    for (const p of list) {
      const d = await j<{ versions: { structure: { nodes: { acceptance?: string[] }[] } }[]; testHealth: any }>(await call("GET", `/api/projects/${p.id}`));
      total += d.versions.length;
      assert.ok(d.versions.every((v) => v.structure.nodes.every((n) => n.acceptance === undefined)), "eski sürümlerde alan yok (yeniden yazılmadı)");
      assert.deepEqual(d.testHealth, { lastRun: null, failing: false, nodeLevel: false, brokenNodeIds: [] });
    }
    assert.equal(total, 31);
    console.log("PASS (eski veri): örnek kopya ile uygulama açıldı, 3 proje ve 31 sürüm okundu; acceptance alanı olmayan sürümler hatasız");

    // --- proje, plan (ölçütlü düğümler) ---
    assert.equal((await call("PUT", "/api/settings", { provider: "custom", baseUrl: LLM_URL, apiKey: "k", modelName: "fake-model", temperature: 0 })).status, 200);
    r = await call("POST", "/api/projects", { title: "Test HTTP" });
    const pid = (await j<{ project: { id: string } }>(r)).project.id;
    assert.equal((await call("POST", `/api/projects/${pid}/iterate`, { userInput: "bir" })).status, 201);
    assert.equal((await call("POST", `/api/projects/${pid}/draft/accept`, {})).status, 201);
    const nodeAcc = (id: string, type = "feature", parentId = "root") => ({ id, parentId, type, title: `Düğüm ${id}`, description: "", priority: "medium", status: "planned", acceptance: [`${id} için geçerli girdi beklenen sonucu verir`, `${id} için boş girdi hata verir`] });
    r = await call("POST", `/api/projects/${pid}/edit`, { ops: [{ op: "add", kind: "node", item: nodeAcc("ozl-a") }, { op: "add", kind: "node", item: nodeAcc("scr-a", "screen") }] });
    assert.equal(r.status, 201);
    const v = (await j<{ version: { structure: { nodes: any[] } } }>(r)).version;
    assert.deepEqual(v.structure.nodes.find((n) => n.id === "ozl-a").acceptance.length, 2);
    // verified elle verilemez
    r = await call("POST", `/api/projects/${pid}/edit`, { ops: [{ op: "update", kind: "node", id: "ozl-a", changes: { status: "verified" } }] });
    assert.equal(r.status, 400);
    assert.match((await j<{ error: string }>(r)).error, /elle seçilemez/);
    // yazma uçlarında guardWrite
    for (const [m, u] of [["POST", `/api/projects/${pid}/tests`], ["PATCH", `/api/projects/${pid}/manual-checks/c1`], ["POST", `/api/projects/${pid}/tests/t1/stop`], ["POST", `/api/projects/${pid}/runs/r1/accept`]] as const) {
      let x = await call(m, u, {}, { Origin: "https://baska.example" });
      assert.equal(x.status, 403, `${m} ${u} yabancı Origin 403`);
      x = await fetch(`${BASE}${u}`, { method: m, headers: { cookie, "Content-Type": "text/plain" }, body: "{}" });
      assert.equal(x.status, 415, `${m} ${u} text/plain 415`);
    }
    console.log("PASS T-04/(güvenlik): verified HTTP ile atanamaz (400); yeni yazma uçlarında yabancı Origin 403, text/plain 415");

    // --- çalışma klasörü, test komutu ayarı ---
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(repo);
    git(repo, "init", "-q");
    fs.writeFileSync(path.join(repo, ".gitignore"), "junit.xml\n*.flag\n");
    fs.writeFileSync(path.join(repo, "README.md"), "# r\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "ilk");
    const repoReal = fs.realpathSync(repo);
    r = await call("PUT", `/api/projects/${pid}/workspace`, { path: repoReal, testCommand: "node 'kapanmamış" });
    assert.equal(r.status, 400);
    r = await call("PUT", `/api/projects/${pid}/workspace`, { path: repoReal, testCommand: "node test.mjs", testResultFile: "../x.xml" });
    assert.equal(r.status, 400);
    r = await call("PUT", `/api/projects/${pid}/workspace`, { path: repoReal, testCommand: "node test.mjs", testResultFile: "junit.xml" });
    assert.equal(r.status, 200);
    const w = (await j<{ workspace: { testCommand: string; testResultFile: string } }>(r)).workspace;
    assert.deepEqual([w.testCommand, w.testResultFile], ["node test.mjs", "junit.xml"]);
    r = await call("POST", `/api/projects/${pid}/tests`, {}); // henüz çalıştırma yok: bağımsız test (test.mjs yok -> kalır)
    assert.equal(r.status, 201);
    const t0 = (await j<{ test: { id: string; status: string } }>(r)).test;
    await waitFor(async () => (await j<{ tests: { id: string; status: string }[] }>(await call("GET", `/api/projects/${pid}/tests`))).tests.find((t) => t.id === t0.id)!.status !== "running", 20000, "bağımsız test");
    let tl = await j<{ tests: any[]; health: any }>(await call("GET", `/api/projects/${pid}/tests`));
    assert.equal(tl.tests[0].status, "failed", "test.mjs yok -> node 1 döner -> kaldı");
    assert.equal(tl.health.failing, true);
    assert.equal((await j<{ projects: any[] }>(await call("GET", "/api/projects"))).projects.find((p) => p.id === pid).testsFailing, true);
    // SSE: test çıktısı
    const sse = await call("GET", `/api/projects/${pid}/tests/${t0.id}/stream`);
    assert.equal(sse.headers.get("content-type")?.startsWith("text/event-stream"), true);
    const text = await sse.text();
    assert.match(text, /event: status/);
    assert.match(text, /event: end/);
    assert.match(text, /Cannot find module|test\.mjs/);
    console.log("PASS T-03: test komutu ve sonuç dosyası ayarı doğrulanır; bağımsız test çalıştı (çıkış 1 = kaldı), SSE akışı, dashboard 'testler kalıyor'");

    // --- ajan -> otomatik test -> kabul ---
    const useAgent = async (args: string, extra: Record<string, unknown> = {}) =>
      assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: node, customArgs: `${AGENT} ${args}`, memoryLimitEnabled: false, timeoutSeconds: 60, testTimeoutSeconds: 30, ...extra })).status, 200);
    await useAgent("--mode tw-pass --manual");
    r = await call("POST", `/api/projects/${pid}/runs`);
    assert.equal(r.status, 201);
    const run = (await j<{ run: { id: string } }>(r)).run;
    r = await call("POST", `/api/projects/${pid}/tests`, {});
    assert.equal(r.status, 409, "çalışırken ikinci test 409");
    const idle = async () => waitFor(async () => (await j<any>(await call("GET", `/api/projects/${pid}/runs`))).activeRunId === null, 40000, "zincir bitmedi");
    await idle();
    const runs = (await j<{ runs: any[]; activeTestRunId: string | null }>(await call("GET", `/api/projects/${pid}/runs`)));
    const rd = runs.runs.find((x) => x.id === run.id);
    assert.equal(rd.status, "done");
    assert.equal(rd.latestTest.status, "passed");
    assert.equal(rd.latestTest.exitCode, 0);
    assert.equal(rd.latestTest.junit.failed, 0);
    // kabul: manuel maddeler açık -> verified olamaz, done
    r = await call("GET", `/api/projects/${pid}/manual-checks?versionId=${rd.toVersionId}`);
    assert.equal(r.status, 200);
    const checks = (await j<{ checks: { id: string; nodeId: string; checked: boolean; text: string }[] }>(r)).checks;
    assert.ok(checks.length >= 3, JSON.stringify(checks));
    for (const c of checks.filter((x) => x.nodeId === "scr-a")) {
      r = await call("PATCH", `/api/projects/${pid}/manual-checks/${c.id}`, { checked: true });
      assert.equal(r.status, 200);
      assert.equal((await j<{ check: { checked: boolean } }>(r)).check.checked, true);
    }
    assert.equal((await call("PATCH", `/api/projects/${pid}/manual-checks/yok`, { checked: true })).status, 404);
    assert.equal((await call("PATCH", `/api/projects/${pid}/manual-checks/${checks[0].id}`, { checked: "evet" })).status, 400);
    r = await call("POST", `/api/projects/${pid}/runs/${run.id}/accept`, { nodeIds: ["ozl-a", "scr-a"] });
    assert.equal(r.status, 200);
    const acc = await j<{ mode: string; downgraded: { nodeId: string }[]; version: { structure: { nodes: { id: string; status: string }[] } } }>(r);
    assert.equal(acc.mode, "verified");
    // ajanın bildirdiği manual madde yalnız ozl-a'ya bağlı (ilk düğüm); onu işaretlemedik -> ozl-a downgrade olabilir
    const st = Object.fromEntries(acc.version.structure.nodes.map((n) => [n.id, n.status]));
    assert.equal(st["scr-a"], "verified");
    assert.ok(st["ozl-a"] === "verified" || acc.downgraded.some((d) => d.nodeId === "ozl-a"));
    const detail = await j<{ testHealth: any }>(await call("GET", `/api/projects/${pid}`));
    assert.equal(detail.testHealth.failing, false);
    console.log("PASS T-03/T-04/T-08: HTTP ile ajan -> otomatik test (geçti) -> elle liste işaretle -> Kabul et -> düğüm verified; çalışırken ikinci test 409");

    // --- bozuldu: testi boz, bağımsız çalıştır ---
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "kabul");
    fs.writeFileSync(path.join(repo, "broken.flag"), "scr-a");
    r = await call("POST", `/api/projects/${pid}/tests`, {});
    assert.equal(r.status, 201);
    await idle();
    await waitFor(async () => (await j<{ tests: any[] }>(await call("GET", `/api/projects/${pid}/tests`))).tests[0].status !== "running", 20000, "test");
    const h = (await j<{ health: any }>(await call("GET", `/api/projects/${pid}/tests`))).health;
    assert.equal(h.failing, true);
    assert.equal(h.nodeLevel, true);
    const vers = (await j<{ versions: any[]; testHealth: any }>(await call("GET", `/api/projects/${pid}`)));
    assert.deepEqual(vers.testHealth.brokenNodeIds, ["scr-a"], "doğrulanmış düğüm bozuldu");
    assert.ok(vers.versions.at(-1).structure.nodes.filter((n: any) => n.status === "verified").length >= 1, "yapı değişmedi: düğüm hâlâ verified");
    console.log("PASS T-06: testi bozulan doğrulanmış düğüm HTTP detayında 'brokenNodeIds'te; yapıdaki durum değişmedi");

    // --- dışa/içe aktarma: ölçütler taşınır ---
    r = await call("GET", `/api/projects/${pid}/export`);
    assert.equal(r.status, 200);
    const exp = await r.text();
    assert.ok(exp.includes("geçerli girdi beklenen sonucu verir"));
    r = await fetch(`${BASE}/api/projects/import`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: exp });
    assert.equal(r.status, 201);
    const imp = (await j<{ project: { id: string } }>(r)).project;
    const iv = (await j<{ versions: { structure: { nodes: { id: string; acceptance?: string[] }[] } }[] }>(await call("GET", `/api/projects/${imp.id}`))).versions.at(-1)!;
    assert.equal(iv.structure.nodes.find((n) => n.id === "ozl-a")!.acceptance!.length, 2);
    console.log("PASS T-01: dışa/içe aktarma kabul ölçütlerini taşır");

    // sır sızıntısı
    assert.ok(!serverLog.includes("SIR-LLM-ANAHTARI"));
  } finally {
    if (server) { server.kill("SIGTERM"); await sleep(500); }
    await llm.close();
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => {
    try { execFileSync("sh", ["-c", `kill $(lsof -ti:${APP_PORT}) 2>/dev/null || true`]); } catch { /* yok */ }
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode ?? 0), 200);
  });
