/**
 * Sahte LLM sunucusu (OpenAI uyumlu): testler gerçek sağlayıcıya gitmesin diye.
 *   Elle çalıştırma: npx tsx scripts/fake-llm.ts [port]   (varsayılan STUDIO_TEST_LLM_PORT ya da 3101)
 *   Kod içinden:     const llm = await startFakeLlm(LLM_PORT)
 *
 * Uçlar: POST /chat/completions, GET /models (ikisi de /v1 önekiyle de)
 * Denetim uçları:   POST /__control/scenario?name=...&delay=ms&fail=N&from=K&retryAfter=sn
 *                   POST /__control/reset      GET /__control/requests
 * Senaryolar: valid (varsayılan), bad-json, empty,
 *   flaky-503   : K. istekten (varsayılan 1) başlayarak N (varsayılan 1) istek 503 döner; retryAfter verilirse Retry-After başlığı eklenir,
 *   ops-remove  : iterasyon yanıtı bir düğüm ekler VE mevcut son kök-dışı düğümü siler,
 *   ops-update  : iterasyon yanıtı mevcut ilk kök-dışı düğümün yalnız açıklamasını günceller,
 *   ops-bad-then-valid : ilk iterasyon yanıtı bilinmeyen ID'yi günceller (anlamsal hata), sonrakiler geçerli.
 *   ops-feature       : iterasyon yanıtı iki kabul ölçütlü bir özellik düğümü ekler (T-01),
 *   ops-feature-noacc : ilk iterasyon yanıtı ölçütsüz özellik ekler (onarım turuna gider), sonrakiler ölçütlü.
 *   ops-feature-never-acc : iterasyon yanıtı HEP ölçütsüz özellik ekler (ölçüt tek onarım turundan sonra ölçütsüz kabul edilir),
 *   tools-ok          : istekte `tools` varsa tool_calls döner (araç çağrısı DESTEKLEYEN model); diğer istekler "valid" gibi,
 *   tools-unsupported : istekte `tools` varsa HTTP 400 "does not support tools" döner (Ollama'nın verdiği hata gibi).
 *   questions         : ilk netleştirme isteği iki şıklı soru sorar, sonrakiler "done" döner (arayüz denemesi için),
 *   (`valid` senaryosunda `tools` içeren istek düz metin yanıtlanır: araç çağırmayan model.)
 * GET /models: fake-model ve fake-coder.
 * Gelen her isteğin Authorization başlığı kaydedilir (anahtar sızıntısı testleri için).
 */
import { LLM_PORT } from "./ports";
import http from "node:http";

export type Scenario = "valid" | "bad-json" | "flaky-503" | "empty" | "ops-remove" | "ops-update" | "ops-bad-then-valid" | "ops-feature" | "ops-feature-noacc" | "ops-feature-never-acc" | "tools-ok" | "tools-unsupported" | "questions";
export const SCENARIOS: Scenario[] = ["valid", "bad-json", "flaky-503", "empty", "ops-remove", "ops-update", "ops-bad-then-valid", "ops-feature", "ops-feature-noacc", "ops-feature-never-acc", "tools-ok", "tools-unsupported", "questions"];

export interface RecordedRequest {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

export interface ScenarioOpts {
  fail?: number;
  from?: number;
  retryAfter?: number;
}

export interface FakeLlm {
  port: number;
  requests: RecordedRequest[];
  setScenario(name: Scenario, delayMs?: number, opts?: ScenarioOpts): void;
  reset(): void;
  close(): Promise<void>;
}

function sysText(body: unknown): string {
  const msgs = (body as { messages?: { role: string; content: string }[] })?.messages ?? [];
  return msgs.find((m) => m.role === "system")?.content ?? "";
}

let uid = 0; // eklenen düğüm ID'leri hiçbir zaman çakışmasın (senaryo sıfırlansa da artar)

/** İterasyon isteğindeki "MEVCUT YAPISAL JSON" içinden mevcut düğümler. */
function existingNodes(body: unknown): { id: string }[] {
  const msgs = (body as { messages?: { role: string; content: string }[] })?.messages ?? [];
  const user = msgs.find((m) => m.role === "user")?.content ?? "";
  const m = user.match(/MEVCUT YAPISAL JSON[^\n]*:\n(\{[^\n]*\})\n/);
  try { return m ? (JSON.parse(m[1]) as { nodes: { id: string }[] }).nodes : []; } catch { return []; }
}

const addNodeOp = (id: string) => ({
  op: "add", kind: "node",
  item: { id, parentId: "root", type: "module", title: `Sahte modül ${id}`, description: "", priority: "medium", status: "planned" },
});

/** İstenen işe göre şemaya uyan geçerli yanıt gövdesi. */
function validContent(body: unknown, scenario: Scenario, served: number): string {
  const sys = sysText(body);
  if (sys.includes('"ops"')) {
    const id = `mod-sahte-${++uid}`;
    const others = existingNodes(body).filter((n) => n.id !== "root");
    const ops: unknown[] = [addNodeOp(id)];
    if (scenario === "ops-remove" && others.length > 0) ops.push({ op: "remove", kind: "node", id: others[others.length - 1].id });
    if (scenario === "ops-update" && others.length > 0) {
      ops.length = 0;
      ops.push({ op: "update", kind: "node", id: others[0].id, changes: { description: "Sahte güncelleme" } });
    }
    if (scenario === "ops-feature" || scenario === "ops-feature-noacc" || scenario === "ops-feature-never-acc") {
      ops.length = 0;
      const acceptance = scenario === "ops-feature-never-acc" || (scenario === "ops-feature-noacc" && served === 1) ? [] : ["Geçerli girdiyle kayıt oluşturulur ve listede görünür", "Boş girdiyle kayıt reddedilir ve hata iletisi gösterilir"];
      ops.push({ op: "add", kind: "node", item: { id: `ozl-sahte-${uid}`, parentId: "root", type: "feature", title: `Sahte özellik ${uid}`, description: "", priority: "medium", status: "planned", acceptance } });
    }
    if (scenario === "ops-bad-then-valid" && served === 1) ops.push({ op: "update", kind: "node", id: "yok-boyle-id", changes: { title: "x" } });
    return JSON.stringify({ changeSummary: `Sahte değişiklik ${id}`, overview: { summary: "Sahte özet" }, ops });
  }
  if (sys.includes('"done"')) {
    if (scenario === "questions" && served === 1) {
      return JSON.stringify({
        done: false,
        questions: [
          { id: "q1", text: "Bu özellik kimler için olacak?", options: ["Yalnız ben", "Takım arkadaşlarım", "Herkese açık"] },
          { id: "q2", text: "Veriler nerede saklansın?", options: ["Bu cihazda", "Sunucuda"] },
        ],
      });
    }
    return JSON.stringify({ done: true, questions: [] });
  }
  if (sys.includes('"scores"')) {
    // FAKE_LLM_RICH=1 (yalnız elle arayüz denemesi için): gerçekçi uzunlukta bir rapor; testler varsayılan kısa raporu görür.
    if (process.env.FAKE_LLM_RICH) {
      return JSON.stringify({
        strengths: ["Plan modüllere temiz bölünmüş; her modülün sorumluluğu belli."],
        gaps: ["Kullanıcı girişi ve parola kurtarma akışı tanımsız.", "Hata durumunda kullanıcıya ne gösterileceği yazılmamış."],
        contradictions: ["Çevrimdışı çalışma hedefi ile bulut eşitleme gereksinimi birbiriyle çelişiyor."],
        risks: ["Tek kişilik ekip için kapsam geniş; ilk sürümde en çok iki modülle başlamak gerekir."],
        scores: { scope: 72, architectureClarity: 64, feasibility: 58, overall: 65 },
      });
    }
    return JSON.stringify({
      strengths: ["a"], gaps: [], contradictions: [], risks: [],
      scores: { scope: 50, architectureClarity: 50, feasibility: 50, overall: 50 },
    });
  }
  if (sys.includes('"suggestions"')) {
    if (process.env.FAKE_LLM_RICH) {
      return JSON.stringify({
        suggestions: [
          { category: "feature", title: "Bildirim merkezi", description: "Kullanıcıya önemli olayları tek yerden gösteren bir bildirim listesi.", impact: "Önemli olaylar kaçmaz." },
          { category: "architecture", title: "Ortak hata sınıfı", description: "Tüm modüllerin aynı hata biçimini kullanması için küçük bir ortak katman.", impact: "Hata iletileri tutarlı olur." },
          { category: "ux", title: "Boş durum iletileri", description: "Liste boşken kullanıcıya ne yapacağını söyleyen kısa iletiler.", impact: "İlk kullanım kolaylaşır." },
          { category: "quick_win", title: "Klavye kısayolları", description: "Sık işlemler için üç dört kısayol.", impact: "" },
        ],
      });
    }
    return JSON.stringify({ suggestions: [{ category: "quick_win", title: "Sahte öneri", description: "Sahte açıklama", impact: "" }] });
  }
  return "# Sahte prompt\n\nTest çıktısı.";
}

export function startFakeLlm(port = LLM_PORT): Promise<FakeLlm> {
  let scenario: Scenario = "valid";
  let delayMs = 0;
  let served = 0; // senaryo başından beri gelen sohbet isteği sayısı
  let opts: ScenarioOpts = {};
  const requests: RecordedRequest[] = [];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const url = new URL(req.url ?? "/", "http://x");
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(typeof payload === "string" ? payload : JSON.stringify(payload));
      };
      if (url.pathname.startsWith("/__control/")) {
        if (url.pathname === "/__control/scenario") {
          const q = (k: string) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : undefined);
          setScenario(url.searchParams.get("name") as Scenario, Number(url.searchParams.get("delay") ?? 0), { fail: q("fail"), from: q("from"), retryAfter: q("retryAfter") });
        } else if (url.pathname === "/__control/reset") {
          reset();
        } else if (url.pathname === "/__control/requests") {
          return send(200, requests);
        }
        return send(200, { ok: true, scenario, delayMs });
      }
      let body: unknown = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* gövde yok */ }
      requests.push({ method: req.method ?? "", url: url.pathname, authorization: (req.headers["authorization"] as string) ?? null, body });
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      // /v1 önekli adresler de çalışır (ör. base_url "http://127.0.0.1:3201/v1"); kayıtlı url değişmez.
      const route = url.pathname.replace(/^\/v1(?=\/)/, "");
      if (route === "/models") return send(200, { data: [{ id: "fake-model" }, { id: "fake-coder" }] });
      if (route !== "/chat/completions" || req.method !== "POST") return send(404, { error: { message: "yok" } });
      served++;
      const wrap = (content: string) => send(200, { choices: [{ message: { content }, finish_reason: "stop" }] });
      if (scenario === "flaky-503") {
        const from = opts.from ?? 1;
        if (served >= from && served < from + (opts.fail ?? 1)) {
          res.writeHead(503, { "Content-Type": "application/json", ...(opts.retryAfter !== undefined ? { "Retry-After": String(opts.retryAfter) } : {}) });
          return res.end(JSON.stringify({ error: { message: "geçici hata" } }));
        }
      }
      const hasTools = Array.isArray((body as { tools?: unknown })?.tools);
      if (hasTools && scenario === "tools-unsupported") return send(400, { error: { message: "registry.fake/fake-coder does not support tools" } });
      if (hasTools && scenario === "tools-ok") {
        return send(200, {
          choices: [{ message: { content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "dosya_yaz", arguments: JSON.stringify({ yol: "a.txt" }) } }] }, finish_reason: "tool_calls" }],
        });
      }
      if (scenario === "bad-json") return wrap("bu geçerli bir json değil {");
      if (scenario === "empty") return wrap("");
      if (hasTools) return wrap("Araç çağırmak yerine düz metin yazdım.");
      return wrap(validContent(body, scenario, served));
    });
  });

  function setScenario(name: Scenario, d = 0, o: ScenarioOpts = {}) {
    if (!SCENARIOS.includes(name)) throw new Error(`Bilinmeyen senaryo: ${name}`);
    scenario = name;
    delayMs = d;
    served = 0;
    opts = o;
  }
  function reset() {
    requests.length = 0;
    scenario = "valid";
    delayMs = 0;
    served = 0;
    opts = {};
  }

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () =>
      resolve({
        port,
        requests,
        setScenario,
        reset,
        close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }),
      })
    );
  });
}

if (require.main === module) {
  const port = Number(process.argv[2] ?? LLM_PORT);
  startFakeLlm(port).then(() => console.log(`Sahte LLM dinliyor: http://127.0.0.1:${port}`));
}
