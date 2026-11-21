/** Gemini kullanılabilir model listesi + canlı bağlantı testi (anahtar yazdırılmaz). */
import { getSettings } from "../src/lib/settings";

const s = getSettings("local");
const base = s.baseUrl.replace(/\/$/, "");
const headers: Record<string, string> = {
  Authorization: `Bearer ${s.apiKey}`,
  "Content-Type": "application/json",
};

async function main() {
  const r = await fetch(base + "/models", { headers });
  const j: any = await r.json();
  if (!r.ok) {
    console.log("MODELS LIST ERROR", r.status, JSON.stringify(j).slice(0, 300));
  } else {
    const ids: string[] = (j.data || []).map((m: any) => m.id).sort();
    console.log(`AVAILABLE MODELS (${ids.length}):`);
    console.log(ids.join("\n"));
  }
  for (const model of ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]) {
    const t = await fetch(base + "/chat/completions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with exactly: OK" }],
        reasoning_effort: "low",
        max_tokens: 2000,
      }),
    });
    const tj: any = await t.json();
    if (t.ok) console.log("TEST", model, "-> OK:", JSON.stringify(tj.choices?.[0]?.message?.content || "").slice(0, 60));
    else console.log("TEST", model, "-> ERROR", t.status, JSON.stringify(tj).slice(0, 220));
  }
}
main().catch((e) => console.log("FATAL", String(e).slice(0, 200)));
