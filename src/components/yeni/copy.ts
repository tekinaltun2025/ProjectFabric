import type { StudioTexts } from "../use-studio";

/** Yeni tasarımın eylem ve durum iletileri (tasarım belgesi Bölüm 5: düz fiil, kısa cümle, "Sürüm 26"). */
export const YENI_TEXTS: StudioTexts = {
  busyClarify: "Model fikrini inceliyor…",
  clarifyStarted: "", // sorular sayfası zaten açılır; ayrıca ileti gerekmez
  busyAnswer: "Yanıtların işleniyor…",
  busyCommit: "Taslak hazırlanıyor…",
  draftReady: "", // taslak şeridi zaten görünür
  busyAccept: "Taslak kabul ediliyor…",
  accepted: (n) => `Taslak kabul edildi. Sürüm ${n} yazıldı.`,
  busyReject: "Taslak reddediliyor…",
  rejected: "Taslak reddedildi. Hiçbir sürüm yazılmadı.",
  confirmRevert: (n) => `Sürüm ${n} yapısı yeni bir sürüm olarak kopyalansın mı? Geçmiş silinmez.`,
  busyRevert: (n) => `Sürüm ${n} geri yükleniyor…`,
  reverted: (n, newN) => `Sürüm ${n} yapısı Sürüm ${newN} olarak kopyalandı.`,
  clarifyCancelled: "Sorular iptal edildi.",
  busyAnalyze: "Model projene bakıyor…",
  analyzed: "Analiz hazır.",
  busySuggest: "Öneriler hazırlanıyor…",
  suggested: "Öneriler hazır.",
  busyPrompt: "Prompt hazırlanıyor…",
  prompted: "Prompt hazır.",
  busyApply: (count) => `${count} öneri taslağa ekleniyor…`,
  busyEdit: "Değişiklikler kaydediliyor…",
  edited: (n) => `Değişiklikler kaydedildi. Sürüm ${n} yazıldı.`,
  codeAccepted: (n, message) => `Kabul edildi. Sürüm ${n} yazıldı.${message ? ` ${message}` : ""}`,
  codeAcceptedNoVersion: "Kabul edildi. İşaretli düğüm olmadığı için yeni sürüm yazılmadı.",
  imported: (title) => `"${title}" içe aktarıldı. Yeni proje olarak eklendi.`,
  created: "Proje oluşturuldu. İlk fikrini yazarak Sürüm 1'i başlat.",
  confirmDelete: (title) => `"${title}" projesi ve tüm sürümleri silinsin mi? Bu geri alınamaz.`,
  deleted: "Proje silindi.",
  renamed: "Proje yeniden adlandırıldı.",
};
