/**
 * Gemini CLI bağdaştırıcısı.
 * Kaynaklar: https://geminicli.com/docs/cli/headless/ ve
 * https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/cli/cli-reference.md
 * Doğrulama tarihi: 2026-12-10. Gerçek görev çalıştırması DENENMEDİ; bu makinede kurulu değil.
 *
 * Komut: gemini --approval-mode auto_edit -p "<sabit kısa yönerge>"        (görev stdin'den)
 * - Dokümana göre `-p` metni stdin girdisinin SONUNA eklenir; görev stdin'den gider, -p yalnız sabit bir yönergedir.
 * - auto_edit: düzenleme araçları onaysız. Tehlikeli seçenek: --approval-mode yolo.
 * - DOĞRULANAMAYAN: auto_edit kipinde onay isteyen araçların başsız kipte nasıl sonuçlandığı ve dosya erişiminin
 *   çalışma klasörüyle sınırlı olup olmadığı. `--sandbox` Docker/Podman gerektirir ve kullanılmaz; bu yüzden sandbox "yok".
 */
import { detectStandard } from "./exec";
import { PERMISSION_WARNING_ALL, type AgentAdapter } from "./types";

const INSTRUCTION = "Standart girdideki görevi uygula.";

export const gemini: AgentAdapter = {
  id: "gemini",
  label: "Gemini CLI",
  description: "Google'ın komut satırı ajanı (başsız `-p` kipi).",
  defaultCommand: "gemini",
  installHint: "Kurulum: https://github.com/google-gemini/gemini-cli (npm i -g @google/gemini-cli). Ayrıca bir kez `gemini` ile giriş yapılmış olmalı.",
  sandbox: "yok",
  sandboxNote: "Çalışma klasörüyle sınırlama doğrulanamadı; ajan klasör dışına yazabilir kabul edin.",
  permissionOptions: [
    { id: "varsayilan", label: "Düzenlemeleri otomatik onayla (auto_edit)" },
    { id: "tum-izinler", label: "Her şeyi otomatik onayla (yolo)", warning: PERMISSION_WARNING_ALL },
  ],
  taskTransport: "stdin",
  envPassThrough: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  verification: {
    sources: ["https://geminicli.com/docs/cli/headless/", "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/cli/cli-reference.md"],
    verifiedAt: "2026-12-10",
    realRunTested: false,
  },
  supportsCustomModel: false,
  customModelNote:
    "Kapalı: Gemini CLI'nin tek belgelenmiş adres ayarı GOOGLE_GEMINI_BASE_URL'dir ve Gemini API biçimini bekler; OpenAI uyumlu /chat/completions adresi desteklenmez. Kaynak: https://geminicli.com/docs/reference/configuration/, 2026-12-10.",
  detect: (override) => detectStandard("gemini", gemini.installHint, override),
  buildInvocation: ({ command, permission }) => ({
    command,
    args: ["--approval-mode", permission === "tum-izinler" ? "yolo" : "auto_edit", "-p", INSTRUCTION],
    stdin: "task",
  }),
};
