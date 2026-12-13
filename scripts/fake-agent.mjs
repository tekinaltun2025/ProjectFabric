#!/usr/bin/env node
/**
 * Sahte kod ajanı (testler için): görevi stdin'den (ya da --task <dosya>) okur, çalışma klasörüne dosya yazar,
 * sonuç bloğunu basar. Gerçek ajan DEĞİLDİR.
 *   --mode normal | commit | slow | stubborn | fail | env | noblock | flood | argv | llm | tw-pass | tw-fail | tw-fix
 *   tw-* (test yazan, T-02/T-03/T-05): normal gibi, ek olarak çalışma klasörüne `test.mjs` yazar ve sonuç bloğunda `tests` bildirir;
 *     test.mjs JUnit XML'i (`junit.xml`) de üretir. tw-pass: testler geçer; tw-fail: HEP kalır (çıktıda yine de "Tüm testler geçti" yazar);
 *     tw-fix: ilk turda kalır, "Düzeltme turu" görevi gelince `fixed.flag` yazar ve testler geçer.
 *     `broken.flag` dosyası varsa içindeki düğüm kimliğinin (boşsa ilk düğümün) testi kalır (eskiler bozuldu senaryosu).
 *   --manual           sonuç bloğuna bir `manual` madde ekler (T-08)
 *   --task-log <klasör> aldığı her görev metnini <klasör>/task-N.md olarak kaydeder
 *   llm kipi: normal gibi, ek olarak STUDIO_MODEL_BASE_URL adresine STUDIO_MODEL_API_KEY ile bir /chat/completions isteği atar (K-02b)
 *   --env-out <dosya>   env kipi: çocuk sürecin ortamını (JSON) buraya döker
 *   --pid-out <dosya>   slow/stubborn: kendi ve torun sürecin pid'lerini buraya yazar
 *   --argv-out <dosya>  argv kipi: aldığı argümanları (JSON) buraya yazar
 *   --task <dosya>      görevi dosyadan oku (verilmezse stdin)
 *   --input-format stream-json  Antigravity akış kipi: stdin'in ilk satırı {"event":"user","message":{"content":"<görev>"}} olarak okunur
 *     ve sonuç {"event":"result","result":{"status":"SUCCESS","response":...}} satırı olarak basılır (--output-format stream-json ile).
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const mode = opt("mode") ?? "normal";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (opt("argv-out")) fs.writeFileSync(opt("argv-out"), JSON.stringify(argv));
if (opt("env-out")) fs.writeFileSync(opt("env-out"), JSON.stringify(process.env));

const taskFile = opt("task");
const streamIn = opt("input-format") === "stream-json";
const rawIn = taskFile ? fs.readFileSync(taskFile, "utf8") : fs.readFileSync(0, "utf8");
const task = streamIn ? JSON.parse(rawIn.split("\n")[0]).message.content : rawIn;
// "Eklenecek düğümler" / "Değişen düğümler" bölümlerindeki `kimlik` değerleri
const ids = [...task.matchAll(/^- `([^`]+)` /gm)].map((m) => m[1]).filter((id, i, a) => a.indexOf(id) === i);
const taskIds = ids;

if (opt("task-log")) {
  fs.mkdirSync(opt("task-log"), { recursive: true });
  const n = fs.readdirSync(opt("task-log")).filter((f) => f.startsWith("task-")).length + 1;
  fs.writeFileSync(path.join(opt("task-log"), `task-${n}.md`), task);
}
const twMode = mode.startsWith("tw-");
const block = (done) => {
  const body = { done, notes: "sahte ajan" };
  if (twMode) body.tests = Object.fromEntries(taskIdsOnly().map((id) => [id, [`${id}: ölçüt bir`, `${id}: ölçüt iki`]]));
  if (argv.includes("--manual")) body.manual = [{ nodeId: taskIdsOnly()[0], text: "Ekranı gözle kontrol et" }];
  return `<<<PROJE-EVRIM-SONUC\n${JSON.stringify(body)}\nPROJE-EVRIM-SONUC>>>`;
};
/** Görev metninde iş olarak geçen (bağlam olmayan) düğüm kimlikleri: "Eklenecek"/"Değişen"/"Bu adımın düğümleri" bölümleri. */
function taskIdsOnly() {
  const m = task.match(/## (?:Eklenecek düğümler|Değişen düğümler|Bu adımın düğümleri)[\s\S]*?(?=\n## |$)/g) ?? [];
  return [...new Set(m.flatMap((sec) => [...sec.matchAll(/^- `([^`]+)` /gm)].map((x) => x[1])))];
}

if (mode === "slow" || mode === "stubborn") {
  if (mode === "stubborn") process.on("SIGTERM", () => console.log("SIGTERM yok sayıldı"));
  const gc = spawn("sleep", ["300"], { stdio: "ignore" }); // torun süreç: aynı süreç grubunda
  if (opt("pid-out")) fs.writeFileSync(opt("pid-out"), JSON.stringify({ agent: process.pid, grandchild: gc.pid }));
  console.log("başladı ğüşiöç");
  for (let i = 0; i < 600; i++) { console.log(`ilerleme ${i}`); await sleep(100); }
  process.exit(0);
}
if (mode === "flood") {
  const line = "x".repeat(1023) + "\n";
  for (;;) { process.stdout.write(line); await sleep(1); }
}

if (mode === "llm") {
  const r = await fetch(`${process.env.STUDIO_MODEL_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.STUDIO_MODEL_API_KEY ?? ""}` },
    body: JSON.stringify({ model: process.env.STUDIO_MODEL_NAME, messages: [{ role: "user", content: "ajan isteği" }] }),
  });
  console.log("llm durumu: " + r.status);
}

if (twMode) {
  const work = taskIdsOnly();
  const isFix = task.startsWith("# Düzeltme turu");
  if (isFix && mode === "tw-fix") fs.writeFileSync("fixed.flag", "1");
  const failMode = mode === "tw-fail" ? "always" : mode === "tw-fix" ? "until-fixed" : "never";
  // Test dosyasını SADECE ilk turda yaz (düzeltme turu testleri silmez/gevşetmez).
  if (!isFix) {
    fs.writeFileSync(
      "test.mjs",
      `import fs from "node:fs";
const ids = ${JSON.stringify(work)};
const failMode = ${JSON.stringify(failMode)};
const broken = fs.existsSync("broken.flag");
const fixed = fs.existsSync("fixed.flag");
await new Promise((r) => setTimeout(r, 300)); // "test çalışıyor" durumu gözlenebilsin
const brokenId = broken ? fs.readFileSync("broken.flag", "utf8").trim() : "";
const failIds = broken ? (brokenId ? [brokenId] : ids.slice(0, 1)) : failMode === "always" || (failMode === "until-fixed" && !fixed) ? ids : [];
const cases = ids.flatMap((id) => ["ölçüt bir", "ölçüt iki"].map((c) => \`<testcase classname="fake" name="\${id}: \${c}">\${failIds.includes(id) ? '<failure message="beklenen değil"/>' : ""}</testcase>\`));
fs.writeFileSync("junit.xml", \`<?xml version="1.0"?><testsuites><testsuite name="fake" tests="\${cases.length}">\${cases.join("")}</testsuite></testsuites>\`);
for (let i = 0; i < 300; i++) console.log("ilerleme satırı " + i);
for (const id of failIds) console.log("\\u001b[31mKALDI\\u001b[0m " + id + ": beklenen 1, gelen 2");
process.exitCode = failIds.length ? 1 : 0; // process.exit() değil: ebeveyn geç okursa yazılmamış çıktı kesilir
`
    );
  }
  if (mode === "tw-fail") console.log("Tüm testler geçti.");
}
fs.mkdirSync("src", { recursive: true });
fs.writeFileSync("src/ajan-ciktisi.txt", `görev ${task.length} bayt\n`);
fs.writeFileSync("ajan-notu.txt", `ids: ${taskIds.join(",")}\n`);
// Adım adım görev: "Bu adımın düğümleri" bölümündeki her düğüm için adim-<kimlik>.txt yazar.
const stepSec = task.match(/## Bu adımın düğümleri[\s\S]*?(?=\n## |$)/);
if (stepSec) for (const m of stepSec[0].matchAll(/^- `([^`]+)` /gm)) fs.writeFileSync(`adim-${m[1]}.txt`, "x");
console.log("görev okundu: " + task.split("\n")[0]);
console.log("dosyalar yazıldı");
if (mode === "commit") {
  execFileSync("git", ["add", "-A"]);
  execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@a", "commit", "-qm", "ajan commit"]);
  console.log("commit atıldı");
}
if (mode === "fail") { console.log("hata: bir şey bozuldu"); process.exit(3); }
if (streamIn) {
  console.log(JSON.stringify({ event: "init", init: { cwd: process.cwd() } }));
  console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "Bitti.\n" + block([...taskIds, "uydurma-kimlik"]) } }));
} else if (mode !== "noblock") console.log("Bitti.\n" + block([...taskIds, "uydurma-kimlik"]));
else console.log("Bitti ama blok yok.");
