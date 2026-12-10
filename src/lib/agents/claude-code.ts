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
 *
 * Ara izin düzeyi "komut-izinli": varsayılan komutun yanına `--allowedTools "Bash(<önek> *)" …` eklenir.
 * Kaynaklar (2026-12-10): `claude --help` ("--allowedTools, --allowed-tools <tools...>  Comma or space-separated list of
 * tool names to allow (e.g. "Bash(git *) Edit")") ve https://code.claude.com/docs/en/permissions + /headless:
 * - kural sözdizimi `Bash(<önek> *)`; sondaki ` *` (önünde boşlukla) komutu argümansız da eşler, `lsof`u `ls` kuralı eşlemez;
 * - kabuk işleçleriyle (&& || ; | & satır sonu) zincirlenen komutlarda HER alt komut izinli olmalıdır;
 * - kuralda ( ) * , özel anlamlıdır; bu yüzden önekte reddedilir. Her kural ayrı bir argüman dizisi öğesidir (kabuk yok).
 * Gerçek çalıştırma DENENMEDİ: yalnız belge ve --help ile doğrulandı.
 */
import { detectStandard } from "./exec";
import { PERMISSION_WARNING_ALL, type AgentAdapter, type AgentEvent } from "./types";

export const MAX_ALLOWED_COMMANDS = 50;
export const MAX_ALLOWED_COMMAND_LEN = 200;

/** İzinli komut öneklerini doğrular (boş satır, kontrol karakteri, ( ) * , yok). Hata: Türkçe ileti. */
export function validateAllowedCommands(list: string[]): string[] {
  if (list.length > MAX_ALLOWED_COMMANDS) throw new Error(`En fazla ${MAX_ALLOWED_COMMANDS} komut öneki girilebilir.`);
  return list.map((raw, i) => {
    const n = i + 1;
    if (raw.trim() === "") throw new Error(`İzinli komutlar: ${n}. satır boş.`);
    if (/[\u0000-\u001f\u007f]/.test(raw)) throw new Error(`İzinli komutlar: ${n}. satırda yeni satır ya da kontrol karakteri var.`);
    if (/[()*,]/.test(raw)) throw new Error(`İzinli komutlar: ${n}. satırda ( ) * , karakterleri kullanılamaz; yalnız komut önekini yazın (ör. npm test).`);
    if (raw.length > MAX_ALLOWED_COMMAND_LEN) throw new Error(`İzinli komutlar: ${n}. satır ${MAX_ALLOWED_COMMAND_LEN} karakterden uzun.`);
    return raw.trim();
  });
}

/** Her önek için bir `--allowedTools` kuralı: "npm test" -> "Bash(npm test *)". */
export const allowedToolRules = (prefixes: string[]): string[] => prefixes.map((p) => `Bash(${p} *)`);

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
    {
      id: "komut-izinli",
      label: "Dosya düzenle + izinli komutlar",
      note: "Yalnız yazdığınız komut önekleri çalışır. Bu komutlar (derleme, test vb.) kendi işlerini yaparken çalışma klasörü dışına da yazabilir; yalnız güvendiğiniz komutları ekleyin.",
    },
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
  customModelNote:
    "Kapalı: Claude Code yalnız Anthropic biçimli adres alır (ANTHROPIC_BASE_URL); OpenAI uyumlu /chat/completions adresi desteklenmez.",
  detect: (override) => detectStandard("claude", claudeCode.installHint, override),
  buildInvocation: ({ command, permission, allowedCommands = [] }) => ({
    command,
    args: [
      "-p",
      ...(permission === "tum-izinler" ? ["--dangerously-skip-permissions"] : ["--permission-mode", "acceptEdits", "--permission-prompts", "none"]),
      ...(permission === "komut-izinli" && allowedCommands.length > 0 ? ["--allowedTools", ...allowedToolRules(allowedCommands)] : []),
      "--output-format",
      "stream-json",
      "--verbose",
      "--no-session-persistence",
    ],
    stdin: "task",
  }),
  parseLine,
};
