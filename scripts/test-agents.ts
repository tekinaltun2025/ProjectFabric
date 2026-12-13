/**
 * Faz 4 birim testleri (süreç başlatmadan): argüman bölme, komut çözme, ortam süzgeci, bağdaştırıcı komut satırları,
 * bellek sarmalayıcı, çalışma klasörü doğrulaması (K-01), git güvenlik ağı (K-03), görev şablonu ve sonuç ayrıştırıcı (K-05),
 * açılış kurtarması (K-04). Gerçek ajan çalıştırılmaz.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = mkTmp("studio-agents-");
const home = path.join(tmp, "home");
fs.mkdirSync(home);
process.env.HOME = home; // os.homedir() bunu okur: gerçek ev dizinine dokunulmaz
process.env.STUDIO_RUNS_DIR = path.join(tmp, "runs");
if (!process.env.STUDIO_DB_PATH) process.env.STUDIO_DB_PATH = path.join(tmp, "t.db");

import { splitArgs, resolveCommand, buildChildEnv } from "../src/lib/agents/exec";
import { ADAPTERS, getAdapter } from "../src/lib/agents";
import { getAgentConfig, getAgentConfigWithNotices, saveAgentConfig, validateAgentConfig } from "../src/lib/agents/settings";
import { stdinPayload } from "../src/lib/agents";
import { validateAllowedCommands } from "../src/lib/agents/claude-code";
import { completeUtf8Length } from "../src/lib/runs/log";
import { wrapWithMemoryLimit, recoverInterruptedRuns } from "../src/lib/runs/runner";
import { validateWorkspacePath } from "../src/lib/runs/workspace";
import { buildTaskText, parseResultBlock } from "../src/lib/runs/task";
import { changedFiles, dirtyPaths, fileDiff, headCommit, isAncestorOfHead, resetToCommit, safeRepoRelative } from "../src/lib/runs/git";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/lib/db";
import { createProject } from "../src/lib/projects";
import { GUEST_USER_ID } from "../src/lib/auth-user";
import { getWorkspace } from "../src/lib/runs/actions";
import { runDto } from "../src/lib/runs/store";
import { emptyStructure, type Structure } from "../src/lib/types";
import { ApiError } from "../src/lib/api-utils";
import { mkTmp } from "./tmp";

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" });
const mkRepo = (dir: string, commit = true) => {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  if (commit) {
    fs.writeFileSync(path.join(dir, "a.txt"), "bir\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "ilk");
  }
  return fs.realpathSync(dir);
};
const rejects = async (p: unknown, re: RegExp, label: string) => {
  await assert.rejects(validateWorkspacePath(p), (e: unknown) => e instanceof ApiError && e.status === 400 && re.test(e.message), label);
};

async function main() {
  // --- splitArgs ---
  assert.deepEqual(splitArgs("a b  c"), ["a", "b", "c"]);
  assert.deepEqual(splitArgs(`--msg "iki kelime" 'tek $HOME' x\\ y`), ["--msg", "iki kelime", "tek $HOME", "x y"]);
  assert.deepEqual(splitArgs(`; $(touch pwned) | \`id\` && rm`), [";", "$(touch", "pwned)", "|", "`id`", "&&", "rm"]);
  assert.deepEqual(splitArgs(`"a \\"q\\" \\\\ b" ''`), [`a "q" \\ b`, ""]);
  assert.deepEqual(splitArgs(""), []);
  assert.throws(() => splitArgs(`"açık`), /çift tırnak/);
  assert.throws(() => splitArgs(`'açık`), /tek tırnak/);
  console.log("PASS K-02a: splitArgs (tırnaklar, kaçış, kabuk karakterleri düz metin, kapanmamış tırnak hatası)");

  // --- resolveCommand ---
  assert.equal(await resolveCommand(process.execPath), process.execPath);
  assert.ok(await resolveCommand("node"));
  assert.equal(await resolveCommand("./node"), null);
  assert.equal(await resolveCommand("bin/node"), null);
  assert.equal(await resolveCommand("/yok/boyle/komut"), null);
  assert.equal(await resolveCommand("yok-boyle-komut-xyz"), null);
  assert.equal(await resolveCommand(tmp), null, "klasör komut olamaz");
  console.log("PASS K-02a: resolveCommand (mutlak yol, PATH adı; göreli yol, klasör ve olmayan komut null)");

  // --- ortam süzgeci ---
  Object.assign(process.env, { AUTH_SECRET: "S1", LLM_API_KEY: "S2", GOOGLE_CLIENT_SECRET: "S3", ANTHROPIC_API_KEY: "S4", LC_ALL: "tr_TR.UTF-8", CODEX_API_KEY: "S5" });
  const env = buildChildEnv();
  for (const k of ["AUTH_SECRET", "LLM_API_KEY", "GOOGLE_CLIENT_SECRET", "ANTHROPIC_API_KEY", "CODEX_API_KEY"]) assert.ok(!(k in env), `${k} sızdı`);
  assert.ok(env.PATH && env.HOME === home && env.LC_ALL === "tr_TR.UTF-8");
  assert.equal(buildChildEnv({}, ["ANTHROPIC_API_KEY"]).ANTHROPIC_API_KEY, "S4", "adaptörün açıkça istediği aktarılır");
  assert.ok(!("AUTH_SECRET" in buildChildEnv({ X: "1" }, ["AUTH_SECRET_YOK"])));
  console.log("PASS K-02: ortam yalnız izinli liste (PATH, HOME, LC_*...); AUTH_SECRET, LLM_API_KEY, GOOGLE_CLIENT_SECRET yok");

  // --- bağdaştırıcılar ---
  assert.deepEqual(ADAPTERS.map((a) => a.id), ["claude-code", "codex", "antigravity", "aider", "custom"]);
  const ctx = { cwd: "/r", taskFile: "/t/görev ; $(x).md", command: "/bin/ajan", permission: "varsayilan" as const };
  const claude = getAdapter("claude-code")!.buildInvocation(ctx);
  assert.deepEqual(claude.args, ["-p", "--permission-mode", "acceptEdits", "--permission-prompts", "none", "--output-format", "stream-json", "--verbose", "--no-session-persistence"]);
  assert.equal(claude.stdin, "task");
  assert.ok(!claude.args.includes("--dangerously-skip-permissions"), "tehlikeli bayrak varsayılan değil");
  assert.ok(getAdapter("claude-code")!.buildInvocation({ ...ctx, permission: "tum-izinler" }).args.includes("--dangerously-skip-permissions"));
  assert.deepEqual(getAdapter("codex")!.buildInvocation(ctx).args, ["exec", "--sandbox", "workspace-write", "-"]);
  assert.deepEqual(getAdapter("codex")!.buildInvocation({ ...ctx, permission: "tum-izinler" }).args, ["exec", "--sandbox", "danger-full-access", "-"]);
  assert.equal(getAdapter("gemini"), undefined, "Gemini CLI ustası kaldırıldı");
  // Antigravity CLI: görev stdin'den, akış kipinde tek JSON satırı olarak; izin kipleri
  const agy = getAdapter("antigravity")!;
  assert.equal(agy.defaultCommand, "agy");
  const agyInv = agy.buildInvocation(ctx);
  assert.deepEqual(agyInv.args, ["--input-format", "stream-json", "--output-format", "stream-json", "--mode", "accept-edits"]);
  assert.equal(agyInv.stdin, "task-json");
  assert.ok(!agyInv.args.includes("-p") && !agyInv.args.includes("--dangerously-skip-permissions"), "-p yok (akış kipinde yok sayılır), tehlikeli bayrak varsayılan değil");
  assert.ok(!agyInv.args.some((x) => x.includes(ctx.taskFile)), "görev dosyası yolu bile argümana girmez (--add-dir ile klasör açılmaz)");
  assert.deepEqual(agy.buildInvocation({ ...ctx, permission: "tum-izinler" }).args, ["--input-format", "stream-json", "--output-format", "stream-json", "--dangerously-skip-permissions"]);
  assert.ok(agy.permissionOptions.find((o) => o.id === "tum-izinler")!.warning, "tehlikeli seçenekte uyarı");
  assert.ok(!agy.permissionOptions.find((o) => o.id === "varsayilan")!.warning);
  assert.equal(agy.sandbox, "yok");
  assert.deepEqual(agy.envPassThrough, ["GEMINI_API_KEY"]);
  assert.equal(agy.verification.realRunTested, false);
  assert.match(agy.installHint, /curl -fsSL https:\/\/antigravity\.google\/cli\/install\.sh \| bash/);
  // stdin yükü: "task" ham metin, "task-json" tek satırlık kullanıcı olayı (satır sonu, tırnak ve Türkçe karakterler kaçışlı)
  const taskText = 'Görev "ş"\nikinci satır';
  assert.equal(stdinPayload("task", taskText), taskText);
  const wrapped = stdinPayload("task-json", taskText);
  assert.ok(wrapped.endsWith("\n") && wrapped.indexOf("\n") === wrapped.length - 1, "tek satır");
  assert.deepEqual(JSON.parse(wrapped), { event: "user", message: { content: taskText } });
  // akış çıktısı ayrıştırma
  const pl = agy.parseLine!;
  assert.deepEqual(pl('{"event":"init","conversation_id":"x","init":{}}'), { kind: "info", text: "Oturum başladı" });
  assert.deepEqual(pl('{"event":"step_update","step_update":{"state":"ACTIVE","step_type":"agent_response","text_delta":"mer"}}'), { kind: "info", text: "" });
  assert.deepEqual(pl('{"event":"step_update","step_update":{"state":"DONE","step_type":"run_command"}}'), { kind: "tool", text: "[run_command]" });
  assert.deepEqual(pl('{"event":"result","result":{"status":"SUCCESS","response":"bitti\\n<<<BLOK"}}'), { kind: "result", text: "bitti\n<<<BLOK" });
  assert.deepEqual(pl('{"event":"result","result":{"status":"ERROR","error":"yetki yok"}}'), { kind: "error", text: "yetki yok" });
  assert.equal(pl("authentication required"), null, "JSON olmayan satır (stderr) düz metin kalır");
  assert.equal(pl("{bozuk"), null);
  const aiderInv = getAdapter("aider")!.buildInvocation(ctx);
  assert.deepEqual(aiderInv.args.slice(0, 3), ["--message-file", ctx.taskFile, "--yes-always"]);
  assert.equal(aiderInv.stdin, undefined);
  const cust = getAdapter("custom")!.buildInvocation({ ...ctx, customArgs: ["--x", "{TASK_FILE}", "pre-{TASK_FILE}-post", "; $(touch p) |"] });
  assert.deepEqual(cust.args, ["--x", ctx.taskFile, `pre-${ctx.taskFile}-post`, "; $(touch p) |"]);
  for (const a of ADAPTERS) {
    assert.ok(a.verification.verifiedAt && a.verification.sources.length > 0);
    assert.ok(["calisma-klasoru", "kismi", "yok"].includes(a.sandbox));
    assert.equal(a.supportsCustomModel, a.id === "aider" || a.id === "custom", `${a.id} özel model desteği`);
    assert.ok(a.customModelNote.length > 20, `${a.id}: kaynak/neden notu`);
    assert.equal(typeof a.applyModelProfile === "function", a.supportsCustomModel, `${a.id}: applyModelProfile yalnız destekleyende`);
    const inv = a.buildInvocation({ ...ctx, customArgs: [] });
    assert.ok(!inv.args.some((x) => /^<<<|^# Görev/.test(x)), "görev metni argümana gömülmez");
  }
  assert.equal(getAdapter("aider")!.sandbox, "yok");
  assert.equal((await getAdapter("custom")!.detect(undefined)).installed, false);
  assert.equal((await getAdapter("custom")!.detect(process.execPath)).installed, true);
  assert.equal((await getAdapter("aider")!.detect("/yok/aider")).installed, false);
  const dnf = await getAdapter("codex")!.detect(undefined);
  if (!dnf.installed) assert.match(dnf.hint ?? "", /codex/);
  const agyDet = await agy.detect("/yok/agy");
  assert.equal(agyDet.installed, false);
  assert.match(agyDet.hint ?? "", /\/yok\/agy/);
  const agyDet2 = await agy.detect(undefined);
  if (!agyDet2.installed) assert.match(agyDet2.hint ?? "", /'agy' PATH içinde bulunamadı.*antigravity\.google\/cli\/install\.sh/);
  console.log("PASS K-02a: bağdaştırıcı komut satırları, tehlikeli seçenek ayrı, görev argümana gömülmez, detect");

  // --- C: izinli komutlar (yalnız Claude Code) ---
  const cc = getAdapter("claude-code")!;
  const allowed = cc.buildInvocation({ ...ctx, permission: "komut-izinli", allowedCommands: ["npm test", "npm run build", "pytest -x"] });
  assert.deepEqual(allowed.args, [
    "-p", "--permission-mode", "acceptEdits", "--permission-prompts", "none",
    "--allowedTools", "Bash(npm test *)", "Bash(npm run build *)", "Bash(pytest -x *)",
    "--output-format", "stream-json", "--verbose", "--no-session-persistence",
  ]);
  assert.ok(!allowed.args.includes("--dangerously-skip-permissions"));
  assert.ok(!cc.buildInvocation(ctx).args.includes("--allowedTools"), "varsayılan kipte --allowedTools yok");
  assert.ok(cc.permissionOptions.some((o) => o.id === "komut-izinli" && o.note && !o.warning));
  for (const id of ["codex", "antigravity", "aider", "custom"]) assert.ok(!getAdapter(id)!.permissionOptions.some((o) => o.id === "komut-izinli"), `${id} komut-izinli sunmaz`);
  // kabuk karakterli önek tek bir dizi öğesi olarak kalır (kabuk yok)
  const weird = cc.buildInvocation({ ...ctx, permission: "komut-izinli", allowedCommands: ["make; rm -rf x $(y)"] }).args;
  assert.ok(weird.includes("Bash(make; rm -rf x $(y) *)"));
  assert.equal(validateAllowedCommands(["  npm test  "])[0], "npm test");
  for (const bad of [[""], ["   "], ["a\nb"], ["a\rb"], ["a\u0000b"], ["a\tb"], ["npm *"], ["npm (x)"], ["a,b"], ["x".repeat(201)]]) assert.throws(() => validateAllowedCommands(bad), /İzinli komutlar/, JSON.stringify(bad));
  assert.throws(() => validateAllowedCommands(Array(51).fill("npm test")), /En fazla/);
  assert.throws(() => validateAgentConfig({ permission: "komut-izinli", allowedCommands: [] }), /en az bir/);
  assert.deepEqual(validateAgentConfig({ permission: "komut-izinli", allowedCommands: ["npm test"] }).allowedCommands, ["npm test"]);
  assert.throws(() => validateAgentConfig({ allowedCommands: ["a\nb"] }), /İzinli komutlar/);
  console.log("PASS C: komut-izinli kipi argüman dizisi (--allowedTools, her kural ayrı öğe), girdi doğrulaması, diğer ajanlarda yok");

  // --- D: model bağlantısı uygulama ---
  const prof = { baseUrl: "http://127.0.0.1:1234/v1", modelName: "yerel-model", apiKey: "SIR-PROFIL" };
  assert.deepEqual(getAdapter("aider")!.applyModelProfile!(prof), {
    env: { OPENAI_API_BASE: prof.baseUrl, OPENAI_API_KEY: "SIR-PROFIL" },
    args: ["--model", "openai/yerel-model", "--no-show-model-warnings"],
  });
  assert.equal(getAdapter("aider")!.applyModelProfile!({ ...prof, apiKey: "" }).env.OPENAI_API_KEY, "yerel-anahtarsiz");
  assert.deepEqual(getAdapter("custom")!.applyModelProfile!(prof), {
    env: { STUDIO_MODEL_BASE_URL: prof.baseUrl, STUDIO_MODEL_NAME: "yerel-model", STUDIO_MODEL_API_KEY: "SIR-PROFIL" },
    args: [],
  });
  for (const id of ["claude-code", "codex", "antigravity"]) assert.equal(getAdapter(id)!.supportsCustomModel, false);
  console.log("PASS K-02b: applyModelProfile (Aider: OPENAI_API_BASE/KEY + --model openai/<ad>; Özel: STUDIO_MODEL_*); Claude/Codex/Antigravity kapalı");

  // --- bellek sarmalayıcı ---
  assert.deepEqual(wrapWithMemoryLimit("/usr/bin/systemd-run", { command: "/bin/ajan", args: ["-p", "a b"] }, "8G"), {
    command: "/usr/bin/systemd-run",
    args: ["--user", "--scope", "-q", "-p", "MemoryMax=8G", "--", "/bin/ajan", "-p", "a b"],
  });
  console.log("PASS K-02: systemd-run sarmalayıcı argüman dizisi");

  // --- ayar doğrulaması ---
  assert.equal(validateAgentConfig({}).defaultAgentId, "claude-code");
  assert.throws(() => validateAgentConfig({ defaultAgentId: "yok" }), /Bilinmeyen/);
  assert.throws(() => validateAgentConfig({ defaultAgentId: "gemini" }), /Bilinmeyen/, "yeni kayıtta eski kimlik reddedilir");
  assert.throws(() => validateAgentConfig({ customCommand: "a b" }), /yalnız komutun/);
  // Özel komut varsayılan seçilebilir ama komut boşken kayıt reddedilir (arayüzde seçenek kilitli değil)
  assert.throws(() => validateAgentConfig({ defaultAgentId: "custom" }), /Özel komut seçildi ama Komut alanı boş/);
  assert.throws(() => validateAgentConfig({ defaultAgentId: "custom", customCommand: "   " }), /Komut alanı boş/);
  assert.equal(validateAgentConfig({ defaultAgentId: "custom", customCommand: "benim-ustam" }).defaultAgentId, "custom");
  assert.equal(validateAgentConfig({ customCommand: "" }).defaultAgentId, "claude-code", "özel komut varsayılan değilse komut boş olabilir");
  assert.throws(() => validateAgentConfig({ customCommand: "./x" }), /mutlak/);
  assert.throws(() => validateAgentConfig({ customArgs: `"a` }), /tırnak/);
  assert.throws(() => validateAgentConfig({ commandPaths: { codex: "göreli/yol" } }), /mutlak/);
  assert.throws(() => validateAgentConfig({ memoryMax: "çok" }));
  console.log("PASS K-02a: ajan ayarı doğrulaması");

  // --- UTF-8 sınırı ---
  const u = Buffer.from("aş"); // ş = 2 bayt
  assert.equal(completeUtf8Length(u), 3);
  assert.equal(completeUtf8Length(u.subarray(0, 2)), 1, "yarım ş atılır");
  assert.equal(completeUtf8Length(Buffer.from("abc")), 3);
  console.log("PASS K-04: completeUtf8Length");

  // --- K-01 çalışma klasörü ---
  const ok1 = mkRepo(path.join(home, "projects", "ok"));
  assert.equal(await validateWorkspacePath(ok1), ok1);
  await rejects("projects/ok", /mutlak/, "göreli yol");
  await rejects("", /boş/, "boş");
  await rejects(undefined, /boş/, "tanımsız");
  await rejects(path.join(tmp, "yok"), /bulunamadı/, "olmayan");
  await rejects(path.join(ok1, "a.txt"), /klasör değil/, "dosya");
  await rejects("/", /Kök dizin/, "kök");
  await rejects(home, /Ev dizini/, "ev dizini");
  await rejects(path.dirname(home), /Ev dizini/, "ev dizininin üstü");
  const ssh = mkRepo(path.join(home, ".ssh"));
  await rejects(ssh, /gizli klasör/, "~/.ssh");
  await rejects(path.join(home, ".config"), /bulunamadı|gizli/, "~/.config");
  fs.mkdirSync(path.join(home, ".config", "x"), { recursive: true });
  await rejects(path.join(home, ".config", "x"), /gizli klasör/, "~/.config altı");
  mkRepo(path.join(home, ".proje-evrim", "r"));
  await rejects(path.join(home, ".proje-evrim", "r"), /gizli klasör/, "~/.proje-evrim");
  await rejects("/etc", /Sistem klasörü/, "/etc");
  await rejects("/usr", /Sistem klasörü/, "/usr");
  await rejects("/usr/lib", /Sistem klasörü/, "/usr/lib");
  await rejects("/var", /Sistem klasörü/, "/var");
  process.env.HOME = os.userInfo().homedir; // /tmp ev dizininin üstü olmasın: asıl "/tmp kökü" kuralı sınanır
  await rejects(os.tmpdir(), /\/tmp kökü/, "/tmp kökü");
  process.env.HOME = home;
  await rejects(process.cwd(), /Uygulamanın kendi/, "uygulama dizini");
  await rejects(path.join(process.cwd(), "src"), /Uygulamanın kendi/, "uygulama alt dizini");
  await rejects(path.dirname(process.cwd()), /Uygulamanın kendi|Ev dizini/, "uygulama üst dizini");
  // sembolik bağ kaçağı
  fs.symlinkSync(ssh, path.join(tmp, "link-ssh"));
  await rejects(path.join(tmp, "link-ssh"), /gizli klasör/, "sembolik bağ -> ~/.ssh");
  fs.symlinkSync("/etc", path.join(tmp, "link-etc"));
  await rejects(path.join(tmp, "link-etc"), /Sistem klasörü/, "sembolik bağ -> /etc");
  fs.symlinkSync(home, path.join(tmp, "link-home"));
  await rejects(path.join(tmp, "link-home"), /Ev dizini/, "sembolik bağ -> ev");
  // iyi bir depoya giden sembolik bağ kabul edilir ve gerçek yola çözülür
  fs.symlinkSync(ok1, path.join(tmp, "link-ok"));
  assert.equal(await validateWorkspacePath(path.join(tmp, "link-ok")), ok1);
  // git değil / alt klasör / kayıt klasörü
  fs.mkdirSync(path.join(tmp, "duz"));
  await rejects(path.join(tmp, "duz"), /git deposu değil/, "git değil");
  fs.mkdirSync(path.join(ok1, "alt"));
  await rejects(path.join(ok1, "alt"), /git deposu değil|kök/, "depo alt klasörü");
  fs.mkdirSync(path.join(tmp, "runs"), { recursive: true });
  await rejects(path.join(tmp, "runs"), /kayıtları klasörüyle/, "runs klasörü");
  console.log("PASS K-01: yasak yollar (/, ev, ~/.ssh, ~/.config, ~/.proje-evrim, /etc, /usr, /var, /tmp kökü, uygulama dizini, sembolik bağlar) reddedildi; geçerli depo kabul");

  // --- K-03 git ---
  const empty = mkRepo(path.join(tmp, "bos"), false);
  assert.equal(await headCommit(empty), null);
  const repo = mkRepo(path.join(tmp, "repo"));
  const start = (await headCommit(repo))!;
  assert.match(start, /^[0-9a-f]{40}$/);
  assert.deepEqual(await dirtyPaths(repo), []);
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n");
  fs.writeFileSync(path.join(repo, "silinecek.txt"), "s\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "ignore");
  const start2 = (await headCommit(repo))!;
  fs.mkdirSync(path.join(repo, "node_modules"));
  fs.writeFileSync(path.join(repo, "node_modules", "x.js"), "1");
  assert.deepEqual(await dirtyPaths(repo), [], "yok sayılan dosya kirli sayılmaz");
  fs.writeFileSync(path.join(repo, "a.txt"), "bir\niki\n");
  fs.writeFileSync(path.join(repo, "yeni dosya ş.txt"), "x\ny\n");
  fs.writeFileSync(path.join(repo, "ikili.bin"), Buffer.from([0, 1, 2]));
  assert.deepEqual((await dirtyPaths(repo)).sort(), ["a.txt", "ikili.bin", "yeni dosya ş.txt"]);
  git(repo, "add", "yeni dosya ş.txt");
  git(repo, "commit", "-qm", "ajan commit'i");
  fs.rmSync(path.join(repo, "silinecek.txt"));
  const files = await changedFiles(repo, start2);
  const f = (p: string) => files.find((x) => x.path === p)!;
  assert.deepEqual([f("a.txt").status, f("a.txt").added, f("a.txt").deleted], ["M", 1, 0]);
  assert.deepEqual([f("yeni dosya ş.txt").status, f("yeni dosya ş.txt").added], ["A", 2]);
  assert.deepEqual([f("silinecek.txt").status, f("silinecek.txt").deleted], ["D", 1]);
  assert.deepEqual([f("ikili.bin").status, f("ikili.bin").binary], ["?", true]);
  assert.ok(!files.some((x) => x.path.startsWith("node_modules")));
  assert.match((await fileDiff(repo, start2, "a.txt")).diff, /\+iki/);
  assert.match((await fileDiff(repo, start2, "yeni dosya ş.txt")).diff, /\+x/);
  fs.writeFileSync(path.join(repo, "izlenmeyen.txt"), "u\n");
  assert.match((await fileDiff(repo, start2, "izlenmeyen.txt")).diff, /\+u/);
  // yol güvenliği
  for (const bad of ["../etc/passwd", "../../x", "/etc/passwd", "a/../../x", "", "a\0b"]) {
    await assert.rejects(safeRepoRelative(repo, bad), /Geçersiz|depo dışında/, `yol: ${JSON.stringify(bad)}`);
  }
  fs.symlinkSync("/etc/hostname", path.join(repo, "kacak"));
  await assert.rejects(safeRepoRelative(repo, "kacak"), /depo dışında/, "depo içinden dışarı sembolik bağ");
  assert.equal(await safeRepoRelative(repo, "a.txt"), "a.txt");
  // geri al: ajan commit'i dahil geri gider, ignore'lanan dosya kalır
  assert.ok(await isAncestorOfHead(repo, start2));
  assert.equal(await isAncestorOfHead(repo, "0".repeat(40)), false);
  assert.equal(await isAncestorOfHead(repo, "-rf"), false);
  await resetToCommit(repo, start2);
  assert.equal(await headCommit(repo), start2);
  assert.deepEqual(await dirtyPaths(repo), []);
  assert.ok(fs.existsSync(path.join(repo, "node_modules", "x.js")), "yok sayılan dosyaya dokunulmaz (-x yok)");
  assert.ok(!fs.existsSync(path.join(repo, "ikili.bin")) && !fs.existsSync(path.join(repo, "izlenmeyen.txt")));
  await assert.rejects(resetToCommit(repo, "$(touch x)"), /Geçersiz/);
  // kanca çalışmaz
  fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), `#!/bin/sh\ntouch ${path.join(tmp, "kanca-calisti")}\n`, { mode: 0o755 });
  await resetToCommit(repo, start);
  assert.ok(!fs.existsSync(path.join(tmp, "kanca-calisti")), "git kancaları çalıştırılmaz");
  console.log("PASS K-03: kirli dosya listesi, yok sayılanlar, değişen dosyalar (numstat+izlenmeyen), dosya farkı, yol kaçışı, geri al (-x yok, kanca yok)");

  // --- K-05 görev şablonu ve ayrıştırıcı ---
  const s0 = emptyStructure("Proje X");
  const s1: Structure = JSON.parse(JSON.stringify(s0));
  s1.overview.summary = "Özet";
  s1.nodes.push(
    { id: "mod-a", parentId: "root", type: "module", title: "A modülü", description: "açıklama a", priority: "high", status: "planned" },
    { id: "ozl-b", parentId: "mod-a", type: "feature", title: "B özelliği", description: "", priority: "medium", status: "planned" }
  );
  s1.edges.push({ id: "e1", source: "mod-a", target: "ozl-b", label: "içerir" });
  const first = buildTaskText(null, s1, "Proje X");
  assert.deepEqual(first.nodeIds.sort(), ["mod-a", "ozl-b"]);
  assert.ok(!first.empty);
  assert.match(first.text, /ilk kodlama/);
  // T-02: sonuç bloğu genişledi (tests/manual); eski biçim ayrıştırıcıda hâlâ geçerli
  assert.match(first.text, /<<<PROJE-EVRIM-SONUC\n\{"done": \["dugum-id", …\], "notes": "kısa not", "tests": \{"dugum-id": \["test adı", …\]\}, "manual": \[\{"nodeId": "dugum-id", "text": "elle sınanacak ölçüt"\}\]\}\nPROJE-EVRIM-SONUC>>>\n\nNot: [^\n]*çıkış kodundan okunur\.\n$/);
  const s2: Structure = JSON.parse(JSON.stringify(s1));
  s2.nodes.find((n) => n.id === "ozl-b")!.title = "B özelliği v2";
  s2.nodes.push({ id: "ozl-c", parentId: "root", type: "feature", title: "C", description: "", priority: "low", status: "planned" });
  const delta = buildTaskText(s1, s2, "Proje X");
  assert.deepEqual(delta.nodeIds.sort(), ["ozl-b", "ozl-c"]);
  assert.match(delta.text, /## Eklenecek düğümler\n\n- `ozl-c`/);
  assert.match(delta.text, /## Değişen düğümler[\s\S]*`ozl-b`[\s\S]*B özelliği v2/);
  assert.ok(!/## Eklenecek düğümler[\s\S]*`mod-a`[\s\S]*## Değişen/.test(delta.text), "değişmeyen düğüm iş olarak listelenmez");
  assert.ok(buildTaskText(s1, s1, "Proje X").empty);
  const ids = ["a", "b"];
  const blk = (j: string) => `<<<PROJE-EVRIM-SONUC\n${j}\nPROJE-EVRIM-SONUC>>>`;
  assert.deepEqual(parseResultBlock(`x\n${blk('{"done":["a","zzz","a"],"notes":"n"}')}\n`, ids), { found: true, done: ["a"], notes: "n", tests: {}, manual: [] }, "eski biçim (tests/manual yok) hâlâ ayrıştırılır");
  assert.deepEqual(parseResultBlock(`${blk('{"done":["a"]}')}\nsonra\n${blk('{"done":["b"],"notes":"son"}')}`, ids), { found: true, done: ["b"], notes: "son", tests: {}, manual: [] }, "SON blok okunur");
  for (const bad of ["", "blok yok", blk("{bozuk"), blk('{"done":"a"}').replace("a", "a"), "<<<PROJE-EVRIM-SONUC {}"]) {
    const r = parseResultBlock(bad, ids);
    assert.deepEqual(r.done, [], `bozuk girdi: ${bad.slice(0, 20)}`);
  }
  assert.deepEqual(parseResultBlock(`${blk('{"done":["a"]}')}\n${blk("{bozuk")}`, ids).done, [], "son blok bozuksa boş");
  assert.deepEqual(parseResultBlock(blk('{"done":[1,null,"b"]}'), ids).done, ["b"]);
  // T-02: genişletilmiş blok
  const ext = parseResultBlock(blk(JSON.stringify({ done: ["a"], notes: "n", tests: { a: ["a: ölçüt bir", " a: ölçüt iki ", "", 5], zzz: ["x"], b: "dizi değil" }, manual: [{ nodeId: "b", text: "ekranı gözle" }, { nodeId: "zzz", text: "bilinmeyen" }, { nodeId: "a" }, "x"] })), ids);
  assert.deepEqual(ext.tests, { a: ["a: ölçüt bir", "a: ölçüt iki"] }, "bilinmeyen kimlik, boş ve sayı atılır");
  assert.deepEqual(ext.manual, [{ nodeId: "b", text: "ekranı gözle" }]);
  assert.deepEqual(parseResultBlock(blk('{"done":["a"],"tests":"x","manual":5}'), ids).tests, {}, "bozuk tests/manual hata vermez");
  console.log("PASS K-05: ilk çalıştırma tüm yapı, fark yalnız değişenler, sabit sonuç talimatı; ayrıştırıcı son blok / bilinmeyen kimlik / bozuk");

  // --- eski "gemini" usta kimliği: çökmez, varsayılana düşer, not çıkar; geçmiş kayıtlar okunur ---
  const lp = createProject("Eski usta", "");
  const db0 = getDb();
  db0.insert(schema.agentSettings).values({ userId: GUEST_USER_ID, configJson: JSON.stringify({ defaultAgentId: "gemini", commandPaths: { gemini: "/yok/gemini", codex: "/yok/codex" } }), updatedAt: 1 }).run();
  const legacy = getAgentConfigWithNotices(GUEST_USER_ID);
  assert.equal(legacy.config.defaultAgentId, "claude-code");
  assert.deepEqual(legacy.config.commandPaths, { codex: "/yok/codex" }, "bilinmeyen kimliğin komut yolu atılır, öteki kalır");
  assert.equal(legacy.notices.length, 1);
  assert.match(legacy.notices[0], /"gemini" ustası artık desteklenmiyor.*Claude Code.*Antigravity CLI/);
  assert.equal(getAgentConfig(GUEST_USER_ID).defaultAgentId, "claude-code");
  // temizlenmiş ayar yeniden kaydedilebilir (eskiden commandPaths.gemini yüzünden 400 olurdu)
  assert.equal(saveAgentConfig(GUEST_USER_ID, legacy.config).defaultAgentId, "claude-code");
  assert.deepEqual(getAgentConfigWithNotices(GUEST_USER_ID).notices, [], "kayıttan sonra not kalmaz");
  db0.insert(schema.projectWorkspaces).values({ projectId: lp.id, path: "/x", agentId: "gemini", createdAt: 1, updatedAt: 1 }).run();
  const lw = getWorkspace(lp.id, GUEST_USER_ID)!;
  assert.equal(lw.agentId, null, "projedeki eski usta genel ayara düşer");
  assert.match(lw.agentNotice ?? "", /"gemini" ustası artık desteklenmiyor/);
  db0.insert(schema.agentRuns).values({ id: "eski-gemini", projectId: lp.id, agentId: "gemini", status: "done", startedAt: 3, startCommit: "a".repeat(40), logPath: "/x", cwd: "/y" }).run();
  const oldRun = runDto(db0.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, "eski-gemini")).get()!);
  assert.equal(oldRun.agentId, "gemini", "geçmiş çalıştırma kaydı okunur kalır");
  db0.delete(schema.agentRuns).where(eq(schema.agentRuns.id, "eski-gemini")).run();
  console.log("PASS: eski 'gemini' usta kimliği (genel ayar, komut yolu, proje çalışma alanı, geçmiş kayıt) çökmez, varsayılana düşer, not çıkar");

  // --- K-04 açılış kurtarması ---
  const p = createProject("Kurtarma", "");
  getDb().insert(schema.agentRuns).values({ id: "r1", projectId: p.id, agentId: "custom", status: "running", startedAt: 1, startCommit: "a".repeat(40), logPath: "/x", cwd: "/y" }).run();
  getDb().insert(schema.agentRuns).values({ id: "r2", projectId: p.id, agentId: "custom", status: "done", startedAt: 2, startCommit: "a".repeat(40), logPath: "/x", cwd: "/y" }).run();
  fs.mkdirSync(path.join(tmp, "runs"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "runs", "eski.task.md"), "görev");
  assert.equal(recoverInterruptedRuns(), 1);
  const rows = getDb().select().from(schema.agentRuns).all();
  assert.equal(rows.find((r) => r.id === "r1")!.status, "interrupted");
  assert.equal(rows.find((r) => r.id === "r2")!.status, "done");
  assert.ok(!fs.existsSync(path.join(tmp, "runs", "eski.task.md")), "artakalan görev dosyası silinir");
  console.log("PASS K-04: açılışta 'çalışıyor' kayıtları 'yarıda kesildi' olur; artakalan görev dosyaları silinir");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode ?? 0), 100);
  });
