/**
 * Claude Code bağdaştırıcısı.
 * Kaynak: bu makinedeki `claude --help` (v2.1.332) çıktısı ve https://docs.claude.com/en/docs/claude-code/cli-reference
 * Doğrulama tarihi: 2026-12-10. Gerçek görev çalıştırması DENENMEDİ (yalnız --version / --help).
 *
 * Komut: claude -p --permission-mode acceptEdits --permission-prompts none --output-format stream-json --verbose
 *        --no-session-persistence          (görev stdin'den)
 * - acceptEdits: çalışma klasöründeki dosya düzenlemeleri onaysız; kapsam dışı her şey onay ister,
 *   --permission-prompts none ile onay isteyen işlem otomatik reddedilir (başsız kipte takılma yok).
 * - Tehlikeli seçenek: --dangerously-skip-permissions.
 */
import { detectStandard } from "./exec";
import { PERMISSION_WARNING_ALL, type AgentAdapter, type AgentEvent } from "./types";

type Json = Record<string, unknown>;

function parseLine(line: string): AgentEvent | null {
  if (!line.startsWith("{")) return null;
  let ev: Json;
  try {
    ev = JSON.parse(line) as Json;
  } catch {
    return null;
  }
  const type = ev.type;
  if (type === "system") return { kind: "info", text: ev.subtype === "init" ? `Oturum başladı${typeof ev.model === "string" ? ` (${ev.model})` : ""}` : "" };
  if (type === "assistant") {
    const content = (ev.message as Json | undefined)?.content;
    if (!Array.isArray(content)) return { kind: "info", text: "" };
    const parts: string[] = [];
    let tool = false;
    for (const c of content as Json[]) {
      if (c.type === "text" && typeof c.text === "string") parts.push(c.text);
      else if (c.type === "tool_use") {
        tool = true;
        const input = c.input as Json | undefined;
        const target = input && (input.file_path ?? input.path ?? input.command ?? input.pattern);
        parts.push(`[${String(c.name)}]${typeof target === "string" ? ` ${target.slice(0, 200)}` : ""}`);
      }
    }
    return { kind: tool && parts.length === 1 ? "tool" : "text", text: parts.join("\n") };
  }
  if (type === "result") {
    const text = typeof ev.result === "string" ? ev.result : "";
    return { kind: ev.is_error ? "error" : "result", text };
  }
  return { kind: "info", text: "" };
}

export const claudeCode: AgentAdapter = {
  id: "claude-code",
  label: "Claude Code",
  description: "Anthropic'in komut satırı kod ajanı (başsız kip).",
  defaultCommand: "claude",
  installHint: "Kurulum: https://docs.claude.com/en/docs/claude-code/setup. Ayrıca bir kez `claude` ile giriş yapılmış olmalı.",
  sandbox: "calisma-klasoru",
  sandboxNote: "Dosya düzenleme çalışma klasörüyle sınırlıdır; onay gerektiren diğer işlemler (komut çalıştırma dahil) otomatik reddedilir.",
  permissionOptions: [
    { id: "varsayilan", label: "Yalnız çalışma klasöründe dosya düzenle (önerilen)" },
    { id: "tum-izinler", label: "Tüm izinleri atla", warning: PERMISSION_WARNING_ALL },
  ],
  taskTransport: "stdin",
  envPassThrough: ["ANTHROPIC_API_KEY"],
  verification: {
    sources: ["claude --help (v2.1.332, yerel)", "https://docs.claude.com/en/docs/claude-code/cli-reference"],
    verifiedAt: "2026-12-10",
    realRunTested: false,
  },
  supportsCustomModel: false,
  detect: (override) => detectStandard("claude", claudeCode.installHint, override),
  buildInvocation: ({ command, permission }) => ({
    command,
    args: [
      "-p",
      ...(permission === "tum-izinler" ? ["--dangerously-skip-permissions"] : ["--permission-mode", "acceptEdits", "--permission-prompts", "none"]),
      "--output-format",
      "stream-json",
      "--verbose",
      "--no-session-persistence",
    ],
    stdin: "task",
  }),
  parseLine,
};
