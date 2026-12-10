/**
 * Aider bağdaştırıcısı.
 * Kaynaklar: https://aider.chat/docs/config/options.html ve https://aider.chat/docs/scripting.html
 * Doğrulama tarihi: 2026-12-10. Gerçek görev çalıştırması DENENMEDİ; bu makinede kurulu değil.
 *
 * Komut: aider --message-file <görev dosyası> --yes-always --no-suggest-shell-commands --no-check-update
 *        --analytics-disable --no-pretty --no-stream --no-show-release-notes
 * - Görev dosyadan okunur (--message-file). --yes-always her onaya "evet" der; ajan komut çalıştırmasın diye
 *   kabuk komutu önerisi kapatılır. Aider'ın çalışma klasörüyle sınırlandırması belgelenmemiş: sandbox "yok".
 * - Model ve anahtar Aider'ın kendi ortam değişkenlerinden/yapılandırmasından gelir; ana bilgisayar
 *   değişkenlerinden yalnız aşağıdaki sağlayıcı anahtarları aktarılır.
 */
import { detectStandard } from "./exec";
import type { AgentAdapter } from "./types";

export const aider: AgentAdapter = {
  id: "aider",
  label: "Aider",
  description: "Git ile bütünleşik açık kaynak kod ajanı (`--message-file`).",
  defaultCommand: "aider",
  installHint: "Kurulum: https://aider.chat/docs/install.html (python -m pip install aider-install). Model ve API anahtarı Aider'ın kendi yapılandırmasında olmalı.",
  sandbox: "yok",
  sandboxNote: "Aider yazmayı çalışma klasörüyle sınırlamaz (belgelenmemiş); yalnız kabuk komutu önerileri kapatılır.",
  permissionOptions: [{ id: "varsayilan", label: "Onaysız düzenle, komut çalıştırma (önerilen)" }],
  taskTransport: "dosya",
  envPassThrough: ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"],
  verification: {
    sources: ["https://aider.chat/docs/config/options.html", "https://aider.chat/docs/scripting.html"],
    verifiedAt: "2026-12-10",
    realRunTested: false,
  },
  supportsCustomModel: false,
  detect: (override) => detectStandard("aider", aider.installHint, override),
  buildInvocation: ({ command, taskFile }) => ({
    command,
    args: [
      "--message-file",
      taskFile,
      "--yes-always",
      "--no-suggest-shell-commands",
      "--no-check-update",
      "--analytics-disable",
      "--no-pretty",
      "--no-stream",
      "--no-show-release-notes",
    ],
  }),
};
