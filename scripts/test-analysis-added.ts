/** Analiz maddelerinin "projeye eklendi" durumu (src/lib/analysis-added.ts): sürümden, taslaktan ve etkin netleştirmeden türer. */
import assert from "node:assert/strict";
import { addLine, addState, batchAddText, type AddSource } from "../src/lib/analysis-added";

const src = (over: Partial<AddSource> = {}): AddSource => ({ versions: [], draft: null, clarify: null, ...over });

// Hiçbir yerde geçmiyorsa seçilebilir.
assert.equal(addState("gaps", "Giriş akışı yok", src()), null);

// Toplu metin: her madde kendi satırında, tür öneki ile.
const batch = batchAddText([{ kind: "gaps", item: "A eksik" }, { kind: "contradictions", item: "B çelişkili" }]);
assert.equal(batch, "Analiz raporundaki eksik: A eksik\nAnaliz raporundaki çelişki: B çelişkili");

// Kabul edilen sürüm: tekli ekleme, soru-cevap dökümü eklenmiş hâliyle bile "eklendi".
const withTranscript = `${addLine("gaps", "A eksik")}\n\n--- Netleştirme Soruları ve Yanıtları ---\nS: ...\nC: ...`;
assert.equal(addState("gaps", "A eksik", src({ versions: [{ userInput: withTranscript }] })), "added");
// Toplu ekleme: her iki madde de "eklendi", üçüncüsü değil.
const s2 = src({ versions: [{ userInput: batch }] });
assert.equal(addState("gaps", "A eksik", s2), "added");
assert.equal(addState("contradictions", "B çelişkili", s2), "added");
assert.equal(addState("gaps", "C eksik", s2), null);

// Tür ayrımı: aynı metin eksik olarak eklenmişse çelişki olarak "eklendi" sayılmaz.
assert.equal(addState("contradictions", "A eksik", s2), null);

// Önek tuzağı: "X" maddesi, "X ve Y" maddesi eklenince eklenmiş sayılmaz.
assert.equal(addState("gaps", "X", src({ versions: [{ userInput: addLine("gaps", "X ve Y") }] })), null);

// Bekleyen taslak ve etkin netleştirme: "pending". İptal edilmiş/tamamlanmış oturum sayılmaz.
assert.equal(addState("gaps", "A eksik", src({ draft: { userInput: batch } })), "pending");
assert.equal(addState("gaps", "A eksik", src({ clarify: { status: "active", userInput: batch } })), "pending");
assert.equal(addState("gaps", "A eksik", src({ clarify: { status: "cancelled", userInput: batch } })), null);
assert.equal(addState("gaps", "A eksik", src({ clarify: { status: "completed", userInput: batch } })), null);

// Sürüm taslaktan önceliklidir.
assert.equal(addState("gaps", "A eksik", src({ versions: [{ userInput: batch }], draft: { userInput: batch } })), "added");

console.log("PASS: analiz maddesi durumu (eklendi / bekliyor / seçilebilir)");
