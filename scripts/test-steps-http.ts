/**
 * Adım adım kodlama uçtan uca HTTP testi: geçici veritabanı, sahte LLM, sahte ajan ("Özel komut"). Gerçek ajan ÇALIŞTIRILMAZ.
 * Sunucunun HOME'u boş bir klasördür: genel git kimliği yok (yedek kimlik testi); ~/.gitconfig'e dokunulmaz.
 * Derleme güncelse (src daha yeni değilse) yeniden derlenmez.
 */
import { APP_PORT, APP_URL, LLM_PORT, LLM_URL } from "./ports";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { startFakeLlm } from "./fake-llm";
import { mkTmp } from "./tmp";

const ROOT = path.join(__dirname, "..");
const BASE = APP_URL;
const PASSWORD = "steps-http-parolasi-42";
const tmp = mkTmp("studio-steps-http-");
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
      HOME: path.join(tmp, "home"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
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
  fs.mkdirSync(path.join(tmp, "home")); // boş HOME: genel git kimliği yok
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

  const login = async (): Promise<string> => {
    const c = await fetch(`${BASE}/api/auth/csrf`);
    const { csrfToken } = (await c.json()) as { csrfToken: string };
    const jar = cookieOf(c);
    const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
      method: "POST", redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1", cookie: jar },
      body: new URLSearchParams({ csrfToken, password: PASSWORD }).toString(),
    });
    return [jar, cookieOf(res)].filter(Boolean).join("; ");
  };

  // --- oturumsuz: yeni uç 401 ---
  for (const m of ["GET", "POST", "DELETE"]) {
    const r = await fetch(`${BASE}/api/projects/x/step-plan`, { method: m, headers: { "Content-Type": "application/json" }, body: m === "POST" ? "{}" : undefined });
    assert.equal(r.status, 401, `${m} step-plan oturumsuz 401 olmalı`);
  }
  console.log("PASS (güvenlik): step-plan GET/POST/DELETE oturumsuz 401");

  const cookie = await login();
  const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${BASE}${url}`, { method, headers: { cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = async <T = any>(r: Response): Promise<T> => (await r.json()) as T;
  const err = async (r: Response) => (await j<{ error: string }>(r)).error;

  assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: node, customArgs: `${AGENT} --mode normal --task-log ${outside}/tasks`, memoryLimitEnabled: false, timeoutSeconds: 60 })).status, 200);
  assert.equal((await call("PUT", "/api/settings", { provider: "custom", baseUrl: LLM_URL, apiKey: "k", modelName: "fake-model", temperature: 0 })).status, 200);

  const mkProject = async (title: string, ops: unknown[]) => {
    const pid = (await j<{ project: { id: string } }>(await call("POST", "/api/projects", { title }))).project.id;
    assert.equal((await call("POST", `/api/projects/${pid}/iterate`, { userInput: "bir" })).status, 201);
    assert.equal((await call("POST", `/api/projects/${pid}/draft/accept`, {})).status, 201);
    assert.equal((await call("POST", `/api/projects/${pid}/edit`, { ops })).status, 201);
    return pid;
  };
  const add = (id: string, parentId: string, type: string) => ({ op: "add", kind: "node", item: { id, parentId, type, title: `Düğüm ${id}`, description: "", priority: "medium", status: "planned" } });
  const modules = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => [add(`${prefix}${i + 1}`, "root", "module"), add(`${prefix}${i + 1}-a`, `${prefix}${i + 1}`, "feature"), add(`${prefix}${i + 1}-b`, `${prefix}${i + 1}`, "feature")]).flat();
  const mkRepo = (name: string, localIdentity: boolean) => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, `${name}-`)));
    git(dir, "init", "-q");
    if (localIdentity) { execFileSync("git", ["config", "user.name", "Yerel Kisi"], { cwd: dir }); execFileSync("git", ["config", "user.email", "yerel@kisi.test"], { cwd: dir }); }
    fs.writeFileSync(path.join(dir, ".gitignore"), "junit.xml\n*.flag\n");
    fs.writeFileSync(path.join(dir, "README.md"), "# r\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "ilk");
    return dir;
  };
  const versions = async (pid: string) => (await j<{ versions: { id: string; structure: { nodes: { id: string; status: string }[] } }[] }>(await call("GET", `/api/projects/${pid}`))).versions;
  const statusOf = async (pid: string) => Object.fromEntries((await versions(pid)).at(-1)!.structure.nodes.map((n) => [n.id, n.status]));
  const workspace = async (pid: string) => (await j<{ workspace: { lastCodedVersionId: string | null; plan: { added: number; modified: number; empty: boolean } } }>(await call("GET", `/api/projects/${pid}/workspace`))).workspace;
  const finishRun = async (pid: string, rid: string) => {
    await waitFor(async () => { const s = (await j<{ run: { status: string } }>(await call("GET", `/api/projects/${pid}/runs/${rid}`))).run.status; return s !== "running" && s !== "testing"; }, 30000, "çalıştırma bitmedi");
    return (await j<{ run: any }>(await call("GET", `/api/projects/${pid}/runs/${rid}`))).run;
  };
  const startStep = async (pid: string, planId: string) => {
    const r = await call("POST", `/api/projects/${pid}/runs`, { planId });
    assert.equal(r.status, 201, await r.clone().text());
    const run = (await j<{ run: any }>(r)).run;
    assert.equal((await finishRun(pid, run.id)).status, "done");
    return run;
  };
  const stepPlan = async (pid: string) => (await j<{ stepPlan: any }>(await call("GET", `/api/projects/${pid}/step-plan`))).stepPlan;
  const section = (text: string, head: string) => text.match(new RegExp(`## ${head}[^\\n]*\\n[\\s\\S]*?(?=\\n## |$)`))?.[0] ?? "";
  const taskTexts = () => fs.readdirSync(path.join(outside, "tasks")).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0])).map((f) => fs.readFileSync(path.join(outside, "tasks", f), "utf8"));

  // === Senaryo 1: tam akış (repo yerel git kimliğiyle) ===
  const pid = await mkProject("Adım HTTP", modules("m", 3));
  const repo = mkRepo("repo", true);
  let r = await call("POST", `/api/projects/${pid}/step-plan`, {});
  assert.equal(r.status, 400);
  assert.match(await err(r), /çalışma klasörünü tanımlayın/);
  assert.equal((await call("PUT", `/api/projects/${pid}/workspace`, { path: repo })).status, 200);
  const head0 = git(repo, "rev-parse", "HEAD");

  r = await call("POST", `/api/projects/${pid}/step-plan`, {});
  assert.equal(r.status, 201);
  let plan = (await j<{ stepPlan: any }>(r)).stepPlan;
  const N = plan.steps.length;
  assert.ok(N >= 3, `en az 3 adım beklenir: ${N}`);
  assert.equal(plan.status, "active");
  assert.equal(plan.currentStep, 0);
  assert.deepEqual(plan.steps.map((s: any) => s.state), ["current", ...Array(N - 1).fill("pending")]);
  assert.equal(plan.steps.flatMap((s: any) => s.nodes).filter((n: any) => n.id.startsWith("m") && /^m\d/.test(n.id)).length, 9, "9 düğümün hepsi adımlarda");
  assert.ok(plan.steps[0].nodes.every((n: any) => n.title && n.type), "düğüm başlığı ve türü çözüldü");
  assert.equal((await j<{ runs: unknown[] }>(await call("GET", `/api/projects/${pid}/runs`))).runs.length, 0, "plan oluşturmak çalıştırma başlatmaz");
  assert.deepEqual(await stepPlan(pid), plan);
  const ws0 = await workspace(pid);
  console.log(`PASS: plan oluştur -> 201, ${N} adım, çalıştırma başlamadı`);

  r = await call("POST", `/api/projects/${pid}/runs`);
  assert.equal(r.status, 409);
  assert.match(await err(r), new RegExp(`adım adım kodlama sürüyor \\(Adım 1/${N}\\)`));
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 409, "gövdesiz/boş gövdeli klasik çalıştırma da engellenir");
  r = await call("POST", `/api/projects/${pid}/step-plan`, {});
  assert.equal(r.status, 409);
  r = await call("POST", `/api/projects/${pid}/runs`, { planId: "yok-boyle-plan" });
  assert.equal(r.status, 404);
  r = await call("POST", `/api/projects/${pid}/runs`, { planId: 5 });
  assert.equal(r.status, 400);
  r = await call("POST", `/api/projects/${pid}/step-plan`, {}, { Origin: "https://baska.example" });
  assert.equal(r.status, 403);
  console.log("PASS: planlıyken gövdesiz POST runs 409 (iletide Adım 1/N), ikinci plan 409, bilinmeyen plan 404, yabancı Origin 403");

  // adım 1 çalışır
  const run1 = await startStep(pid, plan.id);
  assert.equal(run1.planId, plan.id);
  assert.equal(run1.stepIndex, 0);
  const s0 = plan.steps[0].nodes.map((n: any) => n.id) as string[];
  const s1 = plan.steps[1].nodes.map((n: any) => n.id) as string[];
  const task1 = taskTexts()[0];
  assert.ok(task1.startsWith(`# Görev: Adım HTTP — Adım 1/${N}: ${plan.steps[0].title}`));
  const mine = section(task1, "Bu adımın düğümleri");
  for (const id of s0) assert.ok(mine.includes(`\`${id}\``), `${id} adım 1'in düğümlerinde`);
  for (const id of s1) assert.ok(!mine.includes(`\`${id}\``), `${id} adım 1'in düğümlerinde olmamalı`);
  assert.ok(section(task1, "Sonraki adımlarda yapılacaklar").includes(`\`${s1[0]}\``));
  for (const id of s0) assert.ok(fs.existsSync(path.join(repo, `adim-${id}.txt`)), `adım 1 dosyası: ${id}`);
  for (const id of s1) assert.ok(!fs.existsSync(path.join(repo, `adim-${id}.txt`)));
  assert.deepEqual((await j<{ run: { taskNodeIds: string[] } }>(await call("GET", `/api/projects/${pid}/runs/${run1.id}`))).run.taskNodeIds, s0, "görevin düğümleri yalnız adım 1'inkiler");
  console.log("PASS: POST runs {planId} -> adım 1 çalıştı; görevde yalnız adım 1 düğümleri 'Bu adımın düğümleri'nde, dosyalar yalnız adım 1'in");

  // karara bağlanmadan: yeni adım ve bırakma 409
  r = await call("POST", `/api/projects/${pid}/runs`, { planId: plan.id });
  assert.equal(r.status, 409);
  assert.match(await err(r), /onayla ya da geri al/);
  r = await call("DELETE", `/api/projects/${pid}/step-plan`);
  assert.equal(r.status, 409);
  assert.match(await err(r), /onayla ya da geri al/);

  // kabul: commit, temiz ağaç, ilerleme, lastCoded sabit, düğümler done
  r = await call("POST", `/api/projects/${pid}/runs/${run1.id}/accept`, {});
  assert.equal(r.status, 200, await r.clone().text());
  const acc1 = await j<{ stepPlan: any; run: { status: string } }>(r);
  assert.equal(acc1.run.status, "accepted");
  assert.equal(acc1.stepPlan.currentStep, 1);
  assert.equal(acc1.stepPlan.steps[0].state, "done");
  assert.equal(acc1.stepPlan.steps[1].state, "current");
  assert.equal(git(repo, "log", "-1", "--format=%s"), `Adım 1/${N}: ${plan.steps[0].title}`);
  assert.equal(git(repo, "log", "-1", "--format=%an <%ae>"), "Yerel Kisi <yerel@kisi.test>", "depodaki kimlik kullanıldı");
  assert.equal(git(repo, "rev-parse", "HEAD~1"), head0);
  assert.equal(git(repo, "status", "--porcelain"), "");
  const commit1 = git(repo, "rev-parse", "HEAD");
  assert.equal((await workspace(pid)).lastCodedVersionId, ws0.lastCodedVersionId, "ara adımda lastCodedVersionId değişmez");
  const st = await statusOf(pid);
  for (const id of s0) assert.equal(st[id], "done");
  for (const id of s1) assert.equal(st[id], "planned");
  assert.ok((await workspace(pid)).plan.added > 0, "iş planı hâlâ doludur");
  console.log("PASS: kabul -> 'Adım 1/N: …' commit'i, temiz ağaç, currentStep 1, lastCodedVersionId sabit, adım 1 düğümleri done");

  // adım 2 başlat -> geri al
  const run2 = await startStep(pid, plan.id);
  assert.equal(run2.stepIndex, 1);
  assert.equal(run2.startCommit, commit1, "adım 2'nin başlangıç commit'i adım 1 commit'i");
  for (const id of s1) assert.ok(fs.existsSync(path.join(repo, `adim-${id}.txt`)));
  assert.ok(section(taskTexts()[1], "Önceki adımlarda yapılanlar").includes(`\`${s0[0]}\``));
  r = await call("POST", `/api/projects/${pid}/runs/${run2.id}/revert`, {});
  assert.equal(r.status, 200);
  assert.equal(git(repo, "rev-parse", "HEAD"), commit1);
  assert.equal(git(repo, "status", "--porcelain"), "");
  for (const id of s0) assert.ok(fs.existsSync(path.join(repo, `adim-${id}.txt`)), "adım 1 dosyaları duruyor");
  for (const id of s1) assert.ok(!fs.existsSync(path.join(repo, `adim-${id}.txt`)), "adım 2 dosyaları yok");
  plan = await stepPlan(pid);
  assert.equal(plan.currentStep, 1, "geri alınca plan aynı adımda");
  assert.equal(plan.steps[1].state, "current");
  console.log("PASS: adım 2 -> Geri al: HEAD adım 1 commit'inde, adım 1 dosyaları duruyor, adım 2 dosyaları yok, plan adım 2'de");

  // adım 2 yeniden; kısmi kabul -> (kalanlar) adımı
  const run3 = await startStep(pid, plan.id);
  const partial = s1.slice(0, -1);
  r = await call("POST", `/api/projects/${pid}/runs/${run3.id}/accept`, { nodeIds: [s0[0]] });
  assert.equal(r.status, 400, "adım dışı düğüm reddedilir");
  assert.match(await err(r), /adımın dışında/);
  assert.equal(git(repo, "status", "--porcelain") !== "", true, "reddedilen kabul commit atmadı");
  r = await call("POST", `/api/projects/${pid}/runs/${run3.id}/accept`, { nodeIds: partial });
  assert.equal(r.status, 200, await r.clone().text());
  const acc3 = await j<{ stepPlan: any }>(r);
  assert.equal(acc3.stepPlan.steps.length, N + 1);
  assert.equal(acc3.stepPlan.currentStep, 2);
  assert.equal(acc3.stepPlan.steps[2].title, `${plan.steps[1].title} (kalanlar)`);
  assert.deepEqual(acc3.stepPlan.steps[2].nodes.map((n: any) => n.id), [s1.at(-1)]);
  assert.equal(git(repo, "log", "-1", "--format=%s"), `Adım 2/${N}: ${plan.steps[1].title}`);
  console.log("PASS: kısmi kabul -> '(kalanlar)' adımı araya girdi, plan N+1 adım");

  // kalanlar adımında yine kısmi kabul -> yeni kalanlar adımı, başlıkta tek "(kalanlar)", hiçbir düğüm plandan düşmedi
  const runK = await startStep(pid, plan.id);
  assert.equal(runK.stepIndex, 2);
  r = await call("POST", `/api/projects/${pid}/runs/${runK.id}/accept`, { nodeIds: [] });
  assert.equal(r.status, 200, await r.clone().text());
  const accK = (await j<{ stepPlan: any }>(r)).stepPlan;
  assert.equal(accK.steps.length, N + 2);
  assert.equal(accK.currentStep, 3);
  assert.equal(accK.steps[3].title, accK.steps[2].title, "başlık aynen");
  assert.equal(accK.steps[3].title.split("(kalanlar)").length - 1, 1, "başlıkta tek '(kalanlar)'");
  assert.deepEqual(accK.steps[3].nodes.map((n: any) => n.id), [s1.at(-1)]);
  const inPlan = new Set(accK.steps.flatMap((s: any) => s.nodes.map((n: any) => n.id)));
  for (const n of plan.steps.flatMap((s: any) => s.nodes)) assert.ok(inPlan.has(n.id), `${n.id} plandan düşmedi`);
  console.log("PASS: kalanlar adımında yine kısmi kabul -> yeni kalanlar adımı girdi, tek '(kalanlar)', düğüm düşmedi");

  // kalan adımların hepsi: son kabulde plan done
  let cur = await stepPlan(pid);
  const total = cur.steps.length;
  const versionsBefore = (await versions(pid)).length;
  let guard = 0;
  while (cur) {
    assert.ok(guard++ < 20, "döngü");
    const run = await startStep(pid, cur.id);
    r = await call("POST", `/api/projects/${pid}/runs/${run.id}/accept`, {});
    assert.equal(r.status, 200, await r.clone().text());
    const res = await j<{ stepPlan: any }>(r);
    if (res.stepPlan.status === "done") { assert.equal(res.stepPlan.currentStep, total); assert.ok(res.stepPlan.steps.every((s: any) => s.state === "done")); }
    cur = await stepPlan(pid);
  }
  assert.equal(await stepPlan(pid), null, "GET step-plan: plan bitti, null");
  const finalVersions = await versions(pid);
  assert.ok(finalVersions.length > versionsBefore);
  const wsEnd = await workspace(pid);
  assert.equal(wsEnd.lastCodedVersionId, finalVersions.at(-1)!.id, "son adımda lastCodedVersionId = ucun (son sürüm)");
  assert.equal(wsEnd.plan.added + wsEnd.plan.modified, 0);
  assert.equal(wsEnd.plan.empty, true);
  const stEnd = await statusOf(pid);
  for (const id of [...s0, ...s1]) assert.equal(stEnd[id], "done");
  assert.equal(git(repo, "rev-list", "--count", "HEAD"), String(1 + total), "ilk commit + her adım için bir commit");
  assert.equal(git(repo, "status", "--porcelain"), "");
  r = await call("POST", `/api/projects/${pid}/runs`, {});
  assert.equal(r.status, 400);
  assert.match(await err(r), /kodlanacak iş yok/, "plan bitti: gövdesiz Kodla artık adım planına takılmaz");
  console.log(`PASS: son adım kabul -> plan done (${total} adım), GET null, lastCodedVersionId son sürümde, iş planı 0, ${total} adım commit'i`);

  // === Senaryo 2: bırak ve yeniden plan: done düğümler atlanır ===
  assert.equal((await call("POST", `/api/projects/${pid}/edit`, { ops: modules("n", 2) })).status, 201);
  const lastCodedBefore = (await workspace(pid)).lastCodedVersionId;
  r = await call("POST", `/api/projects/${pid}/step-plan`, {});
  assert.equal(r.status, 201);
  const planB = (await j<{ stepPlan: any }>(r)).stepPlan;
  assert.equal(planB.skippedDone, 0);
  const runB = await startStep(pid, planB.id);
  r = await call("POST", `/api/projects/${pid}/runs/${runB.id}/accept`, {});
  assert.equal(r.status, 200);
  const firstNodes = planB.steps[0].nodes.map((n: any) => n.id) as string[];
  r = await call("DELETE", `/api/projects/${pid}/step-plan`);
  assert.equal(r.status, 200);
  assert.deepEqual(await j(r), { stepPlan: null });
  assert.equal((await workspace(pid)).lastCodedVersionId, lastCodedBefore, "bırakınca lastCodedVersionId değişmez");
  assert.equal(await stepPlan(pid), null);
  assert.equal((await statusOf(pid))[firstNodes[0]], "done", "düğüm durumları kalır");
  r = await call("POST", `/api/projects/${pid}/step-plan`, {});
  assert.equal(r.status, 201);
  const planC = (await j<{ stepPlan: any }>(r)).stepPlan;
  assert.equal(planC.skippedDone, firstNodes.length, "adım 1'in done düğümleri atlandı");
  const inC = planC.steps.flatMap((s: any) => s.nodes.map((n: any) => n.id));
  for (const id of firstNodes) assert.ok(!inC.includes(id));
  assert.equal((await call("DELETE", `/api/projects/${pid}/step-plan`)).status, 200);
  console.log("PASS: bırak -> 200, lastCodedVersionId sabit; yeni plan adım 1'in done düğümlerini atladı (skippedDone > 0)");

  // === Senaryo 3: genel git kimliği olmayan depo -> yedek kimlik ===
  const pid3 = await mkProject("Kimliksiz", [add("k1", "root", "module"), add("k1-a", "k1", "feature")]);
  const repo3 = mkRepo("repo-kimliksiz", false);
  assert.equal((await call("PUT", `/api/projects/${pid3}/workspace`, { path: repo3 })).status, 200);
  const plan3 = (await j<{ stepPlan: any }>(await call("POST", `/api/projects/${pid3}/step-plan`, {}))).stepPlan;
  const run4 = await startStep(pid3, plan3.id);
  r = await call("POST", `/api/projects/${pid3}/runs/${run4.id}/accept`, {});
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(git(repo3, "log", "-1", "--format=%an <%ae>"), "Proje Evrim <proje-evrim@localhost>", "yedek kimlik kullanıldı");
  assert.equal(git(repo3, "status", "--porcelain"), "");
  console.log("PASS: kimliksiz depoda adım kabulü commit attı (yedek kimlik: Proje Evrim)");

  // === Senaryo 4: test komutlu zincir + adım planı: ilk tur kaldı -> düzeltme turu geçti ===
  assert.equal((await call("PUT", "/api/agents/settings", { defaultAgentId: "custom", customCommand: node, customArgs: `${AGENT} --mode tw-fix`, memoryLimitEnabled: false, timeoutSeconds: 60, fixRounds: 3 })).status, 200);
  const accOf = (id: string) => ({ op: "add", kind: "node", item: { id, parentId: id.includes("-") ? id.split("-")[0] : "root", type: id.includes("-") ? "feature" : "module", title: `Düğüm ${id}`, description: "", priority: "medium", status: "planned", acceptance: [`${id} ölçütü`] } });
  const pid4 = await mkProject("Testli adım", ["t1", "t1-a", "t1-b", "t2", "t2-a", "t2-b"].map(accOf));
  const repo4 = mkRepo("repo-testli", true);
  assert.equal((await call("PUT", `/api/projects/${pid4}/workspace`, { path: repo4, testCommand: "node test.mjs", testResultFile: "junit.xml" })).status, 200);
  const plan4 = (await j<{ stepPlan: any }>(await call("POST", `/api/projects/${pid4}/step-plan`, {}))).stepPlan;
  const settle = async () => {
    await waitFor(async () => { const l = await j<{ activeRunId: string | null; activeTestRunId: string | null }>(await call("GET", `/api/projects/${pid4}/runs`)); return !l.activeRunId && !l.activeTestRunId; }, 60000, "zincir bitmedi");
    return (await j<{ runs: any[] }>(await call("GET", `/api/projects/${pid4}/runs`))).runs; // yeniden eskiye
  };
  const head04 = git(repo4, "rev-parse", "HEAD");
  r = await call("POST", `/api/projects/${pid4}/runs`, { planId: plan4.id });
  assert.equal(r.status, 201);
  let runs4 = await settle();
  assert.equal(runs4.length, 2, "ilk tur + 1 düzeltme turu");
  assert.equal(runs4[1].round, 1);
  assert.equal(runs4[0].round, 2);
  assert.equal(runs4[0].parentRunId, runs4[1].id);
  assert.equal(runs4[1].latestTest?.status, "failed");
  assert.equal(runs4[0].latestTest?.status, "passed");
  for (const x of runs4) { assert.equal(x.planId, plan4.id, "çocuk tur planId'yi devralır"); assert.equal(x.stepIndex, 0); }
  assert.equal(runs4[0].startCommit, head04);
  r = await call("POST", `/api/projects/${pid4}/runs/${runs4[0].id}/accept`, {});
  assert.equal(r.status, 200, await r.clone().text());
  const acc4 = await j<{ mode: string; stepPlan: any }>(r);
  assert.equal(acc4.mode, "verified");
  assert.equal(acc4.stepPlan.currentStep, 1);
  assert.equal(git(repo4, "log", "-1", "--format=%s"), `Adım 1/${plan4.steps.length}: ${plan4.steps[0].title}`);
  assert.equal(git(repo4, "status", "--porcelain"), "");
  const st4 = await statusOf(pid4);
  for (const n of plan4.steps[0].nodes.filter((x: any) => x.id.startsWith("t"))) assert.equal(st4[n.id], "verified", `${n.id} verified`);
  const commit4 = git(repo4, "rev-parse", "HEAD");
  // adım 2: bayrak silinir, yine ilk tur kalır, düzeltme geçer; Geri al tüm turları adımın başlangıcına döndürür
  fs.rmSync(path.join(repo4, "fixed.flag"), { force: true });
  r = await call("POST", `/api/projects/${pid4}/runs`, { planId: plan4.id });
  assert.equal(r.status, 201, await r.clone().text());
  runs4 = await settle();
  assert.equal(runs4.length, 4);
  assert.equal(runs4[0].stepIndex, 1);
  assert.equal(runs4[0].startCommit, commit4);
  assert.equal(runs4[1].startCommit, commit4, "başlangıç commit'i ilk turunki");
  assert.notEqual(git(repo4, "rev-parse", "HEAD"), "");
  assert.ok(fs.existsSync(path.join(repo4, `adim-${plan4.steps[1].nodes[0].id}.txt`)));
  r = await call("POST", `/api/projects/${pid4}/runs/${runs4[0].id}/revert`, {});
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(git(repo4, "rev-parse", "HEAD"), commit4);
  assert.equal(git(repo4, "status", "--porcelain"), "");
  assert.ok(!fs.existsSync(path.join(repo4, `adim-${plan4.steps[1].nodes[0].id}.txt`)), "adım 2 dosyaları geri alındı");
  assert.equal((await stepPlan(pid4)).currentStep, 1, "plan adım 2'de kaldı");
  console.log("PASS: test komutlu adım: ilk tur kaldı -> düzeltme turu geçti (planId/stepIndex devralındı), kabul son turdan, commit + verified; Geri al tüm turları adımın başlangıcına döndürdü");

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
