/** Sunucu başlarken bir kez çalışır (yalnız Node çalışma zamanı). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
