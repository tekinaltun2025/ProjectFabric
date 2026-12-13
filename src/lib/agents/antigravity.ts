/**
 * Antigravity CLI bağdaştırıcısı (Gemini CLI'nin yerine).
 * Kaynaklar: https://antigravity.google/docs/cli/headless/ ve https://antigravity.google/docs/cli/reference/
 * Doğrulama tarihi: 2026-12-13. Gerçek görev çalıştırması DENENMEDİ. Kurulu (1.5.30); girişsiz çalıştırma doğrulandı: akış bayrakları kabul edilir,
 * çıktı `{"event":"result","result":{"status":"ERROR","error":"authentication failed or timed out",...}}` olur (hata metni `result.error` alanında).
 *
 * Komut: agy --input-format stream-json --output-format stream-json --mode accept-edits     (görev stdin'den, JSON satırı)
 *
 * GÖREV İLETİMİ (tasarım kararı): belgelenmiş tek stdin yolu akış kipidir; stdin'e `{"event":"user","message":{"content":"<görev>"}}`
 * satırı yazılır (bu kipte `-p` yok sayılır). `echo görev | agy -p` kalıbı belgelenmediği için KULLANILMAZ. Görev dosyasını
 * `-p "dosyayı oku" --add-dir <klasör>` ile vermek de seçilmedi: görev dosyası, tüm çalıştırmaların kayıt ve görev dosyalarının durduğu
 * klasördedir; `--add-dir` o klasörü ajanın çalışma alanına katıp diğer kayıtlara yazma yetkisi verirdi. Bu yüzden Invocation'a
 * "task-json" stdin kipi eklendi (types.ts stdinPayload; çalıştırıcıda tek satırlık değişiklik). Belgeye göre stdin kapanınca oturum,
 * o anki tur bitince temiz (0) çıkışla sona erer; çalıştırıcı görevi yazıp stdin'i kapattığı için ek bir şey gerekmez.
 *
 * Çıktı: akış kipinde NDJSON (`init`, `step_update`, `result` olayları). Sonuç bloğu (PROJE-EVRIM-SONUC) `result.response` içinde aranır;
 * parseLine bu metni panele ve sonuç ayrıştırıcıya düz metin olarak verir.
 *
 * İzin: `--mode accept-edits` (varsayılan; düzenlemeler onaysız). Tehlikeli seçenek: `--dangerously-skip-permissions` (tüm araç izinleri otomatik onay).
 * `--mode auto` kullanılmaz: terminal sandbox ister ve kurumsal hesapta yok. Başsız kipte onay alınamayan işlem reddedilir, çalışma sürer,
 * çıkış kodu 0 kalır ve bildirim stderr'e (log'a) düşer: çalıştırma "bitti" görünse de bazı işlemler reddedilmiş olabilir, log'a bakın.
 *
 * Giriş: ilk kez etkileşimli `agy` ile Google OAuth yapılır (kullanıcı kendisi). Girişsiz başsız çalıştırma "authentication required" ile
 * çıkar. Alternatif: ~/.gemini/antigravity-cli/settings.json içinde {"modelProvider":"gemini"} + GEMINI_API_KEY (envPassThrough'ta).
 *
 * DOĞRULANAMAYAN: (1) `-p` olmadan, stdin terminal değilken `agy`nin başsız kipe girdiği (belge yalnız akış girdi kipini anlatır);
 * (2) `step_update` olaylarının `step_type` adları ve `DONE` olaylarında `text_delta` içeriği; (3) `result` olayında hata metninin alanı
 * (`error` ya da `response`); (4) accept-edits kipinde dosya erişiminin çalışma klasörüyle sınırlı olup olmadığı: sandbox "yok".
 */
import { detectStandard } from "./exec";
import { PERMISSION_WARNING_ALL, type AgentAdapter, type AgentEvent } from "./types";

type Json = Record<string, unknown>;

/** Akış kipi çıktı satırını panel olayına çevirir. Tanınmayan ya da JSON olmayan satır (stderr bildirimleri dahil) düz metin kalır. */
function parseLine(line: string): AgentEvent | null {
  if (!line.startsWith("{")) return null;
  let ev: Json;
  try {
    ev = JSON.parse(line) as Json;
  } catch {
    return null;
  }
  if (ev.event === "init") return { kind: "info", text: "Oturum başladı" };
  if (ev.event === "step_update") {
    // Metin parçaları (text_delta) satır satır gösterilemez; asıl yanıt `result` içinde gelir. Biten ve yanıt olmayan adımlar tek satır olur.
    const s = ev.step_update as Json | undefined;
    if (s && s.state === "DONE" && typeof s.step_type === "string" && s.step_type !== "agent_response") return { kind: "tool", text: `[${s.step_type}]` };
    return { kind: "info", text: "" };
  }
  if (ev.event === "result") {
    const r = (ev.result ?? {}) as Json;
    const text = typeof r.response === "string" ? r.response : "";
    if (r.status === undefined || r.status === "SUCCESS") return { kind: "result", text };
    const err = typeof r.error === "string" && r.error ? r.error : text;
    return { kind: "error", text: err || `Antigravity durumu: ${String(r.status)}` };
  }
  return { kind: "info", text: "" };
}

export const antigravity: AgentAdapter = {
  id: "antigravity",
  label: "Antigravity CLI",
  description: "Google'ın Antigravity komut satırı ajanı (başsız akış kipi, `agy`).",
  defaultCommand: "agy",
  installHint: "Kurulum: curl -fsSL https://antigravity.google/cli/install.sh | bash (agy ~/.local/bin içine kurulur). Ayrıca bir kez `agy` ile Google hesabıyla giriş yapılmış olmalı.",
  sandbox: "yok",
  sandboxNote: "Çalışma klasörüyle sınırlama doğrulanamadı; ajan klasör dışına yazabilir kabul edin.",
  permissionOptions: [
    { id: "varsayilan", label: "Düzenlemeleri onayla (önerilen)" },
    { id: "tum-izinler", label: "Tüm izinleri atla", warning: PERMISSION_WARNING_ALL },
  ],
  taskTransport: "stdin",
  envPassThrough: ["GEMINI_API_KEY"],
  verification: {
    sources: ["https://antigravity.google/docs/cli/headless/", "https://antigravity.google/docs/cli/reference/"],
    verifiedAt: "2026-12-13",
    realRunTested: false,
  },
  supportsCustomModel: false,
  customModelNote:
    "Kapalı: Antigravity CLI yalnız Google hesabı ya da GEMINI_API_KEY ile çalışır; belgede özel adres ya da OpenAI uyumlu /chat/completions ayarı yok (https://antigravity.google/docs/cli/reference/, 2026-12-13).",
  detect: (override) => detectStandard("agy", antigravity.installHint, override),
  buildInvocation: ({ command, permission }) => ({
    command,
    args: ["--input-format", "stream-json", "--output-format", "stream-json", ...(permission === "tum-izinler" ? ["--dangerously-skip-permissions"] : ["--mode", "accept-edits"])],
    stdin: "task-json",
  }),
  parseLine,
};
