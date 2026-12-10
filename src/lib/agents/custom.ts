/**
 * "Özel komut": kullanıcı komutu ve argümanları kendisi yazar (ayarlar ekranından). Kabuk yoktur.
 * Argüman dizgisi exec.ts içindeki splitArgs kuralıyla diziye bölünür. Görev metni stdin'den verilir;
 * ayrıca bir argümanın içinde geçen `{TASK_FILE}` görev dosyasının yoluyla değiştirilir (dosya isteyen araçlar için).
 * Ajanı çalışma klasörüyle sınırlamak mümkün değildir: sandbox "yok".
 */
import { resolveCommand } from "./exec";
import type { AgentAdapter } from "./types";

export const custom: AgentAdapter = {
  id: "custom",
  label: "Özel komut",
  description: "Komutu ve argümanları kendiniz yazarsınız; görev metni stdin'den verilir, {TASK_FILE} görev dosyasının yolu olur.",
  defaultCommand: null,
  installHint: "Ayarlardan komutu (mutlak yol ya da PATH'te bulunan ad) ve argümanları girin.",
  sandbox: "yok",
  sandboxNote: "Komut sizin yazdığınız gibi, hiçbir kısıtlama olmadan çalışır.",
  permissionOptions: [{ id: "varsayilan", label: "Komut aynen çalışır" }],
  taskTransport: "stdin",
  envPassThrough: [],
  verification: { sources: ["yerel tasarım (belgelenmiş argüman kuralı)"], verifiedAt: "2026-12-10", realRunTested: true },
  supportsCustomModel: true,
  customModelNote:
    "Açık (yerel tasarım): seçili profil, ajan sürecinin ortamına STUDIO_MODEL_BASE_URL, STUDIO_MODEL_NAME ve STUDIO_MODEL_API_KEY olarak verilir; komutunuz bunları kendisi okur.",
  applyModelProfile: (p) => ({
    env: { STUDIO_MODEL_BASE_URL: p.baseUrl, STUDIO_MODEL_NAME: p.modelName, STUDIO_MODEL_API_KEY: p.apiKey },
    args: [],
  }),
  async detect(override) {
    if (!override) return { installed: false, hint: custom.installHint };
    const found = await resolveCommand(override);
    return found ? { installed: true, path: found } : { installed: false, hint: `Komut bulunamadı ya da çalıştırılabilir değil: ${override}` };
  },
  buildInvocation: ({ command, taskFile, customArgs = [] }) => ({
    command,
    args: customArgs.map((a) => a.split("{TASK_FILE}").join(taskFile)),
    stdin: "task",
  }),
};
