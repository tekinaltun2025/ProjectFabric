import type { ChatMessage } from "./client";
import type { Structure, PromptFormat } from "../types";
import type { ClarifyRound } from "../clarify-store";
import type { DeltaInput } from "../delta";

/**
 * Sistem prompt şablonları (Türkçe).
 * KRİTİK KURAL: LLM mevcut düğüm ID'lerini korur; farkı computeProjectDiff
 * fonksiyonu deterministik hesaplar. Modele asla "diff üret" denmez.
 */

const ID_RULES = `
DÜĞÜM ID KURALLARI (KESİNLİKLE UY):
1. Mevcut yapıdaki her düğümün, kenarın ve teknik kararın ID'sini AYNEN kullan; mevcut bir öğeye yalnızca bu ID ile update veya remove uygula.
2. Mevcut bir öğeyi değiştirmek için "add" KULLANMA (var olan ID'ye add geçersizdir); "update" kullan. ID'sini asla değiştirme.
3. Yalnızca YENİ eklenen öğelere yeni, benzersiz, kısa ve anlamlı ID ver (örn. "mod-odeme", "feat-fatura-listesi"). ID'ler küçük harf, tire içerebilir; boşluk ve Türkçe karakter kullanma.
4. Bir öğeyi kaldırmak (remove) ancak kullanıcı açıkça isterse mümkündür; aksi halde HİÇBİR mevcut öğeyi silme. Silmeler kullanıcı onayı olmadan uygulanmaz.
5. "root" ID'li kök düğüm her zaman kalır; silinemez.
6. Her düğümün parentId'si yapıdaki geçerli bir düğüm ID'si olmalı (hiyerarşi: Kök -> Modüller -> Özellikler/Ekranlar/Veri Varlıkları/Entegrasyonlar/Kurallar). Aynı yanıtta eklediğin düğümü parentId olarak kullanabilirsin.
7. Kenarların source ve target'ı geçerli düğüm ID'leri olmalı (aynı yanıtta eklenenler dahil); kendine dönen kenar yasak.
8. type yalnızca şunlardan biri olabilir: module | feature | data_model | integration | rule | screen.
9. priority: low | medium | high. status: planned | in_progress | done. "verified" durumunu ASLA sen atama; yalnız testler geçince uygulama atar.
10. Aynı öğeye (aynı tür ve ID) yalnızca TEK işlem uygula; yeni bir düğümü hem add hem update etme, son değerleri add içinde ver.

KABUL ÖLÇÜTÜ KURALLARI (acceptance):
11. Yeni eklediğin her "feature", "rule" ve "screen" düğümüne "acceptance" dizisiyle 2-4 somut, otomatik ya da elle SINANABİLİR ölçüt yaz. Her ölçüt bir girdi/koşul ve beklenen sonucu içersin (örn. "Vadesi geçmiş bir kira kaydı için fatura oluşturulursa gecikme faizi eklenir ve toplam tutar güncellenir"). "Çalışmalı", "düzgün olmalı", "kullanıcı dostu olmalı" gibi boş ifadeler YASAK. Diğer türlerde (module, data_model, integration) acceptance isteğe bağlıdır.
12. Mevcut düğümlere KENDİLİĞİNDEN ölçüt ekleme ya da ölçütlerini değiştirme (gereksiz "değişti" gürültüsü üretir); yalnız kullanıcının eklemesi açıkça ölçüt istiyorsa ya da bir düğümün anlamını zaten değiştiriyorsan, ilgili düğümün "acceptance" alanını update ile TAM LİSTE olarak ver.
`.trim();

export function buildIterateMessages(
  projectTitle: string,
  prevStructure: Structure,
  userInput: string
): ChatMessage[] {
  const system = `Sen bir yazılım mimarısın. Görevin: kullanıcının proje fikrine yaptığı yeni eklemeyi, projenin mevcut yapısal JSON şemasına HİÇBİR MEVCUT YAPIYI BOZMADAN entegre etmek. Yapının TAMAMINI yazma; yalnızca değişiklikleri (ops) ve kısa bir özeti döndür. Kod, işlemleri mevcut yapıya uygular ve farkı hesaplar.

${ID_RULES}

ÇIKTI KURALLARI:
- Yalnızca geçerli bir JSON nesnesi yaz. Markdown, kod çiti, açıklama YASAK.
- Şema: { "changeSummary": string, "overview"?: { "summary"?: string, "problem"?: string, "targetAudience"?: string }, "ops": Op[] }
- Op biçimleri (op: add | update | remove, kind: node | edge | techDecision):
  { "op": "add", "kind": "node", "item": { "id": string, "parentId": string|null, "type": string, "title": string, "description": string, "priority": string, "status": string, "acceptance": string[] } }
  { "op": "add", "kind": "edge", "item": { "id": string, "source": string, "target": string, "label": string } }
  { "op": "add", "kind": "techDecision", "item": { "id": string, "title": string, "rationale": string } }
  { "op": "update", "kind": "node", "id": string, "changes": { YALNIZ değişen alanlar: parentId, type, title, description, priority, status, acceptance (tam liste) } }
  { "op": "update", "kind": "edge", "id": string, "changes": { source, target, label alanlarından değişenler } }
  { "op": "update", "kind": "techDecision", "id": string, "changes": { title, rationale alanlarından değişenler } }
  { "op": "remove", "kind": "node" | "edge" | "techDecision", "id": string }
- update'te değişmeyen alanları YAZMA; yazılmayan alanlar aynen kalır.
- overview: yalnızca değişen alanları ver; hiçbiri değişmediyse overview'i hiç yazma. Mevcut bilgiyi koru, yeni eklemeyle genişlet.
- changeSummary: bu eklemeyle neyin değiştiğini anlatan 1-3 cümlelik Türkçe özet. Diff listesi ÜRETME.
- ops boş olmamalı (overview tek başına da yeterlidir).
- Yeni ekleme belirsizse makul mimari varsayımlar yap ve description'da belirt.
- Tüm başlık ve açıklamalar Türkçe olsun.`;

  const isEmpty = prevStructure.nodes.length === 1 && prevStructure.nodes[0].id === "root" && prevStructure.edges.length === 0 && prevStructure.techDecisions.length === 0;
  const user = isEmpty
    ? `PROJE: ${projectTitle}\n\nBu proje henüz boş: yapıda yalnızca "root" kök düğümü var (aşağıda). İlk ekleme olarak aşağıdaki fikri tam bir yapıya dönüştür; TÜM düğümleri, kenarları ve teknik kararları "add" ile ekle (root zaten var, onu add etme; gerekirse overview ver). Alt modüller, özellikler, veri modelleri, ekranlar ve teknik kararlar üret.\n\nMEVCUT YAPISAL JSON:\n${JSON.stringify(prevStructure)}\n\nKULLANICININ İLK EKLEMESİ:\n${userInput}\n\nYanıtı { changeSummary, overview, ops } JSON'u olarak üret.`
    : `PROJE: ${projectTitle}\n\nMEVCUT YAPISAL JSON (ID'leri aynen kullan):\n${JSON.stringify(prevStructure)}\n\nKULLANICININ YENİ EKLEMESİ:\n${userInput}\n\nYalnızca değişiklikleri içeren { changeSummary, overview?, ops } JSON'unu üret; yapının tamamını tekrar yazma.`;

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function buildAnalyzeMessages(projectTitle: string, structure: Structure): ChatMessage[] {
  const system = `Sen kıdemli, eleştirel bir yazılım mimarısın. Verilen proje yapısını analiz et ve yapılandırılmış bir rapor üret.
ÇIKTI: Yalnızca geçerli JSON. Şema:
{
  "strengths": string[],        // Güçlü yönler
  "gaps": string[],             // Eksik kalan / tanımsız noktalar (örn. yetkilendirme unutulmuş, hata senaryosu yok)
  "contradictions": string[],   // Mantıksal çelişkiler (farklı eklemeler birbiriyle çakışıyorsa)
  "risks": string[],            // Teknik riskler ve darboğazlar
  "scores": { "scope": number, "architectureClarity": number, "feasibility": number, "overall": number }
}
Puanlar 0-100 arası: scope=Kapsam netliği, architectureClarity=Mimari netlik, feasibility=Uygulanabilirlik, overall=genel olgunluk.
Somut ol: genel geçer laf değil, bu projeye özgü tespitler yaz. Her madde 1-2 cümle. Türkçe yaz. Çelişki yoksa contradictions boş dizi olabilir.`;
  return [
    { role: "system", content: system },
    {
      role: "user",
      content: `PROJE: ${projectTitle}\n\nGÜNCEL YAPI:\n${JSON.stringify(structure)}\n\nAnaliz raporunu JSON olarak üret.`,
    },
  ];
}

export function buildSuggestMessages(projectTitle: string, structure: Structure): ChatMessage[] {
  const system = `Sen bir ürün mimarısın. Projenin mevcut olgunluk düzeyine uygun, somut geliştirme önerileri üret.
ÇIKTI: Yalnızca geçerli JSON. Şema:
{ "suggestions": [ { "category": "feature"|"architecture"|"ux"|"quick_win", "title": string, "description": string, "impact": string } ] }
Kategoriler: feature=Yeni Özellik Önerileri, architecture=Mimari/Teknik İyileştirmeler, ux=Kullanıcı Deneyisi Fikirleri, quick_win=Hızlı Kazanımlar.
Her kategoriden en az 1, toplam 6-10 öneri üret. description: önerinin ne olduğunu ve projeye nasıl ekleneceğini anlatan 2-4 cümle (bu metin doğrudan "projeye ekleme" olarak işlenecek, yeterince somut olsun). impact: beklenen katkı, kısa. Türkçe yaz.`;
  return [
    { role: "system", content: system },
    {
      role: "user",
      content: `PROJE: ${projectTitle}\n\nGÜNCEL YAPI:\n${JSON.stringify(structure)}\n\nÖnerileri JSON olarak üret.`,
    },
  ];
}

export function buildPromptMessages(
  projectTitle: string,
  structure: Structure,
  format: Exclude<PromptFormat, "all" | "delta">
): ChatMessage[] {
  const base = `Sen, kod yazan yapay zeka araçlarına (Cursor, Claude Code, Copilot vb.) verilmek üzere eksiksiz geliştirme promptları hazırlayan bir kıdemli yazılım mimarısın. Projenin zaman içinde biriken TÜM detaylarını, modüllerini, iş kurallarını ve teknik kararlarını derle. Çıktı doğrudan Markdown olsun (JSON değil). Türkçe yaz; teknik terimler İngilizce kalabilir.`;

  const formatInstructions: Record<Exclude<PromptFormat, "all" | "delta">, string> = {
    master: `FORMAT: Tek Parça Ana Prompt (Master Prompt).
Şu bölümleri içersin:
1. Rol ve Hedef (kod yazan modele hitaben)
2. Proje Özeti, Problem, Hedef Kitle
3. Teknoloji Yığını ve Mimari (teknik kararlarla uyumlu)
4. Klasör Yapısı (ağaç olarak)
5. Veri Şeması (tüm veri modelleri, alanlar, ilişkiler)
6. API Uçları (metot, yol, istek/yanıt)
7. Modüller ve Özellikler (her düğümün gereksinimleri, iş kuralları)
8. UI Gereksinimleri (ekranlar, akışlar)
9. Kabul Kriterleri (test edilebilir maddeler)
Eksiksiz ve kendi kendine yeterli olsun; promptu alan model başka bağlama ihtiyaç duymasın.`,
    phased: `FORMAT: Fazlı Uygulama Planı.
Adım adım kodlama promptları üret:
- Faz 1: Altyapı (proje iskeleti, veritabanı, temel servisler)
- Faz 2: Çekirdek Özellikler (modüller ve iş kuralları)
- Faz 3: UI, Test ve Cila
Her faz, kod yazan modele doğrudan verilebilecek bağımsız bir prompt olsun; önceki fazın çıktısına referans versin. Her fazın sonunda doğrulama/acceptance kriterleri olsun.`,
    steps: `FORMAT: Çok Aşamalı, Onaylı Uygulama Planı.
İşi, kod yazan modelin tek oturumda bitirip doğrulayabileceği küçük adımlara böl. Adım sayısı sabit DEĞİL: projenin büyüklüğüne göre gerektiği kadar adım üret. Bir adım tek bir modülü ya da özelliği, en fazla birbirine sıkı bağlı küçük bir grubu kapsasın. Adımları bağımlılık sırasına göre diz (önce altyapı ve veri modeli, sonra onlara dayananlar). Yapıdaki her düğüm en az bir adımda geçsin; hiçbir düğüm dışarıda kalmasın.

Çıktı şu bölümlerden oluşsun:
1. "Çalışma Kuralları": kod yazan modele doğrudan hitap et ve şunları açıkça yaz:
   - Adımları sırayla yap; her seferinde YALNIZ bir adım.
   - Adımı bitirince DUR. Ne yaptığını, değişen dosyaları ve doğrulama sonucunu kısaca özetle; "Adım N tamam. Sonraki adıma geçeyim mi?" diye sor.
   - Kullanıcı açıkça onay vermeden sonraki adıma BAŞLAMA. Kullanıcı düzeltme isterse aynı adımda kal ve yeniden onay iste.
   - Bir adım tek oturuma sığmayacak kadar büyük çıkarsa, başlamadan önce onu alt adımlara böl ve bölünmüş planı onaya sun.
   - Sırası gelmemiş adımların işini yapma; önceki adımlarda çalışan kodu gereksiz yere yeniden yazma.
2. "Adım Listesi": numaralı kısa liste (adım adı, kapsadığı düğümler, bağımlı olduğu adımlar).
3. Her adım için "## Adım N: <ad>" başlığı altında: Amaç; Kapsam (ilgili düğümler, gereksinimler, iş kuralları); Yapılacaklar; Dokunulmayacaklar; Doğrulama (test edilebilir kabul ölçütleri; düğümde "acceptance" varsa aynen taşı); en sonda onay sorusu.`,
    docs: `FORMAT: Teknik Doküman Paketi.
Üç dosyayı tek Markdown çıktısında, her biri "# DOSYA: <ad>" başlığıyla ayrılmış olarak üret:
1. PRD.md — ürün gereksinim dokümanı (özet, hedef kitle, kullanıcı hikayeleri, özellikler, iş kuralları, kabul kriterleri)
2. ARCHITECTURE.md — mimari doküman (teknoloji yığını, modül diyagramı açıklaması, veri modeli, API tasarımı, teknik kararlar ve gerekçeleri)
3. TASKS.md — görev listesi (uygulanabilir, sıralı, checkbox'lı görevler; fazlara gruplanmış)`,
  };

  return [
    { role: "system", content: base },
    {
      role: "user",
      content: `PROJE: ${projectTitle}\n\nTÜM PROJE YAPISI (modüller, özellikler, veri modelleri, kurallar, ekranlar, entegrasyonlar, teknik kararlar):\n${JSON.stringify(structure, null, 1)}\n\n${formatInstructions[format]}\n\nMarkdown çıktısını üret.`,
    },
  ];
}

/**
 * U-04 fark promptu: kod yazan modele yalnız iki sürüm arasındaki farkı uygulatır.
 * Girdi `buildDeltaInput` çıktısıdır; değişmemiş düğümlerin açıklamaları buraya girmez.
 */
export function buildDeltaMessages(projectTitle: string, fromVersion: number, toVersion: number, delta: DeltaInput): ChatMessage[] {
  const system = `Sen, kod yazan yapay zeka araçlarına (Cursor, Claude Code, Copilot vb.) verilmek üzere FARK promptları hazırlayan bir kıdemli yazılım mimarısın. Girdide bir projenin iki sürümü arasındaki fark var (kod tarafından hesaplandı). Bu farkı, kod yazan modele doğrudan verilecek bir görev promptuna çevir.

KURALLAR:
- Promptu alan model projenin önceki sürümünü zaten kodlamış ve çalışan bir kod tabanı var. Ona açıkça söyle: YALNIZ bu farkı uygula; mevcut çalışan kodu yeniden yazma, yeniden düzenleme, silme.
- Yalnızca girdide verilen eklenen, değişen ve kaldırılan öğeleri iş olarak listele. "Bağlam" bölümündeki düğümler iş DEĞİLDİR; yalnız yapıyı anlamak içindir, onlar için görev yazma.
- Değişen öğelerde eski ve yeni değeri karşılaştırarak tam olarak neyin değiştiğini söyle.
- Düğümlerde "acceptance" (kabul ölçütleri) varsa bunları aynen, görevin doğrulama maddeleri olarak taşı; her ölçüt için otomatik test yazılması gerektiğini belirt.
- Kaldırılan öğeler için hangi kodun kaldırılacağını ya da kullanım dışı bırakılacağını belirt.
- Etkilenen bağlantıları (kenarlar) ve ilgili teknik kararları ilgili görevlerde an.
- Sonda doğrulama maddeleri ver: yalnız bu fark için test edilebilir kabul kriterleri.
- Çıktı doğrudan Markdown olsun (JSON değil). Türkçe yaz; teknik terimler İngilizce kalabilir.`;
  const { context, ...changes } = delta;
  const user = `PROJE: ${projectTitle}\nFARK: v${fromVersion} → v${toVersion}\n\nFARK (eklenen, değişen, kaldırılan; değişenlerde "before" eski, "after" yeni değerdir):\n${JSON.stringify(changes, null, 1)}\n\nBAĞLAM (hedef sürümdeki tüm düğümler; yalnız kimlik, tür, başlık; iş değildir):\n${JSON.stringify(context)}\n\nFark promptunu Markdown olarak üret.`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Yanıtlanmış turları "Soru / Yanıt" transkriptine çevirir. */
export function clarifyTranscript(rounds: ClarifyRound[]): string {
  const answered = rounds.filter((r) => r.answers.length > 0);
  if (answered.length === 0) return "";
  const lines: string[] = [];
  for (const r of answered) {
    for (const q of r.questions) {
      const a = r.answers.find((x) => x.questionId === q.id);
      lines.push(`Soru: ${q.text}`);
      lines.push(`Yanıt: ${a?.answer?.trim() || "(kullanıcı boş bıraktı)"}`);
    }
  }
  return lines.join("\n");
}

/**
 * İnteraktif netleştirme: model eklemeyi inceler, kritik belirsizlikleri
 * soru olarak sorar ya da "yeterince net" (done=true) der. Diff/üretim YOK.
 */
export function buildClarifyMessages(
  projectTitle: string,
  structure: Structure,
  userInput: string,
  rounds: ClarifyRound[]
): ChatMessage[] {
  const system = `Sen kıdemli bir ürün mimarısın. Görevin: kullanıcının proje fikrine yaptığı eklemeyi inceleyip, mimariyi netleştirmek için KRİTİK ve SOMUT sorular sormak. Bu aşamada yapı ÜRETME, yalnızca soru sor veya netleştiğini bildir.

ÇIKTI: Yalnızca geçerli bir JSON nesnesi. Markdown, kod çiti, açıklama YASAK. Şema:
{ "done": boolean, "questions": [ { "id": string, "text": string, "options": string[] } ] }

KURALLAR:
- Ekleme yeterince netse VEYA önceki yanıtlarla tüm kritik belirsizlikler giderildiyse: done=true, questions=[] döndür.
- Aksi halde done=false ve EN FAZLA 3 soru sor. Az ama öz sor; gereksiz/nezaket sorusu sorma. Kullanıcı bir tur yanıtladıysa ve kritik bir belirsizlik KALMADIYSA done=true döndür; turu uzatma.
- Sorular Türkçe, kısa ve somut olsun. Kapsam, veri modeli, kullanıcı akışı, yetkilendirme, entegrasyon veya teknik tercih gibi mimariyi gerçekten etkileyen noktaları hedefle.
- options: mümkünse 2-4 kısa önerilen şık ver (kullanıcı serbest metin de yazabilir). Emin değilsen boş dizi [].
- id: kısa, benzersiz, küçük harf (örn. "s1", "s2", "veri-sahipligi").
- Daha önce sorulup yanıtlanmış konuları TEKRAR SORMA.
- Mevcut yapıda zaten tanımlı olan şeyleri sorma.`;

  const transcript = clarifyTranscript(rounds);
  const user = `PROJE: ${projectTitle}

MEVCUT YAPISAL JSON:
${JSON.stringify(structure)}

KULLANICININ YENİ EKLEMESİ:
${userInput}
${transcript ? `\nÖNCEKİ NETLEŞTİRME TURLARI (yanıtlanmış):\n${transcript}\n` : ""}
Şimdi karar ver: ekleme artık yeterince net mi? Net ise done=true döndür; değilse yeni ve kritik sorular sor (done=false). JSON olarak döndür.`;

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}
