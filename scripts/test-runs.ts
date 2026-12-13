/**
 * Faz 4 çalıştırıcı testleri (süreç içi, sahte ajanla; gerçek ajan YOK): K-02 çalıştırıcı, K-03 güvenlik ağı,
 * K-04 kayıt ve akış, K-07 kabul / geri al. Sahte ajan: scripts/fake-agent.mjs.
 */
import { LLM_PORT, LLM_URL } from "./ports";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = mkTmp("studio-runs-");
const runsDir = path.join(tmp, "runs");
process.env.STUDIO_RUNS_DIR = runsDir;
process.env.STUDIO_KILL_GRACE_MS = "400";
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = path.join(tmp, "t.db");
Object.assign(process.env, { AUTH_SECRET: "SIR-AUTH", LLM_API_KEY: "SIR-LLM", GOOGLE_CLIENT_SECRET: "SIR-GOOGLE" });

import { startFakeLlm } from "./fake-llm";
import { ApiError } from "../src/lib/api-utils";
import { saveSettings } from "../src/lib/settings";
import { saveAgentConfig, getAgentConfig } from "../src/lib/agents/settings";
import { createProfile } from "../src/lib/agents/profiles";
import { createProject, iterateProject, acceptDraft, editProject, getVersions } from "../src/lib/projects";
import { getActiveRun, startRun, stopActiveRun } from "../src/lib/runs/runner";
import { getRunRow, runDto, listRuns, type RunDto } from "../src/lib/runs/store";
import { acceptRun, revertRun, runFileDiff, runFiles, setWorkspace, getWorkspace } from "../src/lib/runs/actions";
import { runStream } from "../src/lib/runs/sse";
import { dirtyPaths, headCommit } from "../src/lib/runs/git";
import { getDb, schema } from "../src/lib/db";
import { eq } from "drizzle-orm";
import type { StructureNode } from "../src/lib/types";
import { mkTmp } from "./tmp";

const U = "local";
const AGENT = path.join(__dirname, "fake-agent.mjs");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 15000, label = "koşul") => {
  const t0 = Date.now();
  while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error(`zaman aşımı: ${label}`); await sleep(50); }
};
const runRow = (id: string) => getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.id, id)).get()!;
const finish = async (id: string, ms = 15000): Promise<RunDto> => { await waitFor(() => runRow(id).status !== "running" && !getActiveRun(), ms, `çalıştırma bitmedi (${runRow(id).status})`); return runDto(runRow(id)); };
const node = (id: string, parentId = "root"): StructureNode => ({ id, parentId, type: "feature", title: `Özellik ${id}`, description: "", priority: "medium", status: "planned" });
const useAgent = (args: string, extra: Record<string, unknown> = {}) =>
  saveAgentConfig(U, { defaultAgentId: "custom", customCommand: process.execPath, customArgs: `${AGENT} ${args}`, memoryLimitEnabled: false, timeoutSeconds: 60, ...extra });
const rejects = (p: Promise<unknown>, status: number, re: RegExp, label: string) =>
  assert.rejects(p, (e: unknown) => e instanceof ApiError && e.status === status && re.test(e.message), label);

function mkRepo(name: string) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  git(dir, "init", "-q");
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules/\n");
  fs.writeFileSync(path.join(dir, "README.md"), "# r\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "ilk");
  return fs.realpathSync(dir);
}

async function readSse(res: Response, until?: (ev: { event: string; data: any; id?: string }) => boolean) {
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
      if (until?.(ev)) { await reader.cancel(); return events; }
    }
  }
  return events;
}

async function main() {
  const llm = await startFakeLlm(LLM_PORT);
  try {
    saveSettings(U, { provider: "custom", baseUrl: LLM_URL, apiKey: "", modelName: "fake-model", temperature: 0 });
    const p = createProject("Kodla", "");
    await iterateProject(p.id, "bir");
    acceptDraft(p.id, []);
    await editProject(p.id, [{ op: "add", kind: "node", item: node("ozl-a") }, { op: "add", kind: "node", item: node("ozl-b", "ozl-a") }], undefined);
    const repo = mkRepo("repo");
    const outside = path.join(tmp, "out"); // ajan çıktı dosyaları depo DIŞINDA
    fs.mkdirSync(outside);

    // --- ön koşullar ---
    await rejects(startRun(p.id, U), 400, /çalışma klasörünü tanımlayın/, "klasör yok");
    await rejects(setWorkspace(p.id, U, { path: "/etc" }), 400, /Sistem klasörü/, "yasak yol");
    await rejects(setWorkspace(p.id, U, { agentId: "yok" }), 400, /Bilinmeyen/, "bilinmeyen ajan");
    await rejects(setWorkspace(p.id, U, {}), 400, /gerekli/, "yol yok");
    await setWorkspace(p.id, U, { path: repo });
    assert.equal(getWorkspace(p.id, U)!.path, repo);
    // ajan kurulu değil
    saveAgentConfig(U, { defaultAgentId: "claude-code", commandPaths: { "claude-code": "/yok/claude" }, memoryLimitEnabled: false });
    await rejects(startRun(p.id, U), 400, /Claude Code bu bilgisayarda bulunamadı/, "kurulu değil");
    saveAgentConfig(U, { defaultAgentId: "codex", memoryLimitEnabled: false });
    if (!(await (await import("../src/lib/agents")).getAdapter("codex")!.detect()).installed) await rejects(startRun(p.id, U), 400, /codex/, "kurulu değil + ipucu");
    // Özel komut komutsuz varsayılan olarak kaydedilemez; projede seçilebilir (Kodla panelinde kilitli değil) ve çalıştırma anlaşılır iletiyle reddedilir.
    assert.throws(() => saveAgentConfig(U, { defaultAgentId: "custom", customCommand: "", customArgs: "", memoryLimitEnabled: false }), /Özel komut seçildi ama Komut alanı boş/);
    saveAgentConfig(U, { defaultAgentId: "claude-code", customCommand: "", customArgs: "", memoryLimitEnabled: false });
    await setWorkspace(p.id, U, { agentId: "custom" });
    await rejects(startRun(p.id, U), 400, /Özel komut bu bilgisayarda bulunamadı/, "özel komut boş");
    await setWorkspace(p.id, U, { agentId: null });
    assert.equal(listRuns(p.id).length, 0, "reddedilen başlatma kayıt bırakmaz");
    console.log("PASS K-02a: kurulu olmayan ajan ve boş özel komut başlamaz, ipucu verir");

    // kirli çalışma ağacı
    useAgent(`--mode env --env-out ${outside}/env.json`);
    fs.writeFileSync(path.join(repo, "kirli.txt"), "k");
    fs.writeFileSync(path.join(repo, "README.md"), "# değişti\n");
    await rejects(startRun(p.id, U), 409, /kaydedilmemiş değişiklikler.*(kirli\.txt|README\.md)/, "kirli ağaç");
    git(repo, "checkout", "--", "README.md");
    fs.rmSync(path.join(repo, "kirli.txt"));
    // hiç commit yok
    const bos = path.join(tmp, "bos");
    fs.mkdirSync(bos);
    git(bos, "init", "-q");
    const pb = createProject("Boş depo", "");
    await iterateProject(pb.id, "x");
    acceptDraft(pb.id, []);
    await setWorkspace(pb.id, U, { path: bos });
    await rejects(startRun(pb.id, U), 400, /hiç commit yok/, "commit yok");
    console.log("PASS K-03: kirli çalışma ağacı (dosya adı iletide) ve commit'siz depo başlamaz");

    // --- normal çalıştırma: ortam, görev dosyası, sonuç bloğu ---
    const head0 = git(repo, "rev-parse", "HEAD");
    const r1 = await startRun(p.id, U);
    assert.equal(r1.status, "running");
    assert.equal(r1.startCommit, head0);
    assert.ok(getActiveRun());
    const d1 = await finish(r1.id);
    assert.equal(d1.status, "done", d1.errorMessage ?? "");
    assert.equal(d1.exitCode, 0);
    const envDump = JSON.parse(fs.readFileSync(path.join(outside, "env.json"), "utf8")) as Record<string, string>;
    for (const k of ["AUTH_SECRET", "LLM_API_KEY", "GOOGLE_CLIENT_SECRET", "STUDIO_DB_PATH", "STUDIO_RUNS_DIR"]) assert.ok(!(k in envDump), `${k} çocuk süreçte var`);
    assert.ok(!JSON.stringify(envDump).includes("SIR-"), "sır değerleri çocuk süreçte yok");
    assert.ok(envDump.PATH && envDump.HOME);
    assert.deepEqual(d1.reportedDone.sort(), ["mod-sahte-1", "ozl-a", "ozl-b"], "yalnız görevde geçen kimlikler; uydurma ve bağlam düğümü (root) yok sayıldı");
    assert.deepEqual(d1.taskNodeIds.sort(), ["mod-sahte-1", "ozl-a", "ozl-b"]);
    assert.equal(d1.reportedNotes, "sahte ajan");
    const row1 = runRow(r1.id);
    assert.equal(fs.statSync(row1.logPath).mode & 0o777, 0o600, "log dosyası mod 600");
    assert.ok(!fs.readdirSync(runsDir).some((f) => f.endsWith(".task.md")), "görev dosyası silindi");
    assert.match(fs.readFileSync(row1.logPath, "utf8"), /görev okundu: # Görev: Kodla/);
    assert.ok(d1.endCommit === head0);
    // değişen dosyalar (git diff + izlenmeyen)
    const files = await runFiles(p.id, r1.id, U);
    assert.deepEqual(files.map((f) => f.path).sort(), ["ajan-notu.txt", "src/ajan-ciktisi.txt"]);
    assert.ok(files.every((f) => f.status === "?" && f.added! >= 1));
    assert.match((await runFileDiff(p.id, r1.id, U, "src/ajan-ciktisi.txt")).diff, /\+görev \d+ bayt/);
    for (const bad of ["../out/env.json", "../../etc/passwd", "/etc/passwd"]) await rejects(runFileDiff(p.id, r1.id, U, bad), 400, /Geçersiz|depo dışında/, `diff yolu ${bad}`);
    console.log("PASS K-02/K-04: sahte ajan çalıştı; AUTH_SECRET/LLM_API_KEY çocukta yok; görev dosyası silindi, log mod 600; sonuç bloğu ayrıştı; dosya listesi ve fark; ../ reddedildi");

    // SSE: tüm çıktı + kaldığı yerden devam
    const all = await readSse(runStream(p.id, r1.id, 0, new AbortController().signal));
    const lines = all.filter((e) => e.event === "line");
    assert.ok(lines.length >= 4 && all.at(-1)!.event === "end" && all.at(-1)!.data.status === "done");
    assert.ok(lines.some((l) => l.data.text.startsWith("görev okundu")));
    const mid = lines[1];
    const resumed = await readSse(runStream(p.id, r1.id, Number(mid.id), new AbortController().signal));
    assert.deepEqual(resumed.filter((e) => e.event === "line").map((e) => e.data.text), lines.slice(2).map((e) => e.data.text), "offset'ten devam: tekrar ve eksik yok");
    assert.equal(all.find((e) => e.event === "status")!.data.id, r1.id);
    console.log("PASS K-04: SSE akışı ve offset ile yeniden bağlanma");

    // --- kabul (K-07) ---
    const nVer = getVersions(p.id).length;
    await rejects(acceptRun(p.id, r1.id, U, ["yok-boyle"]), 400, /Planda olmayan/, "bilinmeyen düğüm");
    const acc = await acceptRun(p.id, r1.id, U);
    assert.equal(acc.run.status, "accepted");
    assert.ok(acc.version);
    assert.equal(getVersions(p.id).length, nVer + 1);
    const st = Object.fromEntries(acc.version!.structure.nodes.map((n) => [n.id, n.status]));
    assert.equal(st["ozl-a"], "done");
    assert.equal(st["ozl-b"], "done");
    assert.equal(st["root"], "planned", "kök bildirilmedi (görevde yoktu)");
    assert.equal(llm.requests.filter((r) => r.url === "/chat/completions").length >= 1, true);
    assert.equal(getWorkspace(p.id, U)!.lastCodedVersionId, acc.version!.id);
    await rejects(acceptRun(p.id, r1.id, U), 409, /karara bağlanmamış/, "ikinci kabul");
    await rejects(revertRun(p.id, r1.id, U), 409, /geri alınamaz/, "kabulden sonra geri al");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "kabul edilen iş");
    await rejects(startRun(p.id, U), 400, /kodlanacak iş yok/, "plan değişmedi");
    console.log("PASS K-07: kabul -> seçili düğümler 'done', tek yeni sürüm, last_coded güncel; ikinci kabul 409; plan değişmeyince 'iş yok'");

    // --- ajan commit atar, sonra geri al ---
    await editProject(p.id, [{ op: "add", kind: "node", item: node("ozl-c") }], undefined);
    useAgent("--mode commit");
    const headBefore = git(repo, "rev-parse", "HEAD");
    const r2 = await startRun(p.id, U);
    assert.equal(r2.fromVersionId, acc.version!.id);
    const d2 = await finish(r2.id);
    assert.equal(d2.status, "done");
    assert.deepEqual(d2.taskNodeIds, ["ozl-c"], "fark: yalnız yeni düğüm");
    assert.notEqual(git(repo, "rev-parse", "HEAD"), headBefore, "ajan commit attı");
    fs.writeFileSync(path.join(repo, "ajan-sonrasi-kirli.txt"), "k");
    fs.mkdirSync(path.join(repo, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(repo, "node_modules", "k.js"), "1");
    const vBefore = getVersions(p.id).length;
    const rv = await revertRun(p.id, r2.id, U);
    assert.equal(rv.status, "reverted");
    assert.equal(git(repo, "rev-parse", "HEAD"), headBefore, "HEAD başlangıçta");
    assert.deepEqual(await dirtyPaths(repo), [], "git status temiz");
    assert.ok(fs.existsSync(path.join(repo, "node_modules", "k.js")), "yok sayılan dosyaya dokunulmadı");
    assert.equal(getVersions(p.id).length, vBefore, "geri al sürüm yazmaz");
    await rejects(revertRun(p.id, r2.id, U), 409, /geri alınamaz/, "çifte geri al");
    console.log("PASS K-03/K-07: ajanın commit'i dahil geri alındı: HEAD başlangıçta, git status temiz, sürüm yazılmadı");

    // --- blok yok / hata kodu / kabul ---
    useAgent("--mode noblock");
    const r3 = await startRun(p.id, U);
    const d3 = await finish(r3.id);
    assert.deepEqual([d3.status, d3.reportedDone], ["done", []]);
    const v3 = getVersions(p.id).length;
    const a3 = await acceptRun(p.id, r3.id, U, []);
    assert.equal(a3.version, null, "düğüm seçilmediyse sürüm yazılmaz");
    assert.equal(getVersions(p.id).length, v3);
    assert.equal(getWorkspace(p.id, U)!.lastCodedVersionId, getVersions(p.id).at(-1)!.id, "last_coded yine güncellenir");
    git(repo, "add", "-A"); git(repo, "commit", "-qm", "c");
    await editProject(p.id, [{ op: "add", kind: "node", item: node("ozl-d") }], undefined);
    useAgent("--mode fail");
    const r4 = await startRun(p.id, U);
    const d4 = await finish(r4.id);
    assert.deepEqual([d4.status, d4.exitCode, d4.errorMessage], ["failed", 3, "Çıkış kodu 3."]);
    assert.deepEqual(d4.reportedDone, [], "hata kodunda blok basılmadı");
    await revertRun(p.id, r4.id, U);
    console.log("PASS K-04/K-05: blok yoksa boş liste + sürümsüz kabul; çıkış kodu 3 -> 'kaldı'");

    // --- kabuk karakterleri düz metin ---
    const nasty = `; $(touch ${outside}/pwned) | \`id\` && rm -rf /`;
    saveAgentConfig(U, { defaultAgentId: "custom", customCommand: process.execPath, customArgs: `${AGENT} --mode argv --argv-out ${outside}/argv.json --x '${nasty}' "$(touch ${outside}/pwned2)"`, memoryLimitEnabled: false });
    const r5 = await startRun(p.id, U);
    await finish(r5.id);
    const argv = JSON.parse(fs.readFileSync(path.join(outside, "argv.json"), "utf8")) as string[];
    assert.ok(argv.includes(nasty) && argv.includes(`$(touch ${outside}/pwned2)`), "kabuk karakterleri argümanda düz metin");
    assert.ok(!fs.existsSync(path.join(outside, "pwned")) && !fs.existsSync(path.join(outside, "pwned2")), "hiçbir komut kabukta çalışmadı");
    await revertRun(p.id, r5.id, U);
    console.log("PASS K-02: ; $( ) | karakterleri yalnız düz metin olarak argümana geçti");

    // --- eşzamanlılık, durdurma, süreç grubu ---
    for (const mode of ["slow", "stubborn"]) {
      useAgent(`--mode ${mode} --pid-out ${outside}/pids-${mode}.json`);
      const r = await startRun(p.id, U);
      await waitFor(() => fs.existsSync(path.join(outside, `pids-${mode}.json`)), 10000, "pid dosyası");
      const pids = JSON.parse(fs.readFileSync(path.join(outside, `pids-${mode}.json`), "utf8")) as { agent: number; grandchild: number };
      assert.ok(alive(pids.agent) && alive(pids.grandchild));
      // ikinci eşzamanlı çalıştırma (aynı ve başka proje) 409
      await rejects(startRun(p.id, U), 409, /başka bir kodlama/i, "aynı proje");
      await rejects(startRun(pb.id, U), 409, /başka bir kodlama/i, "başka proje");
      // görev dosyası: çalışma klasörü dışında, mod 600
      const tf = fs.readdirSync(runsDir).filter((f) => f.endsWith(".task.md"));
      assert.equal(tf.length, 1);
      assert.equal(fs.statSync(path.join(runsDir, tf[0])).mode & 0o777, 0o600);
      assert.ok(!path.join(runsDir, tf[0]).startsWith(repo + path.sep));
      // canlı akış: bağlan, birkaç satır al, kopar; sonra durdur
      const live = await readSse(runStream(p.id, r.id, 0, new AbortController().signal), (e) => e.event === "line" && e.data.text === "ilerleme 2");
      assert.ok(live.some((e) => e.event === "line" && e.data.text.includes("başladı ğüşiöç")), "Türkçe karakterler bozulmadan akar");
      stopActiveRun(p.id, r.id);
      const d = await finish(r.id);
      assert.equal(d.status, "stopped");
      await waitFor(() => !alive(pids.agent) && !alive(pids.grandchild), 5000, "süreç grubu ölmedi");
      assert.ok(!getActiveRun());
      await rejects(Promise.resolve().then(() => stopActiveRun(p.id, r.id)), 409, /çalışmıyor/, "bitmiş çalıştırma durdurulamaz");
      await revertRun(p.id, r.id, U);
    }
    console.log("PASS K-02: ikinci eşzamanlı çalıştırma 409; durdur süreç grubunu (agent + torun, SIGTERM'i yok sayanlar dahil) öldürür");

    // --- süre sınırı ---
    useAgent(`--mode slow --pid-out ${outside}/pids-timeout.json`, { timeoutSeconds: 1 });
    const r6 = await startRun(p.id, U);
    const d6 = await finish(r6.id);
    assert.equal(d6.status, "timeout");
    assert.match(d6.errorMessage ?? "", /Süre sınırı/);
    const pt = JSON.parse(fs.readFileSync(path.join(outside, "pids-timeout.json"), "utf8"));
    await waitFor(() => !alive(pt.agent) && !alive(pt.grandchild), 5000, "zaman aşımında süreçler öldü");
    await revertRun(p.id, r6.id, U);
    console.log("PASS K-02: süre sınırı -> 'zaman aşımı', süreç grubu öldü");

    // --- çıktı sınırı ---
    useAgent("--mode flood", { maxLogMb: 1 });
    const r7 = await startRun(p.id, U);
    const d7 = await finish(r7.id);
    assert.equal(d7.status, "stopped");
    assert.match(d7.errorMessage ?? "", /Çıktı boyutu sınırı/);
    assert.ok(d7.logSize < 2 * 1024 * 1024, `log sınırlı kaldı: ${d7.logSize}`);
    await revertRun(p.id, r7.id, U);
    console.log(`PASS K-02: çıktı boyutu sınırı aşılınca durduruldu (log ${d7.logSize} bayt)`);

    // --- gerçek systemd-run sarmalı (bellek sınırı) ---
    if (fs.existsSync("/usr/bin/systemd-run")) {
      useAgent("--mode normal", { memoryLimitEnabled: true, memoryMax: "2G" });
      const r8 = await startRun(p.id, U);
      const d8 = await finish(r8.id);
      assert.equal(d8.status, "done", `systemd-run sarmalı: ${d8.errorMessage} ${fs.readFileSync(runRow(r8.id).logPath, "utf8").slice(-300)}`);
      await revertRun(p.id, r8.id, U);
      console.log("PASS K-02: systemd-run --user --scope -p MemoryMax=2G sarmalıyla çalıştırma başarılı");
    }

    // --- K-02b: model bağlantısı, ön denetim, anahtar yalnız seçili profilin ve yalnız çocuk sürecin ortamında ---
    const pa = createProfile(U, { label: "A", baseUrl: LLM_URL, modelName: "fake-coder", apiKey: "SIR-PROFIL-A-0001" });
    const pbb = createProfile(U, { label: "B", baseUrl: LLM_URL, modelName: "fake-model", apiKey: "SIR-PROFIL-B-0002" });
    // systemd-run --user --scope sarmalı AÇIK: profil ortamının sarmalayıcıdan geçip ajana ulaştığı da kanıtlanır
    useAgent(`--mode llm --env-out ${outside}/env2.json`, fs.existsSync("/usr/bin/systemd-run") ? { memoryLimitEnabled: true, memoryMax: "2G" } : {});
    llm.reset();
    llm.setScenario("tools-ok");
    await setWorkspace(p.id, U, { modelProfileId: pa.id });
    assert.equal(getWorkspace(p.id, U)!.modelProfileId, pa.id);
    await rejects(setWorkspace(p.id, U, { modelProfileId: "yok" }), 404, /bulunamadı/, "olmayan profil seçilemez");
    const before = listRuns(p.id).length;
    const r9 = await startRun(p.id, U);
    const d9 = await finish(r9.id);
    assert.equal(d9.status, "done", d9.errorMessage ?? "");
    const env2 = JSON.parse(fs.readFileSync(path.join(outside, "env2.json"), "utf8")) as Record<string, string>;
    assert.equal(env2.STUDIO_MODEL_BASE_URL, LLM_URL);
    assert.equal(env2.STUDIO_MODEL_NAME, "fake-coder");
    assert.equal(env2.STUDIO_MODEL_API_KEY, "SIR-PROFIL-A-0001", "seçili profilin anahtarı çocukta");
    const envText = JSON.stringify(env2);
    assert.ok(!envText.includes("SIR-PROFIL-B"), "başka profilin anahtarı çocukta yok");
    assert.ok(!envText.includes("SIR-AUTH") && !envText.includes("SIR-LLM") && !envText.includes("SIR-GOOGLE"), "uygulamanın sırları çocukta yok");
    const agentCall = llm.requests.filter((q) => q.url === "/chat/completions" && !(q.body as { tools?: unknown }).tools);
    assert.equal(agentCall.length, 1, "ajan kendi isteğini bağlantı adresine attı");
    assert.equal(agentCall[0].authorization, "Bearer SIR-PROFIL-A-0001");
    assert.equal((agentCall[0].body as { model: string }).model, "fake-coder");
    assert.ok(llm.requests.every((q) => !(q.authorization ?? "").includes("PROFIL-B")), "B'nin anahtarı hiçbir istekte yok");
    assert.ok(fs.readFileSync(runRow(r9.id).logPath, "utf8").includes("llm durumu: 200"));
    for (const f of fs.readdirSync(runsDir)) assert.ok(!fs.readFileSync(path.join(runsDir, f), "utf8").includes("SIR-PROFIL"), `${f} içinde profil anahtarı`);
    assert.ok(!JSON.stringify(runRow(r9.id)).includes("SIR-PROFIL"), "agent_runs kaydında anahtar yok");
    assert.ok(!JSON.stringify(runDto(runRow(r9.id))).includes("SIR-PROFIL"));
    await revertRun(p.id, r9.id, U);
    console.log("PASS K-02b: profil ile çalıştırma: istek seçili adrese ve anahtarla gider; B anahtarı ve uygulama sırları çocukta yok; log ve kayıtta anahtar yok");

    // ön denetim başarısız: çalıştırma başlamaz, kayıt bırakmaz, neden yazar
    llm.setScenario("valid");
    await rejects(startRun(p.id, U), 400, /ön denetimi başarısız \("A"\).*düz metin/, "araç çağırmayan model");
    llm.setScenario("tools-unsupported");
    await rejects(startRun(p.id, U), 400, /araç çağrısını desteklemiyor/, "araç desteklemeyen model");
    llm.setScenario("tools-ok");
    const dead = createProfile(U, { label: "Kapalı", baseUrl: "http://127.0.0.1:3199/v1", modelName: "x" });
    await setWorkspace(p.id, U, { modelProfileId: dead.id });
    await rejects(startRun(p.id, U), 400, /Bağlantı reddedildi/, "adres kapalı");
    const noModel = createProfile(U, { label: "Model yok", baseUrl: LLM_URL, modelName: "olmayan" });
    await setWorkspace(p.id, U, { modelProfileId: noModel.id });
    await rejects(startRun(p.id, U), 400, /listesinde yok/, "model listede yok");
    assert.equal(listRuns(p.id).length, before + 1, "başarısız ön denetim kayıt bırakmaz");
    assert.ok(!getActiveRun());
    assert.deepEqual(await dirtyPaths(repo), [], "çalışma klasörü kirlenmedi");
    // ajan özel model desteklemiyorsa çalıştırma başlamaz (sessizce başka yola gidilmez)
    await setWorkspace(p.id, U, { modelProfileId: pa.id });
    saveAgentConfig(U, { defaultAgentId: "claude-code", commandPaths: { "claude-code": process.execPath }, memoryLimitEnabled: false });
    await rejects(startRun(p.id, U), 400, /özel model bağlantısını desteklemiyor/, "Claude Code model bağlantısı almaz");
    await setWorkspace(p.id, U, { modelProfileId: null });
    useAgent("--mode normal");
    void pbb;
    console.log("PASS K-02b: ön denetim başarısızsa (araç yok / adres kapalı / model yok) ve ajan desteklemiyorsa çalıştırma başlamaz, neden yazar, kayıt bırakmaz");

    // son kontrol: sır sızıntısı yok, varsayılan kayıt klasörüne yazılmadı
    for (const f of fs.readdirSync(runsDir)) assert.ok(!fs.readFileSync(path.join(runsDir, f), "utf8").includes("SIR-"), `${f} içinde sır`);
    assert.equal(getAgentConfig(U).defaultAgentId, "custom");
    void headCommit; void getRunRow;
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
