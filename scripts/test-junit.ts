/** T-06: dar JUnit XML ayrıştırıcısı, güvenli dosya okuma ve düğüm-test eşleme kuralları. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_JUNIT_BYTES, parseJUnit, readJUnitFile, validateResultFileSetting } from "../src/lib/runs/junit";
import { failedNodeIds, nameMentionsNode } from "../src/lib/runs/test-store";

// 1) ayrıştırma: sonuçlar, varlıklar, CDATA, yorum, tek tırnak, iç içe suite
{
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE foo>
<!-- <testcase name="yorumda"><failure/></testcase> -->
<testsuites>
  <testsuite name="dış">
    <testsuite name="iç">
      <testcase classname="a.B" name="geçen test"/>
      <testcase classname='a.B' name='tek &amp; tırnak &lt;x&gt; &#252;'><failure message="m"><![CDATA[<testcase name="cdata içi"/>]]></failure></testcase>
      <testcase classname="a.B" name="hata"><error type="E">x</error></testcase>
      <testcase classname="a.B" name="atlanan"><skipped/></testcase>
      <testcase name="sınıfsız"></testcase>
    </testsuite>
  </testsuite>
</testsuites>`;
  const r = parseJUnit(xml);
  assert.equal(r.total, 5);
  assert.deepEqual(r.passed.map((c) => c.n), ["geçen test", "sınıfsız"]);
  assert.deepEqual(r.failed.map((c) => c.n), ["tek & tırnak <x> ü", "hata"]);
  assert.equal(r.skipped, 1);
  assert.equal(r.failed[0].c, "a.B");
  // tek <testsuite> kök, sonuç yok
  assert.equal(parseJUnit('<testsuite name="x" tests="0"/>').total, 0);
  // geçersiz/ilgisiz
  assert.throws(() => parseJUnit("merhaba"), /JUnit XML değil/);
  assert.throws(() => parseJUnit("<html><body/></html>"), /JUnit XML değil/);
  assert.throws(() => parseJUnit("x".repeat(MAX_JUNIT_BYTES + 1)), /çok büyük/);
  // failure yalnız KENDİ testcase'ini etkiler
  const two = parseJUnit('<testsuite><testcase name="a"><failure/></testcase><testcase name="b"/></testsuite>');
  assert.deepEqual([two.failed.map((c) => c.n), two.passed.map((c) => c.n)], [["a"], ["b"]]);
  console.log("PASS T-06: JUnit ayrıştırıcı (varlıklar, CDATA, yorum, tek tırnak, iç içe suite, failure/error/skipped, geçersiz girdi)");
}

// 2) güvenli dosya okuma
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-junit-"));
  const ws = path.join(tmp, "ws");
  fs.mkdirSync(path.join(ws, "out"), { recursive: true });
  const ok = '<testsuite><testcase name="a"/></testsuite>';
  fs.writeFileSync(path.join(ws, "out", "r.xml"), ok);
  const t0 = Date.now() - 1000;
  const good = readJUnitFile(ws, "out/r.xml", t0);
  assert.ok(good.ok && good.result.total === 1);
  const reason = (rel: string, start = t0) => { const r = readJUnitFile(ws, rel, start); return r.ok ? "OK" : r.reason; };
  assert.match(reason("yok.xml"), /bulunamadı/);
  assert.match(reason("/etc/passwd"), /göreli/);
  assert.match(reason("../disarida.xml"), /bulunamadı|dışında/);
  fs.writeFileSync(path.join(tmp, "disarida.xml"), ok);
  assert.match(reason("../disarida.xml"), /dışında/, ".. ile kaçış");
  fs.symlinkSync(path.join(tmp, "disarida.xml"), path.join(ws, "bag.xml"));
  assert.match(reason("bag.xml"), /dışında/, "sembolik bağ ile kaçış");
  assert.match(reason("out"), /dosya değil/);
  assert.match(reason("out/r.xml", Date.now() + 60_000), /eski/, "eski sonuç okunmaz");
  fs.writeFileSync(path.join(ws, "buyuk.xml"), Buffer.alloc(MAX_JUNIT_BYTES + 10, 0x20));
  assert.match(reason("buyuk.xml"), /çok büyük/);
  fs.writeFileSync(path.join(ws, "bozuk.xml"), "<html/>");
  assert.match(reason("bozuk.xml"), /okunamadı: Dosya geçerli bir JUnit XML değil/);
  assert.equal(validateResultFileSetting("  out/r.xml "), "out/r.xml");
  assert.equal(validateResultFileSetting(""), "");
  assert.throws(() => validateResultFileSetting("a/../../b"), /'\.\.'/);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("PASS T-06: sonuç dosyası yalnız çalışma klasöründen, göreli yolla, düz dosya, boyut sınırlı, güncel; .. ve sembolik bağ kaçışı reddedilir");
}

// 3) düğüm eşleme: eşleme adı + kimlik sözcüğü; "ozl-a" "ozl-ab"'ı eşlemez; çıktı metninde arama yok
{
  assert.ok(nameMentionsNode("ozl-a: gecikme faizi", "ozl-a"));
  assert.ok(nameMentionsNode("Test[ozl-a]", "ozl-a"));
  assert.ok(!nameMentionsNode("ozl-ab: x", "ozl-a"));
  assert.ok(!nameMentionsNode("x-ozl-a", "ozl-a"));
  const junit = { total: 3, skipped: 0, truncated: false, passed: [{ c: "", n: "b: tamam" }], failed: [{ c: "pkg.Suite", n: "Kira hesapla" }, { c: "", n: "ozl-c: kalan" }] };
  const mapped = new Map([["ozl-a", ["kira hesapla"], ], ["ozl-b", ["pkg.Suite Kira hesapla"]], ["ozl-d", ["başka test"]]]);
  assert.deepEqual(failedNodeIds(junit, mapped, ["ozl-a", "ozl-b", "ozl-c", "ozl-d", "ozl-ca"]), ["ozl-a", "ozl-b", "ozl-c"], "birebir ad, 'sınıf ad' ve kimlik sözcüğü; diğerleri değil");
  console.log("PASS T-06: düğüm eşleme (birebir ad, sınıf+ad, kimlik sözcüğü); alt dizge ve çıktı metni araması yok");
}
