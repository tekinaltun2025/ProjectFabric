#!/usr/bin/env node
/**
 * Sahte kod ajanı (testler için): görevi stdin'den (ya da --task <dosya>) okur, çalışma klasörüne dosya yazar,
 * sonuç bloğunu basar. Gerçek ajan DEĞİLDİR.
 *   --mode normal | commit | slow | stubborn | fail | env | noblock | flood | argv | llm
 *   llm kipi: normal gibi, ek olarak STUDIO_MODEL_BASE_URL adresine STUDIO_MODEL_API_KEY ile bir /chat/completions isteği atar (K-02b)
 *   --env-out <dosya>   env kipi: çocuk sürecin ortamını (JSON) buraya döker
 *   --pid-out <dosya>   slow/stubborn: kendi ve torun sürecin pid'lerini buraya yazar
 *   --argv-out <dosya>  argv kipi: aldığı argümanları (JSON) buraya yazar
 *   --task <dosya>      görevi dosyadan oku (verilmezse stdin)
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
const task = taskFile ? fs.readFileSync(taskFile, "utf8") : fs.readFileSync(0, "utf8");
// "Eklenecek düğümler" / "Değişen düğümler" bölümlerindeki `kimlik` değerleri
const ids = [...task.matchAll(/^- `([^`]+)` /gm)].map((m) => m[1]).filter((id, i, a) => a.indexOf(id) === i);
const taskIds = ids;

const block = (done) => `<<<PROJE-EVRIM-SONUC\n${JSON.stringify({ done, notes: "sahte ajan" })}\nPROJE-EVRIM-SONUC>>>`;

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

fs.mkdirSync("src", { recursive: true });
fs.writeFileSync("src/ajan-ciktisi.txt", `görev ${task.length} bayt\n`);
fs.writeFileSync("ajan-notu.txt", `ids: ${taskIds.join(",")}\n`);
console.log("görev okundu: " + task.split("\n")[0]);
console.log("dosyalar yazıldı");
if (mode === "commit") {
  execFileSync("git", ["add", "-A"]);
  execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@a", "commit", "-qm", "ajan commit"]);
  console.log("commit atıldı");
}
if (mode === "fail") { console.log("hata: bir şey bozuldu"); process.exit(3); }
if (mode !== "noblock") console.log("Bitti.\n" + block([...taskIds, "uydurma-kimlik"]));
else console.log("Bitti ama blok yok.");
