import { getDb } from "@/lib/db";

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
process.on("SIGTERM", checkpoint);
process.on("exit", checkpoint);
