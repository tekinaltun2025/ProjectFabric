/**
 * Kapanış testi: SIGTERM / SIGINT ile sunucu en geç 5 sn içinde çıkar (açık SSE akışı olsa bile),
 * çalışan ajanın süreç grubu ölür, -wal dosyası boşalır, yeniden açılışta kayıt "yarıda kesildi" olur.
 * Uygulama 3100'de geçici veritabanıyla, sahte LLM 3101'de, sahte ajan özel komut olarak. Gerçek ajan çalışmaz.
 */
import { APP_PORT, APP_URL, LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { startFakeLlm } from "./fake-llm";
import { mkTmp } from "./tmp";

const ROOT = path.join(__dirname, "..");
const BASE = APP_URL;
const PASSWORD = "kapanis-parolasi-42";
const tmp = mkTmp("studio-shutdown-");
const dbPath = path.join(tmp, "kapanis.db");
const outside = path.join(tmp, "out");
const AGENT = path.join(__dirname, "fake-agent.mjs");
const node = process.execPath;
const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
let server: ChildProcess | null = null;
let serverLog = "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 15000, label = "koşul") => {
  const t0 = Date.now();
  while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error(`zaman aşımı: ${label}`); await sleep(50); }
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
  serverLog = "";
  server = spawn(node, [nextBin, "start", "-p", String(APP_PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env: { ...process.env, STUDIO_DB_PATH: dbPath, STUDIO_RUNS_DIR: path.join(tmp, "runs"), NODE_ENV: "production", AUTH_SECRET: secret, LLM_BASE_URL: LLM_URL, LLM_API_KEY: "k" },
  });
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${BASE}/giris`)).status === 200) break; } catch { /* henüz açılmadı */ }
    assert.ok(i < 60, `sunucu açılmadı:\n${serverLog}`);
    await sleep(500);
  }
}

/** Sinyal gönderir; çıkış süresini (ms) ve çıkış kodunu döndürür. */
async function stopWith(signal: NodeJS.Signals): Promise<{ ms: number; code: number | null }> {
  const s = server!;
  const exited = new Promise<number | null>((res) => s.once("exit", (code) => res(code)));
  const t0 = Date.now();
  s.kill(signal);
  const timeout = new Promise<"zaman">((res) => setTimeout(() => res("zaman"), 8000));
  const r = await Promise.race([exited, timeout]);
  const ms = Date.now() - t0;
  if (r === "zaman") { s.kill("SIGKILL"); await exited; server = null; throw new Error(`${signal} sonrası sunucu 8 sn içinde çıkmadı`); }
  server = null;
  return { ms, code: r };
}

const walSize = () => (fs.existsSync(`${dbPath}-wal`) ? fs.statSync(`${dbPath}-wal`).size : 0);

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

async function main() {
  const sample = path.join(ROOT, ".devdata", "ornek-gercek-veri.db");
  assert.ok(fs.existsSync(sample), ".devdata/ornek-gercek-veri.db yok");
  fs.copyFileSync(sample, dbPath);
  fs.mkdirSync(outside);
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

  // (a) boşta SIGTERM: 5 sn içinde çıkış, -wal boş
  await startServer(secret);
  let cookie = await login();
  assert.equal((await fetch(`${BASE}/api/projects`, { headers: { cookie } })).status, 200);
  let r = await stopWith("SIGTERM");
  assert.ok(r.ms < 5000, `boşta SIGTERM ${r.ms} ms sürdü`);
  assert.equal(walSize(), 0, "çıkıştan sonra -wal boş olmalı");
  console.log(`PASS (a): boşta SIGTERM ${r.ms} ms içinde çıktı (kod ${r.code}); -wal boş`);

  // SIGINT de aynı
  await startServer(secret);
  cookie = await login();
  r = await stopWith("SIGINT");
  assert.ok(r.ms < 5000, `boşta SIGINT ${r.ms} ms sürdü`);
  assert.equal(walSize(), 0);
  console.log(`PASS (a2): boşta SIGINT ${r.ms} ms içinde çıktı; -wal boş`);

  // (b) açık SSE akışı + çalışan yavaş sahte ajan
  await startServer(secret);
  cookie = await login();
  const call = (method: string, url: string, body?: unknown) =>
    fetch(`${BASE}${url}`, { method, headers: { cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  assert.equal((await call("PUT", "/api/settings", { provider: "custom", baseUrl: LLM_URL, apiKey: "k", modelName: "fake-model", temperature: 0 })).status, 200);
  const pid = ((await (await call("POST", "/api/projects", { title: "Kapanış" })).json()) as { project: { id: string } }).project.id;
  assert.equal((await call("POST", `/api/projects/${pid}/iterate`, { userInput: "bir" })).status, 201);
  assert.equal((await call("POST", `/api/projects/${pid}/draft/accept`, {})).status, 201);
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(tmp, "repo-")));
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo, encoding: "utf8" });
  git("init", "-q"); fs.writeFileSync(path.join(repo, "README.md"), "# r\n"); git("add", "-A"); git("commit", "-qm", "ilk");
  assert.equal((await call("PUT", `/api/projects/${pid}/workspace`, { path: repo })).status, 200);
  assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: node, customArgs: `${AGENT} --mode slow --pid-out ${outside}/pids.json`, memoryLimitEnabled: false, timeoutSeconds: 120 })).status, 200);
  const run = ((await (await call("POST", `/api/projects/${pid}/runs`, {})).json()) as { run: { id: string } }).run;
  await waitFor(() => fs.existsSync(path.join(outside, "pids.json")), 10000, "pid");
  const pids = JSON.parse(fs.readFileSync(path.join(outside, "pids.json"), "utf8")) as { agent: number; grandchild: number };
  const sse = await fetch(`${BASE}/api/projects/${pid}/runs/${run.id}/stream`, { headers: { cookie } });
  assert.equal(sse.status, 200);
  const reader = sse.body!.getReader();
  const first = await reader.read(); // akış gerçekten açık ve veri akıyor
  assert.ok(!first.done);
  void reader.read().catch(() => undefined); // akış açık kalsın
  // bitmeyen ikinci bağlantı: gövdesi hiç tamamlanmayan istek (Next'in server.close() bunu bekler)
  const hung = net.connect(APP_PORT, "127.0.0.1");
  hung.on("error", () => undefined);
  hung.write(`POST /api/projects HTTP/1.1\r\nHost: 127.0.0.1:${APP_PORT}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{`);
  await sleep(300);
  r = await stopWith("SIGTERM");
  assert.ok(r.ms < 5000, `açık SSE + tamamlanmayan istek + çalışan ajan varken SIGTERM ${r.ms} ms sürdü`);
  await waitFor(() => !alive(pids.agent) && !alive(pids.grandchild), 2000, "ajan süreç grubu ölmedi");
  assert.equal(walSize(), 0, "çıkıştan sonra -wal boş olmalı");
  console.log(`PASS (b): açık SSE + tamamlanmayan istek + çalışan ajan varken SIGTERM ${r.ms} ms içinde çıktı; ajan ve torunu öldü; -wal boş`);

  await startServer(secret);
  cookie = await login();
  const after = (await (await call("GET", `/api/projects/${pid}/runs/${run.id}`)).json()) as { run: { status: string } };
  assert.equal(after.run.status, "interrupted");
  console.log("PASS (b): yeniden açılışta kayıt 'yarıda kesildi'");

  // çift sinyal güvenli: art arda iki SIGTERM, tek temiz çıkış
  const s = server as ChildProcess | null;
  const exited = new Promise<number | null>((res) => s!.once("exit", (c) => res(c)));
  const t0 = Date.now();
  s!.kill("SIGTERM"); await sleep(50); s!.kill("SIGTERM"); s!.kill("SIGINT");
  const code = await Promise.race([exited, sleep(8000).then(() => "zaman" as const)]);
  assert.notEqual(code, "zaman", "çift sinyalde sunucu çıkmadı");
  server = null;
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(walSize(), 0);
  console.log("PASS: çift sinyal (SIGTERM, SIGTERM, SIGINT) güvenli, süreç 5 sn içinde çıktı");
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
