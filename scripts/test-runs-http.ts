/**
 * Faz 4 uçtan uca HTTP testi (K-01 … K-07): uygulama 3100 portunda geçici veritabanıyla, sahte LLM 3101'de,
 * sahte ajan "Özel komut" olarak. Gerçek ajan ÇALIŞTIRILMAZ. Derleme güncelse (src daha yeni değilse) yeniden derlenmez.
 */
import { APP_PORT, APP_URL, LLM_PORT, LLM_URL } from "./ports";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync, type ChildProcess } from "node:child_process";
import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startFakeLlm } from "./fake-llm";
import { mkTmp } from "./tmp";

const ROOT = path.join(__dirname, "..");
const BASE = APP_URL;
const PASSWORD = "runs-http-parolasi-42";
const tmp = mkTmp("studio-runs-http-");
const dbPath = path.join(tmp, "http.db");
const runsDir = path.join(tmp, "runs");
const outside = path.join(tmp, "out");
const AGENT = path.join(__dirname, "fake-agent.mjs");
const node = process.execPath;
const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
let server: ChildProcess | null = null;
let serverLog = "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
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
  server = spawn(node, [nextBin, "start", "-p", String(APP_PORT), "-H", "0.0.0.0"], {
    cwd: ROOT,
    env: {
      ...process.env, STUDIO_DB_PATH: dbPath, STUDIO_RUNS_DIR: runsDir, STUDIO_KILL_GRACE_MS: "400", NODE_ENV: "production",
      AUTH_SECRET: secret, LLM_BASE_URL: LLM_URL, LLM_API_KEY: "SIR-LLM-ANAHTARI", GOOGLE_CLIENT_SECRET: "SIR-GOOGLE",
    },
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
  fs.mkdirSync(outside);
  const env = { ...process.env, STUDIO_DB_PATH: dbPath };
  const sp = spawnSync(node, [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), path.join(__dirname, "set-password.ts")], { env: { ...env, AUTH_NEW_PASSWORD: PASSWORD }, encoding: "utf8" });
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

  // --- oturumsuz: tüm yeni uçlar 401 ---
  const PID = "x", RID = "y";
  const endpoints: [string, string][] = [
    ["GET", "/api/agents"], ["GET", "/api/agents/settings"], ["PUT", "/api/agents/settings"],
    ["GET", `/api/projects/${PID}/workspace`], ["PUT", `/api/projects/${PID}/workspace`], ["DELETE", `/api/projects/${PID}/workspace`],
    ["GET", `/api/projects/${PID}/runs`], ["POST", `/api/projects/${PID}/runs`], ["GET", `/api/projects/${PID}/runs/${RID}`],
    ["POST", `/api/projects/${PID}/runs/${RID}/stop`], ["GET", `/api/projects/${PID}/runs/${RID}/stream`], ["GET", `/api/projects/${PID}/runs/${RID}/files`],
    ["GET", `/api/projects/${PID}/runs/${RID}/diff?path=a`], ["POST", `/api/projects/${PID}/runs/${RID}/accept`], ["POST", `/api/projects/${PID}/runs/${RID}/revert`],
    ["GET", "/api/agents/profiles"], ["POST", "/api/agents/profiles"], ["POST", "/api/agents/profiles/test"], ["PUT", "/api/agents/profiles/x"], ["DELETE", "/api/agents/profiles/x"],
  ];
  for (const [m, u] of endpoints) {
    const r = await fetch(`${BASE}${u}`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "GET" || m === "DELETE" ? undefined : "{}" });
    assert.equal(r.status, 401, `${m} ${u} oturumsuz 401 olmalı`);
  }
  console.log(`PASS (güvenlik): oturumsuz ${endpoints.length} yeni uç 401`);

  const cookie = await login();
  const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${BASE}${url}`, { method, headers: { cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = async <T = any>(r: Response): Promise<T> => (await r.json()) as T;

  // --- ajan listesi ve ayar ---
  let r = await call("GET", "/api/agents");
  assert.equal(r.status, 200);
  const ag = await j<{ agents: any[]; config: any }>(r);
  assert.deepEqual(ag.agents.map((a) => a.id), ["claude-code", "codex", "antigravity", "aider", "custom"]);
  for (const a of ag.agents) {
    assert.ok(a.sandbox && a.sandboxNote && a.verification.verifiedAt && Array.isArray(a.permissionOptions) && typeof a.detect.installed === "boolean");
    if (!a.detect.installed) assert.ok(a.detect.hint, `${a.id}: kurulu değilse ipucu`);
  }
  assert.ok(ag.agents.find((a) => a.id === "claude-code").permissionOptions.some((o: any) => o.id === "tum-izinler" && o.warning));
  assert.equal(ag.config.defaultAgentId, "claude-code");
  assert.deepEqual((ag as { notices?: string[] }).notices, [], "eski usta kimliği yoksa not da yok");
  const useAgent = async (args: string, extra: Record<string, unknown> = {}) =>
    assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: node, customArgs: `${AGENT} ${args}`, memoryLimitEnabled: false, timeoutSeconds: 60, ...extra })).status, 200);
  r = await call("PUT", "/api/agents/settings", { defaultAgentId: "yok" });
  assert.equal(r.status, 400);
  r = await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: "" });
  assert.equal(r.status, 400);
  assert.match((await j<{ error: string }>(r)).error, /Özel komut seçildi ama Komut alanı boş/, "Özel komut komutsuz kaydedilmez, ileti anlaşılır");
  r = await call("PUT", "/api/agents/settings", { defaultAgentId: "gemini" });
  assert.equal(r.status, 400, "kaldırılan Gemini CLI yeni kayıtta seçilemez");
  r = await call("PUT", "/api/agents/settings", { customCommand: "./goreli" });
  assert.equal(r.status, 400);
  r = await call("PUT", "/api/agents/settings", { defaultAgentId: "custom" }, { Origin: "https://baska.example" });
  assert.equal(r.status, 403, "ajan ayarı yabancı Origin'den değiştirilemez");
  r = await fetch(`${BASE}/api/agents/settings`, { method: "PUT", headers: { cookie, "Content-Type": "text/plain" }, body: "{}" });
  assert.equal(r.status, 415);
  console.log("PASS K-02a: /api/agents listesi (5 ajan, sandbox + doğrulama + kurulum ipucu), ayar doğrulaması, Origin 403 / text/plain 415");

  // --- proje ve plan ---
  assert.equal((await call("PUT", "/api/settings", { provider: "custom", baseUrl: LLM_URL, apiKey: "k", modelName: "fake-model", temperature: 0 })).status, 200);
  r = await call("POST", "/api/projects", { title: "Kodla HTTP" });
  const pid = (await j<{ project: { id: string } }>(r)).project.id;
  assert.equal((await call("POST", `/api/projects/${pid}/iterate`, { userInput: "bir" })).status, 201);
  assert.equal((await call("POST", `/api/projects/${pid}/draft/accept`, {})).status, 201);
  const node1 = (id: string, parentId = "root") => ({ id, parentId, type: "feature", title: `Özellik ${id}`, description: "", priority: "medium", status: "planned" });
  assert.equal((await call("POST", `/api/projects/${pid}/edit`, { ops: [{ op: "add", kind: "node", item: node1("ozl-a") }, { op: "add", kind: "node", item: node1("ozl-b", "ozl-a") }] })).status, 201);
  const versions = async () => (await j<{ versions: { id: string; structure: { nodes: { id: string; status: string }[] } }[] }>(await call("GET", `/api/projects/${pid}`))).versions;
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(tmp, "repo-")));
  git(repo, "init", "-q");
  fs.writeFileSync(path.join(repo, "README.md"), "# r\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "ilk");

  // --- K-01 yol doğrulaması (HTTP) ---
  fs.symlinkSync("/etc", path.join(tmp, "link-etc"));
  fs.symlinkSync(os.homedir(), path.join(tmp, "link-home"));
  for (const [p, re] of [["/", /Kök dizin/], ["/etc", /Sistem klasörü/], [os.homedir(), /Ev dizini/], [path.join(tmp, "link-etc"), /Sistem klasörü/], [path.join(tmp, "link-home"), /Ev dizini/], ["goreli/yol", /mutlak/], [ROOT, /Uygulamanın kendi/], [path.join(tmp, "yok"), /bulunamadı/], [tmp, /kayıtları klasörüyle/]] as [string, RegExp][]) {
    r = await call("PUT", `/api/projects/${pid}/workspace`, { path: p });
    assert.equal(r.status, 400, `${p} reddedilmeli`);
    assert.match((await j<{ error: string }>(r)).error, re, p);
  }
  assert.deepEqual(await j(await call("GET", `/api/projects/${pid}/workspace`)), { workspace: null });
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 400);
  assert.match((await j<{ error: string }>(r)).error, /çalışma klasörünü tanımlayın/, "klasör tanımsızken çalıştırma başlamaz");
  r = await call("PUT", `/api/projects/${pid}/workspace`, { path: repo });
  assert.equal(r.status, 200);
  assert.equal((await j<{ workspace: { path: string } }>(r)).workspace.path, repo);
  console.log("PASS K-01 (HTTP): yasak ve sembolik bağlı yollar 400 (anlaşılır ileti); depo kabul; klasörsüz çalıştırma başlamaz");

  // --- ajan kurulu değil ---
  assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "claude-code", commandPaths: { "claude-code": "/yok/claude" }, memoryLimitEnabled: false })).status, 200);
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 400);
  assert.match((await j<{ error: string }>(r)).error, /Claude Code bu bilgisayarda bulunamadı/);

  // --- Antigravity: görev stdin'e akış kipi JSON satırı olarak gider, sonuç bloğu result.response'tan okunur ---
  const agyWrap = path.join(tmp, "agy-sahte");
  fs.writeFileSync(agyWrap, `#!/bin/sh\n[ "$1" = "--version" ] && { echo "agy-sahte 0"; exit 0; } # detect() sürüm sorar; sahte ajan çalışmasın\nexec "${node}" "${AGENT}" --argv-out "${outside}/agy-argv.json" "$@"\n`, { mode: 0o755 });
  assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "antigravity", commandPaths: { antigravity: agyWrap }, memoryLimitEnabled: false, timeoutSeconds: 60 })).status, 200);
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 201);
  const agyRun = (await j<{ run: { id: string } }>(r)).run;
  const agyEvents = await readSse(await fetch(`${BASE}/api/projects/${pid}/runs/${agyRun.id}/stream`, { headers: { cookie } }));
  assert.equal(agyEvents.at(-1)!.data.status, "done");
  assert.ok(agyEvents.some((e) => e.event === "line" && e.data.parsed?.kind === "result" && /PROJE-EVRIM-SONUC/.test(e.data.parsed.text)), "result.response panele düz metin olarak geldi");
  assert.deepEqual((JSON.parse(fs.readFileSync(path.join(outside, "agy-argv.json"), "utf8")) as string[]).slice(2), ["--input-format", "stream-json", "--output-format", "stream-json", "--mode", "accept-edits"]);
  assert.match(fs.readFileSync(path.join(repo, "ajan-notu.txt"), "utf8"), /ids: .*ozl-a,ozl-b/, "görev JSON içinden doğru çıkarıldı");
  const agyDto = (await j<{ runs: any[] }>(await call("GET", `/api/projects/${pid}/runs`))).runs.find((x) => x.id === agyRun.id);
  assert.ok(agyDto.reportedDone.includes("ozl-a") && agyDto.reportedDone.includes("ozl-b"), "sonuç bloğu result.response içinden ayrıştırıldı");
  assert.equal(agyDto.agentId, "antigravity");
  assert.equal((await call("POST", `/api/projects/${pid}/runs/${agyRun.id}/revert`, {})).status, 200);
  console.log("PASS Antigravity (HTTP): akış kipi argümanları, stdin'de JSON satırı, result.response -> panel ve sonuç bloğu, geri al");

  // --- eski 'gemini' kimliği: projede kayıtlı olsa da çalıştırma genel ustaya düşer, log'a not yazılır ---
  assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: node, customArgs: `${AGENT} --mode normal`, memoryLimitEnabled: false, timeoutSeconds: 60 })).status, 200);
  const sqlite = new Database(dbPath);
  sqlite.prepare("UPDATE project_workspaces SET agent_id = 'gemini' WHERE project_id = ?").run(pid);
  sqlite.close();
  const wsOld = (await j<{ workspace: { agentId: string | null; agentNotice: string | null } }>(await call("GET", `/api/projects/${pid}/workspace`))).workspace;
  assert.equal(wsOld.agentId, null);
  assert.match(wsOld.agentNotice ?? "", /"gemini" ustası artık desteklenmiyor/);
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 201, "eski usta kimliği çalıştırmayı engellemez");
  const gemRun = (await j<{ run: { id: string; agentId: string } }>(r)).run;
  assert.equal(gemRun.agentId, "custom");
  const gemEvents = await readSse(await fetch(`${BASE}/api/projects/${pid}/runs/${gemRun.id}/stream`, { headers: { cookie } }));
  assert.ok(gemEvents.some((e) => e.event === "line" && /\[studio\] .*"gemini" ustası artık desteklenmiyor/.test(e.data.text)), "log'da kullanıcıya görünür not");
  assert.equal((await call("POST", `/api/projects/${pid}/runs/${gemRun.id}/revert`, {})).status, 200);
  assert.equal((await call("PUT", `/api/projects/${pid}/workspace`, { agentId: null })).status, 200);
  console.log("PASS eski 'gemini' (HTTP): proje çalışma alanında kayıtlı olsa da çalıştırma genel ustaya düşer, not hem DTO'da hem log'da");

  // --- kirli ağaç ---
  await useAgent(`--mode env --env-out ${outside}/env.json`);
  fs.writeFileSync(path.join(repo, "kirli.txt"), "k");
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 409);
  assert.match((await j<{ error: string }>(r)).error, /kirli\.txt/);
  fs.rmSync(path.join(repo, "kirli.txt"));
  // yabancı Origin
  r = await call("POST", `/api/projects/${pid}/runs`, {}, { Origin: "https://baska.example" });
  assert.equal(r.status, 403, "Kodla yabancı Origin'den başlatılamaz");
  console.log("PASS K-03/K-02a (HTTP): kurulu olmayan ajan 400 + ipucu; kirli ağaç 409 (dosya adı); yabancı Origin 403");

  // --- çalıştır, SSE, dosyalar, kabul ---
  const vBefore = (await versions()).length;
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 201);
  const run = (await j<{ run: { id: string; status: string } }>(r)).run;
  assert.equal(run.status, "running");
  const sse = await fetch(`${BASE}/api/projects/${pid}/runs/${run.id}/stream`, { headers: { cookie } });
  assert.equal(sse.status, 200);
  assert.match(sse.headers.get("content-type") ?? "", /text\/event-stream/);
  assert.match(sse.headers.get("cache-control") ?? "", /no-transform/);
  const events = await readSse(sse);
  const lines = events.filter((e) => e.event === "line");
  assert.ok(lines.some((l) => l.data.text.startsWith("görev okundu: # Görev: Kodla HTTP")), "çıktı SSE'den geldi");
  assert.equal(events.at(-1)!.event, "end");
  assert.equal(events.at(-1)!.data.status, "done");
  const resumed = await readSse(await fetch(`${BASE}/api/projects/${pid}/runs/${run.id}/stream`, { headers: { cookie, "Last-Event-ID": lines[0].id! } }));
  assert.deepEqual(resumed.filter((e) => e.event === "line").map((e) => e.data.text), lines.slice(1).map((e) => e.data.text), "Last-Event-ID ile devam");
  const resumed2 = await readSse(await fetch(`${BASE}/api/projects/${pid}/runs/${run.id}/stream?offset=${lines[1].id}`, { headers: { cookie } }));
  assert.equal(resumed2.filter((e) => e.event === "line").length, lines.length - 2, "?offset ile devam");
  const envDump = JSON.parse(fs.readFileSync(path.join(outside, "env.json"), "utf8")) as Record<string, string>;
  for (const k of ["AUTH_SECRET", "LLM_API_KEY", "GOOGLE_CLIENT_SECRET", "LLM_BASE_URL", "STUDIO_DB_PATH"]) assert.ok(!(k in envDump), `${k} ajan sürecinde var`);
  assert.ok(!JSON.stringify(envDump).includes("SIR-") && !JSON.stringify(envDump).includes(secret), "sır değerleri ajan sürecinde yok");
  console.log(`PASS K-04 (HTTP): SSE (text/event-stream, no-transform) ${lines.length} satır + end; Last-Event-ID ve ?offset ile devam; ajan ortamında sır yok`);

  r = await call("GET", `/api/projects/${pid}/runs`);
  const list = await j<{ runs: any[]; activeRunId: string | null }>(r);
  assert.equal(list.activeRunId, null);
  assert.equal(list.runs[0].status, "done");
  assert.ok(!JSON.stringify(list).includes(runsDir), "log yolu istemciye gitmez");
  const files = (await j<{ files: { path: string }[] }>(await call("GET", `/api/projects/${pid}/runs/${run.id}/files`))).files;
  assert.deepEqual(files.map((f) => f.path).sort(), ["ajan-notu.txt", "src/ajan-ciktisi.txt"]);
  r = await call("GET", `/api/projects/${pid}/runs/${run.id}/diff?path=${encodeURIComponent("src/ajan-ciktisi.txt")}`);
  assert.equal(r.status, 200);
  assert.match((await j<{ diff: string }>(r)).diff, /\+görev/);
  for (const bad of ["../out/env.json", "..%2F..%2Fetc%2Fpasswd", "/etc/passwd", "src/../../x"]) {
    r = await fetch(`${BASE}/api/projects/${pid}/runs/${run.id}/diff?path=${bad.includes("%") ? bad : encodeURIComponent(bad)}`, { headers: { cookie } });
    assert.equal(r.status, 400, `diff yolu ${bad} depo dışı`);
  }
  r = await call("POST", `/api/projects/${pid}/runs/${run.id}/accept`, {});
  assert.equal(r.status, 200);
  const acc = await j<{ run: { status: string }; version: { structure: { nodes: { id: string; status: string }[] } } }>(r);
  assert.equal(acc.run.status, "accepted");
  const vs = await versions();
  assert.equal(vs.length, vBefore + 1);
  const stat = Object.fromEntries(vs.at(-1)!.structure.nodes.map((n) => [n.id, n.status]));
  assert.equal(stat["ozl-a"], "done");
  assert.equal(stat["ozl-b"], "done");
  console.log("PASS Faz 4 kabul: Kodla -> dosyalar oluştu, panel çıktısı aktı, değişen dosyalar listelendi, ../ reddedildi, Kabul et -> düğümler 'done' + 1 yeni sürüm");

  // --- ikinci çalıştırma: commit atan ajan, geri al ---
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "kabul");
  assert.equal((await call("POST", `/api/projects/${pid}/edit`, { ops: [{ op: "add", kind: "node", item: node1("ozl-c") }] })).status, 201);
  await useAgent("--mode commit");
  const head0 = git(repo, "rev-parse", "HEAD");
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  const run2 = (await j<{ run: { id: string } }>(r)).run;
  await readSse(await fetch(`${BASE}/api/projects/${pid}/runs/${run2.id}/stream`, { headers: { cookie } }));
  assert.notEqual(git(repo, "rev-parse", "HEAD"), head0);
  const nv = (await versions()).length;
  r = await call("POST", `/api/projects/${pid}/runs/${run2.id}/revert`, {});
  assert.equal(r.status, 200);
  assert.equal((await j<{ run: { status: string } }>(r)).run.status, "reverted");
  assert.equal(git(repo, "rev-parse", "HEAD"), head0);
  assert.equal(git(repo, "status", "--porcelain"), "");
  assert.equal((await versions()).length, nv, "geri al sürüm yazmaz");
  console.log("PASS Faz 4 kabul: Geri al -> git status temiz, HEAD başlangıç commit'inde, sürüm yazılmadı");

  // --- K-02b (HTTP): model bağlantıları, ön denetim, profil ile çalıştırma ---
  const KEY = "SIR-PROFIL-HTTP-7777777";
  r = await call("POST", "/api/agents/profiles", { label: "Sahte", baseUrl: LLM_URL, modelName: "fake-coder", apiKey: KEY });
  assert.equal(r.status, 201);
  const prof = (await j<{ profile: { id: string; hasApiKey: boolean; apiKeyMasked: string } }>(r)).profile;
  assert.equal(prof.hasApiKey, true);
  assert.ok(!JSON.stringify(prof).includes(KEY));
  assert.ok(!(await (await call("GET", "/api/agents/profiles")).text()).includes(KEY), "liste anahtarı içermez");
  llm.reset();
  llm.setScenario("tools-ok");
  r = await call("POST", "/api/agents/profiles/test", { id: prof.id, baseUrl: LLM_URL, modelName: "fake-coder", apiKey: "" });
  assert.equal(r.status, 200);
  const tr = await j<{ ok: boolean; steps: { ok: boolean }[]; models: string[] }>(r);
  assert.equal(tr.ok, true);
  assert.deepEqual(tr.models, ["fake-model", "fake-coder"]);
  assert.ok(llm.requests.every((q) => q.authorization === `Bearer ${KEY}`), "boş anahtar + aynı adres: kayıtlı anahtar kullanıldı");
  r = await call("POST", "/api/agents/profiles/test", { id: prof.id, baseUrl: "http://127.0.0.1:3199/v1", modelName: "fake-coder", apiKey: "" });
  assert.equal(r.status, 400);
  assert.match((await j<{ error: string }>(r)).error, /Adres değişti/, "adres değişti, anahtar boş: anahtar taşınmaz");
  r = await call("PUT", `/api/agents/profiles/${prof.id}`, { label: "Sahte", baseUrl: "http://127.0.0.1:3199/v1", modelName: "fake-coder", apiKey: "" });
  assert.equal(r.status, 400);
  r = await call("POST", "/api/agents/profiles/test", { baseUrl: "http://127.0.0.1:3199/v1", modelName: "x", apiKey: "" });
  assert.equal(r.status, 200);
  assert.equal((await j<{ ok: boolean }>(r)).ok, false, "kapalı adres: test başarısız (200 + ok:false)");
  r = await call("POST", "/api/agents/profiles", { label: "x", baseUrl: "http://a/v1", modelName: "m" }, { Origin: "https://baska.example" });
  assert.equal(r.status, 403);
  r = await fetch(`${BASE}/api/agents/profiles`, { method: "POST", headers: { cookie, "Content-Type": "text/plain" }, body: "{}" });
  assert.equal(r.status, 415);
  r = await call("DELETE", `/api/agents/profiles/${prof.id}`, undefined, { Origin: "https://baska.example" });
  assert.equal(r.status, 403);
  r = await call("POST", "/api/agents/profiles", { fromApp: true });
  assert.equal(r.status, 201);
  const appProf = (await j<{ profile: { id: string; baseUrl: string; modelName: string } }>(r)).profile;
  assert.equal(appProf.baseUrl, LLM_URL);
  assert.equal(appProf.modelName, "fake-model");
  await call("DELETE", `/api/agents/profiles/${appProf.id}`);

  // proje seçimi + plan özeti
  r = await call("PUT", `/api/projects/${pid}/workspace`, { modelProfileId: prof.id });
  assert.equal(r.status, 200);
  const wsDto = (await j<{ workspace: { modelProfileId: string; plan: { fromVersionNumber: number; toVersionNumber: number; added: number; empty: boolean } } }>(r)).workspace;
  assert.equal(wsDto.modelProfileId, prof.id);
  assert.equal(wsDto.plan.empty, false);
  assert.equal(wsDto.plan.added, 1, "kodlanacak iş: ozl-c");
  assert.ok(wsDto.plan.toVersionNumber > wsDto.plan.fromVersionNumber);
  await useAgent("--mode llm");
  llm.reset();
  llm.setScenario("valid"); // araç çağırmayan model: çalıştırma başlamaz
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 400);
  assert.match((await j<{ error: string }>(r)).error, /ön denetimi başarısız/);
  llm.reset();
  llm.setScenario("tools-ok");
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 201);
  const runK = (await j<{ run: { id: string } }>(r)).run;
  const evK = await readSse(await fetch(`${BASE}/api/projects/${pid}/runs/${runK.id}/stream`, { headers: { cookie } }));
  assert.equal(evK.at(-1)!.data.status, "done");
  const agentReq = llm.requests.find((q) => q.url === "/chat/completions" && !(q.body as { tools?: unknown }).tools)!;
  assert.equal(agentReq.authorization, `Bearer ${KEY}`, "ajanın isteği seçili profilin adresine ve anahtarıyla gitti");
  assert.ok(!(await (await call("GET", `/api/projects/${pid}/runs/${runK.id}`)).text()).includes(KEY), "çalıştırma yanıtında anahtar yok");
  await call("POST", `/api/projects/${pid}/runs/${runK.id}/revert`, {});
  r = await call("DELETE", `/api/agents/profiles/${prof.id}`);
  assert.equal(r.status, 200);
  assert.equal((await j<{ workspace: { modelProfileId: string | null } }>(await call("GET", `/api/projects/${pid}/workspace`))).workspace.modelProfileId, null);
  console.log("PASS K-02b (HTTP): profil ekle/test/düzenle/sil, anahtar maskeli ve taşınmaz, guardWrite (403/415), plan özeti, ön denetim başarısızsa 400, profil ile çalıştırma sahte LLM'e seçili anahtarla gitti");

  // --- eşzamanlı çalıştırma, durdurma, süreç grubu ---
  await useAgent(`--mode slow --pid-out ${outside}/pids.json`);
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  const run3 = (await j<{ run: { id: string } }>(r)).run;
  await waitFor(() => fs.existsSync(path.join(outside, "pids.json")), 10000, "pid");
  const pids = JSON.parse(fs.readFileSync(path.join(outside, "pids.json"), "utf8")) as { agent: number; grandchild: number };
  // canlı akış tamponlanmaz: çalıştırma SÜRERKEN satırlar gelir
  const ac = new AbortController();
  const liveRes = await fetch(`${BASE}/api/projects/${pid}/runs/${run3.id}/stream`, { headers: { cookie }, signal: ac.signal });
  const lr = liveRes.body!.getReader();
  let seen = "";
  const t0 = Date.now();
  while (!seen.includes("ilerleme 2")) {
    const { value, done } = await lr.read();
    assert.ok(!done && Date.now() - t0 < 8000, "canlı satır gelmedi");
    seen += new TextDecoder().decode(value);
  }
  ac.abort();
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 409);
  assert.equal((await j<{ runs: any[]; activeRunId: string }>(await call("GET", `/api/projects/${pid}/runs`))).activeRunId, run3.id);
  r = await call("POST", `/api/projects/${pid}/runs/${run3.id}/stop`, {});
  assert.equal(r.status, 202);
  await waitFor(async () => (await j<{ run: { status: string } }>(await call("GET", `/api/projects/${pid}/runs/${run3.id}`))).run.status === "stopped", 10000, "durdu");
  await waitFor(() => !alive(pids.agent) && !alive(pids.grandchild), 5000, "süreç grubu");
  assert.equal((await call("POST", `/api/projects/${pid}/runs/${run3.id}/stop`, {})).status, 409);
  await call("POST", `/api/projects/${pid}/runs/${run3.id}/revert`, {});
  console.log("PASS K-02 (HTTP): ikinci çalıştırma 409; durdur -> 'durduruldu', agent + torun süreç öldü");

  // --- sunucu kapanınca ajan öldürülür, açılışta 'yarıda kesildi' ---
  fs.rmSync(path.join(outside, "pids.json"));
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  const run4 = (await j<{ run: { id: string } }>(r)).run;
  await waitFor(() => fs.existsSync(path.join(outside, "pids.json")), 10000, "pid");
  const pids4 = JSON.parse(fs.readFileSync(path.join(outside, "pids.json"), "utf8")) as { agent: number; grandchild: number };
  server!.kill("SIGTERM");
  await new Promise((res) => server!.once("exit", res));
  server = null;
  await waitFor(() => !alive(pids4.agent) && !alive(pids4.grandchild), 5000, "sunucu kapanınca ajan öldü");
  await startServer(secret);
  const cookie2 = await login();
  const after = await (await fetch(`${BASE}/api/projects/${pid}/runs/${run4.id}`, { headers: { cookie: cookie2 } })).json();
  assert.equal(after.run.status, "interrupted");
  console.log("PASS K-04: sunucu kapanınca ajan süreç grubu öldürüldü; yeniden açılışta kayıt 'yarıda kesildi'");

  // --- kayıtlı 3 projenin sürüm satırları değişmedi ---
  const list2 = (await (await fetch(`${BASE}/api/projects`, { headers: { cookie: cookie2 } })).json()) as { projects: { title: string; currentVersionNumber: number }[] };
  const counts = Object.fromEntries(list2.projects.map((p) => [p.title, p.currentVersionNumber]));
  assert.equal(counts["MinikAsker"], 26);
  assert.equal(counts["Diji Projesi"], 3);
  assert.equal(counts["Kira Takip Platformu"], 2);
  console.log("PASS: örnek veri kopyasındaki 3 projenin sürüm sayıları değişmedi (26, 3, 2)");
  await llm.close();
}

async function readSse(res: Response) {
  const events: { event: string; data: any; id?: string }[] = [];
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev: any = { event: "message", data: null };
      for (const l of raw.split("\n")) {
        if (l.startsWith("event: ")) ev.event = l.slice(7);
        else if (l.startsWith("id: ")) ev.id = l.slice(4);
        else if (l.startsWith("data: ")) ev.data = JSON.parse(l.slice(6));
      }
      events.push(ev);
    }
  }
  return events;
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
