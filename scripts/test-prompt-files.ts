/** U-05: `# DOSYA: <ad>` bölümlerini ayırma. */
import assert from "node:assert/strict";
import { splitPromptFiles, safeFileName } from "../src/lib/prompt-files";
import { buildPromptMessages } from "../src/lib/llm/prompts";
import type { Structure } from "../src/lib/types";

const docs = `# DOSYA: PRD.md\n\n## Özet\nÜrün...\n\n# DOSYA: ARCHITECTURE.md\n\n## Mimari\nKatmanlar\n\n# DOSYA: TASKS.md\n\n- [ ] görev 1\n- [ ] görev 2\n`;
{
  const f = splitPromptFiles(docs);
  assert.deepEqual(f.map((x) => x.name), ["PRD.md", "ARCHITECTURE.md", "TASKS.md"]);
  assert.equal(f[0].content, "## Özet\nÜrün...");
  assert.equal(f[2].content, "- [ ] görev 1\n- [ ] görev 2");
}
// "Herşey": önceki bölümler dosya sayılmaz, bölümler arası ayraç dosyaya girmez
{
  const all = `# BÖLÜM: Tek Parça Ana Prompt\n\nana prompt # DOSYA gibi görünmeyen satır\n\n---\n\n# BÖLÜM: Fazlı Uygulama Planı\n\nfaz 1\n\n---\n\n# BÖLÜM: Teknik Doküman Paketi\n\n# DOSYA: PRD.md\nprd\n\n# DOSYA: \`TASKS.md\`\ngörevler\n\n---\n\n# BÖLÜM: Sonraki\n\nbaşka`;
  const f = splitPromptFiles(all);
  assert.deepEqual(f.map((x) => x.name), ["PRD.md", "TASKS.md"]);
  assert.equal(f[1].content, "görevler");
}
// bölüm yoksa boş
assert.deepEqual(splitPromptFiles("# Başlık\n\nsadece metin"), []);
assert.deepEqual(splitPromptFiles(""), []);
// güvenli ad
assert.equal(safeFileName("docs/../etc/PRD.md"), "PRD.md");
assert.equal(safeFileName("**ARCH ITEKTUR**"), "ARCH-ITEKTUR.md");
assert.equal(safeFileName("..."), "dosya.md");
assert.equal(safeFileName("../../x.sh"), "x.sh");
// aynı ad
assert.deepEqual(splitPromptFiles("# DOSYA: A.md\nbir\n# DOSYA: A.md\niki").map((x) => x.name), ["A.md", "A-2.md"]);
console.log("PASS U-05: DOSYA bölümleri ayrılır, BÖLÜM/--- dosyaya girmez, bölüm yoksa boş, adlar güvenli");

// "steps" biçimi: kullanıcı iletisi adım sayısının sabit olmadığını ve onaysız ilerlememeyi söyler
const stepsUser = buildPromptMessages("Deneme", { nodes: [], edges: [], techDecisions: [] } as unknown as Structure, "steps")[1].content;
assert.ok(stepsUser.includes("Adım sayısı sabit DEĞİL"));
assert.ok(stepsUser.includes("onay vermeden sonraki adıma BAŞLAMA"));
console.log("PASS steps: çok aşamalı prompt biçimi talimatı");
