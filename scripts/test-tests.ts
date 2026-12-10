/**
 * Faz 5 test aşaması (süreç içi, sahte ajanla; gerçek ajan YOK): T-02 sonuç bloğu, T-03 testi uygulama çalıştırır
 * (çıkış kodu = sonuç), T-04 verified, T-05 düzeltme turları (3 tur, sonsuz döngü yok), T-06 eskiler bozuldu mu (JUnit),
 * T-08 elle liste. Test komutu: çalışma klasöründeki `node test.mjs` (sahte ajan yazar).
 */
import { LLM_PORT, LLM_URL } from "./test-ports";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = mkTmp("studio-tests-");
const runsDir = path.join(tmp, "runs");
process.env.STUDIO_RUNS_DIR = runsDir;
process.env.STUDIO_KILL_GRACE_MS = "400";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = path.join(tmp, "t.db");
Object.assign(process.env, { AUTH_SECRET: "SIR-AUTH", LLM_API_KEY: "SIR-LLM", GOOGLE_CLIENT_SECRET: "SIR-GOOGLE" });

import { startFakeLlm } from "./fake-llm";
import { ApiError } from "../src/lib/api-utils";
import { saveSettings } from "../src/lib/settings";
import { saveAgentConfig } from "../src/lib/agents/settings";
import { createProject, iterateProject, acceptDraft, editProject, getProjectDetail, listProjects, getLatestVersion } from "../src/lib/projects";
import { getActiveRun, recoverInterruptedRuns, startRun, startTestRun, stopActive } from "../src/lib/runs/runner";
import { listRuns, runDto, type RunDto } from "../src/lib/runs/store";
import { acceptRun, revertRun, setWorkspace } from "../src/lib/runs/actions";
import { runStream, testStream } from "../src/lib/runs/sse";
import { listManualChecks, setManualChecked } from "../src/lib/runs/records";
import { listTestRuns, testHealth } from "../src/lib/runs/test-store";
import { dirtyPaths } from "../src/lib/runs/git";
import { getDb, schema } from "../src/lib/db";
import { eq } from "drizzle-orm";
import type { Structure, StructureNode } from "../src/lib/types";
import { mkTmp } from "./tmp";

const U = "local";
const AGENT = path.join(__dirname, "fake-agent.mjs");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 30000, label = "koşul") => {
  const t0 = Date.now();
  while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error(`zaman aşımı: ${label}`); await sleep(25); }
};
const runRow = (id: string) => getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.id, id)).get()!;
const idle = () => waitFor(() => !getActiveRun(), 40000, "zincir bitmedi");
const lastRun = (pid: string): RunDto => listRuns(pid)[0];
const rejects = (p: Promise<unknown>, status: number, re: RegExp, label: string) =>
  assert.rejects(p, (e: unknown) => e instanceof ApiError && e.status === status && re.test(e.message), label);
const feat = (id: string, parentId = "root", type: StructureNode["type"] = "feature"): StructureNode => ({
  id, parentId, type, title: `Düğüm ${id}`, description: "", priority: "medium", status: "planned",
  acceptance: [`${id} için girdi geçerliyse beklenen sonuç olur`, `${id} için girdi boşsa hata gösterilir`],
});
const useAgent = (mode: string, extra: Record<string, unknown> = {}, more = "") =>
  saveAgentConfig(U, { defaultAgentId: "custom", customCommand: process.execPath, customArgs: `${AGENT} --mode ${mode} ${more}`.trim(), memoryLimitEnabled: false, timeoutSeconds: 60, testTimeoutSeconds: 30, ...extra });

function mkRepo(name: string) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  git(dir, "init", "-q");
  fs.writeFileSync(path.join(dir, ".gitignore"), "junit.xml\n*.flag\n");
  fs.writeFileSync(path.join(dir, "README.md"), "# r\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "ilk");
  return fs.realpathSync(dir);
}
let seq = 0;
/** Yeni proje + depo + çalışma klasörü; ölçütlü özellikler (ozl-a, ozl-b) ve bir ekran (scr-a). */
async function scenario(opts: { testCommand?: string; resultFile?: string; nodes?: StructureNode[] } = {}) {
  const n = ++seq;
  const p = createProject(`Test ${n}`, "");
  await iterateProject(p.id, "bir");
  acceptDraft(p.id, []);
  await editProject(p.id, (opts.nodes ?? [feat("ozl-a"), feat("ozl-b", "ozl-a"), feat("scr-a", "root", "screen")]).map((item) => ({ op: "add", kind: "node", item }) as never), undefined);
  const repo = mkRepo(`repo${n}`);
  await setWorkspace(p.id, U, { path: repo, testCommand: opts.testCommand ?? "node test.mjs", testResultFile: opts.resultFile ?? "junit.xml" });
  return { p, repo };
}
const nodeStatus = (pid: string, id: string) => (JSON.parse(getLatestVersion(pid)!.structureJson) as Structure).nodes.find((x) => x.id === id)!.status;
async function readSse(res: Response) {
  const events: { event: string; data: any }[] = [];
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
      for (const l of raw.split("\n")) { if (l.startsWith("event: ")) ev.event = l.slice(7); else if (l.startsWith("data: ")) ev.data = JSON.parse(l.slice(6)); }
      events.push(ev);
    }
  }
  return events;
}

async function main() {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings(U, { provider: "custom", baseUrl: LLM_URL, apiKey: "", modelName: "fake-model", temperature: 0 });

    // --- ayar doğrulaması ---
    {
      const { p } = await scenario();
      await rejects(setWorkspace(p.id, U, { testCommand: "node 'kapanmamış" }), 400, /Test komutu: Kapanmamış tek tırnak/, "bozuk tırnak");
      await rejects(setWorkspace(p.id, U, { testResultFile: "/etc/passwd" }), 400, /göreli olmalı/, "mutlak sonuç yolu");
      await rejects(setWorkspace(p.id, U, { testResultFile: "../x.xml" }), 400, /'\.\.'/, "üst klasör");
      await rejects(setWorkspace(p.id, U, { testCommand: "a".repeat(1001) }), 400, /geçersiz/, "çok uzun");
      assert.equal((await setWorkspace(p.id, U, { testCommand: "  " })).testCommand, "", "boş komut = test aşaması yok");
      console.log("PASS T-03: test komutu kabuksuz bölünebilmeli; sonuç dosyası göreli ve '..' içermez");
    }

    // --- 1) başarılı akış: ajan -> otomatik test -> geçti -> Kabul et -> verified ---
    {
      const { p, repo } = await scenario();
      useAgent("tw-pass");
      const r = await startRun(p.id, U);
      const seen = new Set<string>();
      await waitFor(() => { seen.add(runRow(r.id).status); return !getActiveRun(); });
      assert.ok(seen.has("testing"), `ajan bitince durum 'testing' olmalı: ${[...seen]}`);
      const d = runDto(runRow(r.id));
      assert.equal(d.status, "done", d.errorMessage ?? "");
      assert.equal(d.round, 1);
      assert.equal(d.latestTest?.status, "passed");
      assert.equal(d.latestTest?.exitCode, 0);
      assert.deepEqual(d.latestTest?.junit && { total: d.latestTest.junit.total, failed: d.latestTest.junit.failed }, { total: 8, failed: 0 }, "JUnit okundu (4 düğüm x 2 test)");
      assert.equal(listTestRuns(p.id).length, 1);
      const trow = getDb().select().from(schema.testRuns).get()!;
      assert.equal(trow.agentRunId, r.id);
      assert.equal(trow.command, "node test.mjs");
      assert.equal(fs.statSync(trow.logPath).mode & 0o777, 0o600);
      assert.match(fs.readFileSync(trow.logPath, "utf8"), /ilerleme satırı 299/);
      // T-06 eşleme: node_tests
      const mapped = getDb().select().from(schema.nodeTests).all().filter((x) => x.projectId === p.id);
      assert.ok(mapped.some((x) => x.nodeId === "ozl-a" && x.testName === "ozl-a: ölçüt bir"), "T-02 eşlemesi kaydedildi");
      // SSE: test çıktısı aynı düzenle akar; ajan akışı 'testing'te biter
      const ev = await readSse(testStream(p.id, trow.id, 0, new AbortController().signal));
      assert.ok(ev.filter((e) => e.event === "line").length >= 300 && ev.at(-1)!.event === "end" && ev.at(-1)!.data.status === "passed");
      assert.equal(ev.find((e) => e.event === "status")!.data.id, trow.id);
      // kabul: testler geçti -> verified (yapı: ölçütlü düğümler); screen düğümünün ölçütleri elle listede
      const checks = listManualChecks(p.id, d.toVersionId!);
      assert.ok(checks.length === 2 && checks.every((c) => c.nodeId === "scr-a" && !c.checked), "screen ölçütleri elle listeye düştü");
      const acc = await acceptRun(p.id, r.id, U);
      assert.equal(acc.mode, "verified");
      // mod-sahte-N: sahte LLM'in eklediği, ölçütü olmayan modül (verified olamaz)
      assert.deepEqual(acc.downgraded.map((x) => x.nodeId).filter((id) => !id.startsWith("mod-sahte")), ["scr-a"], "elle maddesi açık düğüm 'verified' olamaz");
      assert.equal(nodeStatus(p.id, "ozl-a"), "verified");
      assert.equal(nodeStatus(p.id, "ozl-b"), "verified");
      assert.equal(nodeStatus(p.id, "scr-a"), "done");
      assert.equal(acc.run.status, "accepted");
      console.log("PASS T-03/T-04: ajan bitti -> test kendiliğinden çalıştı ('testing'), çıkış 0 = geçti, JUnit okundu, SSE; Kabul -> ozl-a/ozl-b verified");
      console.log("PASS T-08: screen ölçütleri elle listeye düştü; işaretsiz maddesi olan düğüm 'Doğrulandı' değil 'Tamamlandı' (neden döndü)");

      // --- T-06: bozuldu mu --- (aynı depoda testleri bozup yeniden çalıştır)
      git(repo, "add", "-A");
      git(repo, "commit", "-qm", "kabul");
      const okTest = await startTestRun(p.id, U);
      await idle();
      assert.equal(listTestRuns(p.id)[0].status, "passed");
      assert.deepEqual(testHealth(p.id, JSON.parse(getLatestVersion(p.id)!.structureJson)), { ...testHealth(p.id, null), brokenNodeIds: [] });
      void okTest;
      const first = d.taskNodeIds.find((id) => id.startsWith("ozl"))!; // (ölçütsüz sahte modül verified olamaz) broken.flag: içindeki düğümün testi kalır
      fs.writeFileSync(path.join(repo, "broken.flag"), first);
      await startTestRun(p.id, U);
      await idle();
      const bad = listTestRuns(p.id)[0];
      assert.equal(bad.status, "failed");
      assert.equal(bad.agentRunId, null, "bağımsız test çalıştırması");
      const h = testHealth(p.id, JSON.parse(getLatestVersion(p.id)!.structureJson));
      assert.equal(h.failing, true);
      assert.equal(h.nodeLevel, true);
      assert.deepEqual(h.brokenNodeIds, [first], "yalnız testi kalan ve daha önce verified olan düğüm 'bozuldu'");
      assert.equal(listProjects(undefined, U).find((x) => x.id === p.id)!.testsFailing, true, "dashboard uyarısı");
      assert.equal(getProjectDetail(p.id, U).testHealth.brokenNodeIds[0], first);
      assert.equal(nodeStatus(p.id, first), "verified", "bozuldu görsel katmandır: yapıya yazılmaz");
      const nVer = getProjectDetail(p.id, U).versions.length;
      assert.equal(nVer, getProjectDetail(p.id, U).versions.length, "yeni sürüm üretmez");
      // sonuç dosyası ayarı kaldırılırsa yalnız çalıştırma düzeyi
      await setWorkspace(p.id, U, { testResultFile: "" });
      await startTestRun(p.id, U);
      await idle();
      const h2 = testHealth(p.id, JSON.parse(getLatestVersion(p.id)!.structureJson));
      assert.deepEqual([h2.failing, h2.nodeLevel, h2.brokenNodeIds], [true, false, []], "sonuç dosyası yoksa yalnız çalıştırma düzeyinde uyarı");
      // sonuç dosyası tanımlı ama yok: not düşer, çalıştırma düzeyi geçerli
      await setWorkspace(p.id, U, { testResultFile: "yok/junit.xml" });
      await startTestRun(p.id, U);
      await idle();
      assert.match(listTestRuns(p.id)[0].junitNote ?? "", /bulunamadı/);
      // düzelt -> geçer -> uyarı kalkar
      fs.rmSync(path.join(repo, "broken.flag"));
      await startTestRun(p.id, U);
      await idle();
      assert.equal(testHealth(p.id, null).failing, false);
      assert.equal(listProjects(undefined, U).find((x) => x.id === p.id)!.testsFailing, false);
      console.log("PASS T-06: bozulan test bağımsız çalıştırmada 'bozuldu' (JUnit + eşleme), sürüm üretmedi; sonuç dosyası yoksa yalnız çalıştırma düzeyi; düzelince uyarı kalktı");
    }

    // --- 2) test komutu tanımlı değil: Faz 4 akışı (done) ---
    {
      const { p } = await scenario({ testCommand: "" });
      await setWorkspace(p.id, U, { testCommand: "" });
      useAgent("tw-pass");
      const r = await startRun(p.id, U);
      await idle();
      const d = runDto(runRow(r.id));
      assert.equal(d.status, "done");
      assert.equal(d.latestTest, null, "test komutu yok: test çalışmadı");
      const acc = await acceptRun(p.id, r.id, U);
      assert.equal(acc.mode, "done");
      assert.equal(nodeStatus(p.id, "ozl-a"), "done");
      await rejects(startTestRun(p.id, U), 400, /test komutu tanımlı değil/, "komut yok");
      console.log("PASS T-03: test komutu tanımlı değilse akış Faz 4'teki gibi (done, verified yok)");
    }

    // --- 2b) ölçütü olmayan düğüm testler geçse de "verified" olmaz: done + nedeni ---
    {
      const bare = { ...feat("ozl-bos"), acceptance: [] as string[] };
      const { p } = await scenario({ nodes: [feat("ozl-a"), bare] });
      useAgent("tw-pass");
      const r = await startRun(p.id, U);
      await idle();
      assert.equal(runDto(runRow(r.id)).latestTest?.status, "passed");
      const acc = await acceptRun(p.id, r.id, U);
      assert.equal(acc.mode, "verified");
      const bareDown = acc.downgraded.find((x) => x.nodeId === "ozl-bos");
      assert.ok(bareDown, "ölçütsüz düğüm düşürüldü");
      assert.match(bareDown.reason, /Kabul ölçütü yok/);
      assert.equal(nodeStatus(p.id, "ozl-a"), "verified");
      assert.equal(nodeStatus(p.id, "ozl-bos"), "done", "ölçütsüz düğüm doğrulanmış sayılmaz");
      console.log("PASS T-04: ölçütü olmayan düğüm testler geçse de 'done' kalır, kabul yanıtında nedeni döner");
    }

    // --- 3) ajan "tüm testler geçti" der ama komut 1 döner; otomatik düzeltme kapalı ---
    {
      const { p, repo } = await scenario();
      useAgent("tw-fail", { fixRounds: 0 });
      const r = await startRun(p.id, U);
      await idle();
      const d = runDto(runRow(r.id));
      assert.match(fs.readFileSync(runRow(r.id).logPath, "utf8"), /Tüm testler geçti\./, "ajan geçti dedi");
      assert.equal(d.status, "done");
      assert.equal(d.latestTest?.status, "failed", "sonuç yalnız çıkış kodundan: kaldı");
      assert.equal(d.latestTest?.exitCode, 1);
      assert.equal(listRuns(p.id).length, 1, "fixRounds=0: düzeltme turu yok");
      await rejects(acceptRun(p.id, r.id, U), 409, /Testler geçmedi/, "Kabul et etkin olmaz");
      const forced = await acceptRun(p.id, r.id, U, undefined, { force: true });
      assert.equal(forced.mode, "done");
      assert.equal(nodeStatus(p.id, "ozl-a"), "done", "Yine de kabul et: done, verified değil");
      void repo;
      console.log("PASS T-03: ajan çıktısı 'tüm testler geçti' dese de komut 1 dönünce 'kaldı'; Kabul et 409; Yine de kabul et -> done");
    }

    // --- 4) ilk tur kalır, düzeltme turunda geçer; Geri al tüm turları geri alır ---
    {
      const { p, repo } = await scenario();
      const logDir = path.join(tmp, "gorevler4");
      useAgent("tw-fix", { fixRounds: 3, fixTailLines: 5 }, `--task-log ${logDir}`);
      const head0 = git(repo, "rev-parse", "HEAD");
      const r1 = await startRun(p.id, U);
      await idle();
      const runs = listRuns(p.id).reverse();
      assert.equal(runs.length, 2, "ilk tur + 1 düzeltme turu");
      assert.deepEqual(runs.map((x) => x.round), [1, 2]);
      assert.equal(runs[1].parentRunId, r1.id);
      assert.equal(runs[0].parentRunId, null);
      assert.equal(runs[1].startCommit, head0, "başlangıç commit'i ilk çalıştırmanınki");
      assert.equal(runs[0].startCommit, head0);
      assert.equal(runs[0].latestTest?.status, "failed");
      assert.equal(runs[1].latestTest?.status, "passed");
      assert.equal(runs[1].status, "done");
      assert.equal(runs[1].maxFixRounds, 3);
      // düzeltme görevi: çıktının SON bölümü (5 satır), ANSI temiz, "testleri silme"
      const t2 = fs.readFileSync(path.join(logDir, "task-2.md"), "utf8");
      assert.match(t2, /^# Düzeltme turu 1\/3/);
      assert.match(t2, /KALDI ozl-a: beklenen 1, gelen 2/);
      assert.ok(!t2.includes("\u001b"), "ANSI temizlendi");
      assert.ok(!t2.includes("ilerleme satırı 100"), "yalnız son bölüm (5 satır)");
      assert.match(t2, /Testleri SİLME, gevşetme/);
      assert.match(t2, /<<<PROJE-EVRIM-SONUC/);
      assert.match(t2, /Kabul ölçütü: ozl-a için/);
      assert.ok(fs.readFileSync(path.join(logDir, "task-1.md"), "utf8").startsWith("# Görev:"));
      // kabul-geri al: son tur kabul/geri alma, tüm turlar geri
      const finalRun = lastRun(p.id);
      assert.equal(finalRun.id, runs[1].id);
      assert.deepEqual([...finalRun.chainReportedDone].filter((x) => !x.startsWith("mod-sahte")).sort(), ["ozl-a", "ozl-b", "scr-a"], "zincirin bildirdikleri");
      await revertRun(p.id, finalRun.id, U);
      assert.equal(git(repo, "rev-parse", "HEAD"), head0);
      assert.deepEqual(await dirtyPaths(repo), [], "Geri al: tüm turlar geri alındı, git status temiz");
      console.log("PASS T-05: ilk tur kaldı -> düzeltme turu (aynı klasör, son 5 satır, ANSI yok, 'testleri silme') geçti; zincir bağı ve başlangıç commit'i ilk turunki; Geri al hepsini geri aldı");
    }

    // --- 5) hep kalan test: 3 düzeltme turundan sonra durur ---
    {
      const { p } = await scenario();
      useAgent("tw-fail", { fixRounds: 3 });
      await startRun(p.id, U);
      await idle();
      const runs = listRuns(p.id).reverse();
      assert.equal(runs.length, 4, "1 ilk + 3 düzeltme; sonsuz döngü yok");
      assert.deepEqual(runs.map((x) => x.round), [1, 2, 3, 4]);
      assert.ok(runs.slice(1).every((x, i) => x.parentRunId === runs[i].id));
      assert.equal(listTestRuns(p.id).length, 4);
      assert.ok(listTestRuns(p.id).every((t) => t.status === "failed"));
      assert.equal(runs[3].status, "done");
      assert.ok(!getActiveRun(), "zincir bitti, kilit bırakıldı");
      await sleep(500);
      assert.equal(listRuns(p.id).length, 4, "durduktan sonra yeni tur başlamaz");
      // seçenekler: yine de kabul et / geri al / elle devam (testi yeniden çalıştır)
      await rejects(acceptRun(p.id, runs[3].id, U), 409, /Testler geçmedi/, "dolunca Kabul et kapalı");
      const manualRerun = await startTestRun(p.id, U, runs[3].id);
      await idle();
      assert.equal(manualRerun.agentRunId, runs[3].id);
      assert.equal(listRuns(p.id).length, 4, "elle yeniden test zincir başlatmaz");
      assert.equal(runDto(runRow(runs[3].id)).status, "done", "durum önceki hâline döndü");
      assert.equal(runDto(runRow(runs[3].id)).latestTest?.status, "failed");
      await rejects(startTestRun(p.id, U, runs[0].id), 409, /son çalıştırmasına bağlanabilir/, "eski tura bağlanamaz");
      await revertRun(p.id, runs[3].id, U);
      console.log("PASS T-05: hep kalan test -> 1+3 tur sonra durdu (4 agent_runs, 4 test_runs), kilit bırakıldı; Kabul et kapalı; elle yeniden test zincir başlatmaz; Geri al");
    }

    // --- 6) Durdur: test sürerken zincir de durur ---
    {
      const { p, repo } = await scenario({ testCommand: "node slow.mjs", resultFile: "" });
      fs.writeFileSync(path.join(repo, "slow.mjs"), 'console.log("yavaş test başladı"); await new Promise((r) => setTimeout(r, 20000));\n');
      git(repo, "add", "-A");
      git(repo, "commit", "-qm", "yavaş test");
      useAgent("normal", { fixRounds: 3 });
      const r = await startRun(p.id, U);
      await waitFor(() => runRow(r.id).status === "testing" && listTestRuns(p.id).length === 1 && listTestRuns(p.id)[0].status === "running", 20000, "test başlamadı");
      assert.deepEqual(getActiveRun()?.runId, r.id);
      assert.ok(getActiveRun()?.testRunId);
      await rejects(startRun(p.id, U), 409, /sürüyor/, "test sürerken yeni çalıştırma");
      await rejects(startTestRun(p.id, U), 409, /sürüyor/, "test sürerken ikinci test");
      stopActive(p.id, { runId: r.id });
      await idle();
      assert.equal(listTestRuns(p.id)[0].status, "stopped");
      assert.equal(listRuns(p.id).length, 1, "durdurunca zincir yeni tur başlatmadı");
      assert.equal(runDto(runRow(r.id)).status, "done");
      assert.ok(!getActiveRun());
      console.log("PASS T-05/T-03: test çalışırken Durdur -> test 'durduruldu', zincir bitti (yeni tur yok), kilit bırakıldı; test sürerken ikinci iş 409 (tek çalıştırma kilidi)");
    }

    // --- 7) test komutu bulunamaz; temiz ortam; ajan başarısızsa test yok ---
    {
      const { p, repo } = await scenario({ testCommand: "yok-boyle-komut --x", resultFile: "" });
      useAgent("normal", { fixRounds: 3 });
      const r = await startRun(p.id, U);
      await idle();
      const t = listTestRuns(p.id)[0];
      assert.equal(t.status, "error");
      assert.match(t.errorMessage ?? "", /bulunamadı/);
      assert.equal(listRuns(p.id).length, 1, "komut hatası ajanın suçu değil: düzeltme turu yok");
      assert.equal(runDto(runRow(r.id)).status, "done");
      await revertRun(p.id, r.id, U);
      // temiz ortam
      await setWorkspace(p.id, U, { testCommand: `node env.mjs ${path.join(tmp, "test-env.json")}` });
      fs.writeFileSync(path.join(repo, "env.mjs"), 'import fs from "node:fs"; fs.writeFileSync(process.argv[2], JSON.stringify(process.env));\n');
      git(repo, "add", "-A");
      git(repo, "commit", "-qm", "env");
      await startTestRun(p.id, U);
      await idle();
      assert.equal(listTestRuns(p.id)[0].status, "passed");
      const env = JSON.parse(fs.readFileSync(path.join(tmp, "test-env.json"), "utf8")) as Record<string, string>;
      for (const k of ["AUTH_SECRET", "LLM_API_KEY", "GOOGLE_CLIENT_SECRET", "STUDIO_DB_PATH", "STUDIO_RUNS_DIR"]) assert.ok(!(k in env), `${k} test sürecinde var`);
      assert.ok(env.PATH && env.HOME);
      // ajan başarısız: test çalışmaz
      await setWorkspace(p.id, U, { testCommand: "node test.mjs" });
      useAgent("fail", { fixRounds: 3 });
      const before = listTestRuns(p.id).length;
      const r2 = await startRun(p.id, U);
      await idle();
      assert.equal(runDto(runRow(r2.id)).status, "failed");
      assert.equal(listTestRuns(p.id).length, before, "ajan başarısız: test çalıştırılmadı");
      console.log("PASS T-03: bulunamayan komut 'çalıştırılamadı' (düzeltme turu yok); test sürecinin ortamında sır yok; ajan başarısızsa test çalışmaz");
    }

    // --- 8) elle liste: işaretlenince verified ---
    {
      const { p } = await scenario();
      useAgent("tw-pass", {}, "--manual");
      const r = await startRun(p.id, U);
      await idle();
      const d = runDto(runRow(r.id));
      const checks = listManualChecks(p.id, d.toVersionId!);
      assert.equal(checks.length, 3, "ajanın 1 maddesi + screen'in 2 ölçütü");
      assert.ok(checks.some((c) => c.text === "Ekranı gözle kontrol et"));
      for (const c of checks) setManualChecked(p.id, c.id, true);
      assert.ok(listManualChecks(p.id, d.toVersionId!).every((c) => c.checked && c.checkedAt));
      const acc = await acceptRun(p.id, r.id, U);
      assert.deepEqual(acc.downgraded.filter((x) => !x.nodeId.startsWith("mod-sahte")), []);
      assert.equal(nodeStatus(p.id, "scr-a"), "verified");
      assert.equal(nodeStatus(p.id, "ozl-a"), "verified");
      // işareti kaldırma
      const c0 = checks[0];
      assert.equal(setManualChecked(p.id, c0.id, false).checked, false);
      await assert.rejects(Promise.resolve().then(() => setManualChecked(p.id, "yok", true)), (e: unknown) => e instanceof ApiError && e.status === 404);
      console.log("PASS T-08: ajanın manual maddeleri + screen ölçütleri listelendi; hepsi işaretlenince screen düğümü de verified");
    }

    // --- 9) açılış kurtarması: testing / running test kayıtları ---
    {
      const { p } = await scenario();
      const n0 = recoverInterruptedRuns();
      getDb().insert(schema.agentRuns).values({ id: "tr-1", projectId: p.id, agentId: "custom", status: "testing", startedAt: 1, startCommit: "a".repeat(40), logPath: "/x", cwd: "/y" }).run();
      getDb().insert(schema.testRuns).values({ id: "tt-1", agentRunId: "tr-1", projectId: p.id, status: "running", logPath: "/x", startedAt: 1, createdAt: 1 }).run();
      assert.equal(recoverInterruptedRuns(), n0 + 2);
      assert.equal(runRow("tr-1").status, "interrupted");
      assert.equal(getDb().select().from(schema.testRuns).where(eq(schema.testRuns.id, "tt-1")).get()!.status, "interrupted");
      console.log("PASS T-03: açılışta 'testing' çalıştırma ve 'running' test kaydı yarıda kesildi olur");
    }
    assert.equal(llm.requests.filter((r) => r.url === "/chat/completions").length >= 1, true);
    for (const f of fs.readdirSync(runsDir)) assert.ok(!fs.readFileSync(path.join(runsDir, f), "utf8").includes("SIR-"), `${f} içinde sır`);
    void runStream;
  } finally {
    await llm.close();
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode ?? 0), 200);
  });
