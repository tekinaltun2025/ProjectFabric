/**
 * Sahte LLM sunucusu (OpenAI uyumlu): testler gerçek sağlayıcıya gitmesin diye.
 *   Elle çalıştırma: npx tsx scripts/fake-llm.ts [port]   (varsayılan 3101)
 *   Kod içinden:     const llm = await startFakeLlm(3101)
 *
 * Uçlar: POST /chat/completions, GET /models
 * Denetim uçları:   POST /__control/scenario?name=valid|bad-json|flaky-503|empty&delay=ms
 *                   POST /__control/reset      GET /__control/requests
 * Gelen her isteğin Authorization başlığı kaydedilir (anahtar sızıntısı testleri için).
 */
import http from "node:http";

export type Scenario = "valid" | "bad-json" | "flaky-503" | "empty";
export const SCENARIOS: Scenario[] = ["valid", "bad-json", "flaky-503", "empty"];

export interface RecordedRequest {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

export interface FakeLlm {
  port: number;
  requests: RecordedRequest[];
  setScenario(name: Scenario, delayMs?: number): void;
  reset(): void;
  close(): Promise<void>;
}

function sysText(body: unknown): string {
  const msgs = (body as { messages?: { role: string; content: string }[] })?.messages ?? [];
  return msgs.find((m) => m.role === "system")?.content ?? "";
}

/** İstenen işe göre şemaya uyan geçerli yanıt gövdesi. */
function validContent(body: unknown, n: number): string {
  const sys = sysText(body);
  if (sys.includes('"changeSummary"')) {
    return JSON.stringify({
      structure: {
        overview: { summary: "Sahte özet", problem: "Sahte sorun", targetAudience: "Test" },
        nodes: [
          { id: "root", parentId: null, type: "module", title: "Kök", description: "", priority: "high", status: "planned" },
          { id: `mod-sahte-${n}`, parentId: "root", type: "module", title: `Sahte modül ${n}`, description: "", priority: "medium", status: "planned" },
        ],
        edges: [],
        techDecisions: [],
      },
      changeSummary: `Sahte değişiklik ${n}`,
    });
  }
  if (sys.includes('"done"')) return JSON.stringify({ done: true, questions: [] });
  if (sys.includes('"scores"')) {
    return JSON.stringify({
      strengths: ["a"], gaps: [], contradictions: [], risks: [],
      scores: { scope: 50, architectureClarity: 50, feasibility: 50, overall: 50 },
    });
  }
  if (sys.includes('"suggestions"')) {
    return JSON.stringify({ suggestions: [{ category: "quick_win", title: "Sahte öneri", description: "Sahte açıklama", impact: "" }] });
  }
  return "# Sahte prompt\n\nTest çıktısı.";
}

export function startFakeLlm(port = 3101): Promise<FakeLlm> {
  let scenario: Scenario = "valid";
  let delayMs = 0;
  let served = 0; // flaky-503 için sayaç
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
          setScenario(url.searchParams.get("name") as Scenario, Number(url.searchParams.get("delay") ?? 0));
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
      if (url.pathname === "/models") return send(200, { data: [{ id: "fake-model" }] });
      if (url.pathname !== "/chat/completions" || req.method !== "POST") return send(404, { error: { message: "yok" } });
      served++;
      const wrap = (content: string) => send(200, { choices: [{ message: { content }, finish_reason: "stop" }] });
      if (scenario === "flaky-503" && served === 1) return send(503, { error: { message: "geçici hata" } });
      if (scenario === "bad-json") return wrap("bu geçerli bir json değil {");
      if (scenario === "empty") return wrap("");
      return wrap(validContent(body, served));
    });
  });

  function setScenario(name: Scenario, d = 0) {
    if (!SCENARIOS.includes(name)) throw new Error(`Bilinmeyen senaryo: ${name}`);
    scenario = name;
    delayMs = d;
    served = 0;
  }
  function reset() {
    requests.length = 0;
    scenario = "valid";
    delayMs = 0;
    served = 0;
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
  const port = Number(process.argv[2] ?? 3101);
  startFakeLlm(port).then(() => console.log(`Sahte LLM dinliyor: http://127.0.0.1:${port}`));
}
