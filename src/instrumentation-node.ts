import { getDb } from "@/lib/db";
import { killActiveRunNow, recoverInterruptedRuns, shutdownRuns } from "@/lib/runs/runner";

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

// Açılışta: "çalışıyor" görünen eski kod ajanı kayıtları "yarıda kesildi" olur; artakalan görev dosyaları silinir.
try {
  recoverInterruptedRuns();
} catch (err) {
  console.error("[runs] açılış kurtarması başarısız", err instanceof Error ? err.message : err);
}

/**
 * Kapanış. Next kendi SIGTERM/SIGINT işleyicisiyle `server.close()` çağırıp açık bağlantıların bitmesini bekler;
 * SSE akışı gibi hiç bitmeyen bağlantı varsa süreç asılı kalır (systemd sonunda SIGKILL atar). Burada sırayla:
 * etkin ajan/test süreç grubu öldürülür, kayıtlar "yarıda kesildi" olur, WAL işlenir; Next'in nazik kapanışına
 * SHUTDOWN_GRACE_MS tanınır, süre dolunca süreç zorla çıkar. Çift sinyalde ikinci çağrı yok sayılır.
 */
const SHUTDOWN_GRACE_MS = 3000;
const gs = globalThis as unknown as { __shutdownHandlersSet?: boolean; __shuttingDownSignal?: boolean };
if (!gs.__shutdownHandlersSet) {
  gs.__shutdownHandlersSet = true;
  const onSignal = () => {
    if (gs.__shuttingDownSignal) return;
    gs.__shuttingDownSignal = true;
    shutdownRuns();
    checkpoint();
    setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
  // Normal çıkışta (Next'in kendi kapanışı dahil) son güvence.
  process.on("exit", killActiveRunNow);
  process.on("exit", checkpoint);
}
