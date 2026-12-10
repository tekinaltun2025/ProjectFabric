/**
 * OpenAI Codex CLI bağdaştırıcısı.
 * Kaynak: https://developers.openai.com/codex/noninteractive (şu an https://learn.chatgpt.com/docs/non-interactive-mode
 * adresine yönleniyor). Doğrulama tarihi: 2026-12-10. Gerçek görev çalıştırması DENENMEDİ; bu makinede kurulu değil.
 *
 * Komut: codex exec --sandbox workspace-write -        (görev stdin'den; "-" stdin'i açıkça belirtir)
 * - `codex exec` varsayılan olarak salt-okunur sandbox'tır; workspace-write çalışma klasörüne yazmaya izin verir.
 * - Tehlikeli seçenek: --sandbox danger-full-access.
 * - Kimlik: kayıtlı CLI girişi (HOME altında) ya da CODEX_API_KEY.
 */
import { detectStandard } from "./exec";
import { PERMISSION_WARNING_ALL, type AgentAdapter } from "./types";

export const codex: AgentAdapter = {
  id: "codex",
  label: "OpenAI Codex CLI",
  description: "OpenAI'nin komut satırı kod ajanı (`codex exec`).",
  defaultCommand: "codex",
  installHint: "Kurulum: https://developers.openai.com/codex/cli (npm i -g @openai/codex). Ayrıca `codex login` ile giriş yapılmış olmalı.",
  sandbox: "calisma-klasoru",
  sandboxNote: "workspace-write sandbox'ı: yazma çalışma klasörüyle sınırlıdır.",
  permissionOptions: [
    { id: "varsayilan", label: "workspace-write sandbox (önerilen)" },
    { id: "tum-izinler", label: "Sandbox'sız tam erişim (danger-full-access)", warning: PERMISSION_WARNING_ALL },
  ],
  taskTransport: "stdin",
  envPassThrough: ["CODEX_API_KEY"],
  verification: { sources: ["https://developers.openai.com/codex/noninteractive"], verifiedAt: "2026-12-10", realRunTested: false },
  supportsCustomModel: false,
  customModelNote:
    "Kapalı: Codex özel sağlayıcıyı (model_providers.<id>.base_url, env_key) destekler ama yalnız Responses API'sini (wire_api = \"responses\") konuşur; `wire_api = \"chat\"` kaldırıldı. Bu uygulamanın model bağlantısı OpenAI uyumlu /chat/completions adresidir, her adres /v1/responses sunmaz. Kaynak: https://github.com/openai/codex (codex-rs/model-provider-info), 2026-12-10.",
  detect: (override) => detectStandard("codex", codex.installHint, override),
  buildInvocation: ({ command, permission }) => ({
    command,
    args: ["exec", "--sandbox", permission === "tum-izinler" ? "danger-full-access" : "workspace-write", "-"],
    stdin: "task",
  }),
};
