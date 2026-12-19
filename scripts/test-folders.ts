/**
 * Kodla klasör yardımcıları (gezgin, yeni klasör, git deposu yapma, otomatik klasör): ev dizini geçici bir klasöre
 * yönlendirilir (HOME), gerçek ev dizinine hiç dokunulmaz.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mkTmp } from "./tmp";

const HOME = fs.realpathSync(mkTmp("studio-folders-home-"));
process.env.HOME = HOME;

import { browseDirs, makeFolder, initRepo, autoFolder, folderSlug } from "../src/lib/runs/folders";
import { validateWorkspacePath } from "../src/lib/runs/workspace";
import { runGit } from "../src/lib/runs/git";

const msg = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

async function main() {
  // Yazım kuralı: Türkçe harfler sadeleşir, boş kalırsa "proje".
  assert.equal(folderSlug("Borsa Robotu"), "Borsa_Robotu");
  assert.equal(folderSlug("Çılgın Şöför Ğ İ Ü"), "Cilgin_Sofor_G_I_U");
  assert.equal(folderSlug("***"), "proje");
  assert.ok(folderSlug("a".repeat(200)).length <= 60);

  // Gezgin: Documents yoksa ev dizini; gizli klasörler görünmez; yukarı çıkış ev dizininde biter.
  fs.mkdirSync(path.join(HOME, "alfa"));
  fs.mkdirSync(path.join(HOME, ".gizli"));
  fs.writeFileSync(path.join(HOME, "dosya.txt"), "x");
  let b = await browseDirs();
  assert.equal(b.path, HOME);
  assert.equal(b.parent, null);
  assert.deepEqual(b.dirs.map((d) => d.name), ["alfa"]);
  fs.mkdirSync(path.join(HOME, "Documents"));
  b = await browseDirs();
  assert.equal(b.path, path.join(HOME, "Documents"));
  assert.equal(b.parent, HOME);

  // Ev dizini dışı, olmayan yol, göreli yol, dosya yolu reddedilir.
  assert.match((await msg(browseDirs("/etc"))) ?? "", /ev dizin/i);
  assert.match((await msg(browseDirs(path.join(HOME, "yok")))) ?? "", /bulunamadı/);
  assert.match((await msg(browseDirs("alfa"))) ?? "", /mutlak/);
  assert.match((await msg(browseDirs(path.join(HOME, "dosya.txt")))) ?? "", /klasör değil/);
  // Ev dizini dışına çıkan sembolik bağ içine girilemez.
  fs.symlinkSync("/etc", path.join(HOME, "kacak"));
  assert.match((await msg(browseDirs(path.join(HOME, "kacak")))) ?? "", /ev dizin/i);

  // Yeni klasör: ad kuralları ve çakışma.
  const yeni = await makeFolder(HOME, "proje bir");
  assert.equal(yeni, path.join(HOME, "proje bir"));
  for (const bad of ["", "  ", "a/b", "..", ".gizli2", "a\\b", "x".repeat(81)]) assert.ok(await msg(makeFolder(HOME, bad)), `ad reddedilmeli: ${JSON.stringify(bad)}`);
  assert.match((await msg(makeFolder(HOME, "alfa"))) ?? "", /zaten var/);
  assert.ok(await msg(makeFolder("/etc", "x")), "ev dizini dışına klasör açılamaz");

  // git deposu yapma: .git + en az bir kayıt; ikinci çağrı yeni kayıt eklemez; ev dizini yapılamaz.
  const repo = await initRepo(path.join(HOME, "alfa"));
  assert.ok(fs.existsSync(path.join(repo, ".git")));
  const count = async () => Number((await runGit(repo, ["rev-list", "--count", "HEAD"])).stdout.trim());
  assert.equal(await count(), 1);
  await initRepo(repo);
  assert.equal(await count(), 1);
  assert.match((await msg(initRepo(HOME))) ?? "", /Ev dizini/);
  assert.ok(await msg(initRepo("/etc")));
  // Çalışma klasörü kuralı artık geçer (git deposu, kök, ev dizini içinde, gizli değil).
  assert.equal(await validateWorkspacePath(repo), repo);

  // Yol kuralları git init'ten ÖNCE sınanır: yasak yol .git'siz de reddedilir (allowNonGit yalnız git denetimini atlar).
  assert.ok(await msg(validateWorkspacePath(HOME, { allowNonGit: true })));
  assert.ok(await msg(validateWorkspacePath("/etc", { allowNonGit: true })));
  assert.ok(await msg(validateWorkspacePath(path.join(HOME, ".gizli"), { allowNonGit: true })));
  assert.equal(await validateWorkspacePath(path.join(HOME, "proje bir"), { allowNonGit: true }), path.join(HOME, "proje bir"));
  assert.match((await msg(validateWorkspacePath(path.join(HOME, "proje bir")))) ?? "", /git deposu değil/);

  // Otomatik: Documents altında proje adıyla, çakışınca _2, _3; hepsi git deposu ve çalışma klasörü olarak geçerli.
  const a1 = await autoFolder("Borsa Robotu");
  const a2 = await autoFolder("Borsa Robotu");
  const a3 = await autoFolder("Borsa Robotu");
  assert.equal(a1, path.join(HOME, "Documents", "Borsa_Robotu"));
  assert.equal(a2, path.join(HOME, "Documents", "Borsa_Robotu_2"));
  assert.equal(a3, path.join(HOME, "Documents", "Borsa_Robotu_3"));
  for (const a of [a1, a2, a3]) assert.equal(await validateWorkspacePath(a), a);
  // Documents hiç yoksa kendisi açılır.
  fs.rmSync(path.join(HOME, "Documents"), { recursive: true, force: true });
  assert.equal(await autoFolder("Çok Güzel"), path.join(HOME, "Documents", "Cok_Guzel"));

  console.log("PASS: klasör gezgini, yeni klasör, git deposu yapma ve otomatik klasör");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
