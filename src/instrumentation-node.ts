import { getDb } from "@/lib/db";
import { killActiveRunNow, recoverInterruptedRuns } from "@/lib/runs/runner";

/**
 * Kapanışta (SIGTERM ya da süreç çıkışı) WAL'ı ana dosyaya işler; böylece servis
 * durdurulunca veri -wal dosyasında kalmaz.
 */
const checkpoint = () => {
  try {
    (getDb() as unknown as { $client: { pragma: (s: string) => unknown } }).$client.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // kapanışta hata yutulur; veri zaten WAL'da güvende
  }
};

// Next'in kendi SIGTERM işleyicisi istekleri bitirip süreci sonlandırır; 'exit' o noktada çalışır.
// Açılışta: "çalışıyor" görünen eski kod ajanı kayıtları "yarıda kesildi" olur; artakalan görev dosyaları silinir.
try {
  recoverInterruptedRuns();
} catch (err) {
  console.error("[runs] açılış kurtarması başarısız", err instanceof Error ? err.message : err);
}
// Kapanışta çalışan kod ajanının süreç grubu öldürülür (öksüz ajan kalmasın).
process.on("SIGTERM", killActiveRunNow);
process.on("exit", killActiveRunNow);
process.on("SIGTERM", checkpoint);
process.on("exit", checkpoint);
