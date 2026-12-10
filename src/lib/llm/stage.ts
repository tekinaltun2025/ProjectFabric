import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Uzun LLM işlerinde "aşama" bildirimi (C-07). Proje kilidini alan işlem (withProjectLock)
 * bir bildirici kurar; chatCompletion/chatJson aşama değiştikçe `reportStage` çağırır.
 * Bildirici yoksa (testler, bağlantı testi) çağrı hiçbir şey yapmaz.
 */
const g = globalThis as unknown as { __llmStage?: AsyncLocalStorage<(stage: string) => void> };
const store = (g.__llmStage ??= new AsyncLocalStorage());

export const runWithStageReporter = <T>(report: (stage: string) => void, fn: () => T): T => store.run(report, fn);
export const reportStage = (stage: string): void => store.getStore()?.(stage);
