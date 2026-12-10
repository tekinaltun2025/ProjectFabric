import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { getAdapter } from "../agents";
import { completeUtf8Length, readRange } from "./log";
import { getRunRow, runDto } from "./store";
import { getTestRunRow, testRunDto } from "./test-store";

/**
 * K-04 canlı akış (Server-Sent Events). Log dosyasından `offset` baytından okur, ardından çalıştırma sürdükçe ekler.
 * Olaylar:
 *   event: line   id: <bu satırdan sonraki bayt konumu>  data: {"offset":N,"text":"...","parsed":{kind,text}?}
 *   event: status data: RunDto            (her durum değişiminde ve bağlanırken)
 *   event: end    data: {"status":"..."}  (çalıştırma bitip log tamamen gönderilince; akış kapanır)
 * İstemci kaldığı yerden bağlanmak için `?offset=N` ya da Last-Event-ID (= son `id`) gönderir.
 */

const POLL_MS = 150;
const CHUNK = 256 * 1024;
const MAX_PARTIAL = 64 * 1024;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ajan çalıştırmasının çıktısı. "test çalışıyor" durumunda ajan logu tamamdır (akış biter). */
export function runStream(projectId: string, runId: string, startOffset: number, signal: AbortSignal): Response {
  const row0 = getRunRow(projectId, runId);
  const adapter = getAdapter(row0.agentId);
  return logStream({
    logPath: row0.logPath,
    startOffset,
    signal,
    parse: (l) => adapter?.parseLine?.(l),
    poll: () => {
      const row = getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.id, runId)).get();
      return row ? { status: row.status, finished: row.status !== "running", dto: runDto(row) } : undefined;
    },
  });
}

/** T-03: test çalıştırmasının çıktısı (aynı SSE düzeni; ajan satır ayrıştırması yok). */
export function testStream(projectId: string, testRunId: string, startOffset: number, signal: AbortSignal): Response {
  const row0 = getTestRunRow(projectId, testRunId);
  return logStream({
    logPath: row0.logPath,
    startOffset,
    signal,
    poll: () => {
      const row = getDb().select().from(schema.testRuns).where(eq(schema.testRuns.id, testRunId)).get();
      return row ? { status: row.status, finished: row.status !== "running", dto: testRunDto(row) } : undefined;
    },
  });
}

interface LogSource {
  logPath: string;
  startOffset: number;
  signal: AbortSignal;
  parse?: (line: string) => unknown;
  poll: () => { status: string; finished: boolean; dto: unknown } | undefined;
}

function logStream(src: LogSource): Response {
  const { startOffset, signal } = src;
  const enc = new TextEncoder();
  const send = (c: ReadableStreamDefaultController<Uint8Array>, event: string, data: unknown, id?: number) =>
    c.enqueue(enc.encode(`${id !== undefined ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      let lastStatus = "";
      let pending = Buffer.alloc(0); // tamamlanmamış satır
      let pendingStart = Math.max(0, Math.floor(startOffset) || 0);
      try {
        for (;;) {
          if (signal.aborted) return;
          const row = src.poll();
          if (!row) break;
          if (row.status !== lastStatus) {
            lastStatus = row.status;
            send(c, "status", row.dto);
          }
          const finished = row.finished;
          const chunk = await readRange(src.logPath, pendingStart + pending.length, CHUNK);
          if (chunk.length > 0) {
            pending = Buffer.concat([pending, chunk]);
            let nl: number;
            while ((nl = pending.indexOf(10)) >= 0) {
              const lineBuf = pending.subarray(0, nl);
              const end = pendingStart + nl + 1;
              emit(c, lineBuf.toString("utf8"), end);
              pending = pending.subarray(nl + 1);
              pendingStart = end;
            }
            if (pending.length > MAX_PARTIAL) {
              const n = completeUtf8Length(pending.subarray(0, MAX_PARTIAL));
              const end = pendingStart + n;
              emit(c, pending.subarray(0, n).toString("utf8"), end);
              pending = pending.subarray(n);
              pendingStart = end;
            }
            continue; // belki daha var
          }
          if (finished) {
            if (pending.length > 0) {
              emit(c, pending.toString("utf8"), pendingStart + pending.length);
              pending = Buffer.alloc(0);
            }
            send(c, "end", { status: row.status });
            break;
          }
          await sleep(POLL_MS);
        }
      } catch (e) {
        try {
          send(c, "error", { message: e instanceof Error ? e.message : String(e) });
        } catch {
          // akış kapanmış
        }
      } finally {
        try {
          c.close();
        } catch {
          // zaten kapalı
        }
      }

      function emit(ctl: ReadableStreamDefaultController<Uint8Array>, text: string, end: number) {
        const clean = text.endsWith("\r") ? text.slice(0, -1) : text;
        let parsed: unknown;
        try {
          parsed = src.parse?.(clean) ?? undefined;
        } catch {
          parsed = undefined;
        }
        send(ctl, "line", { offset: end, text: clean, ...(parsed ? { parsed } : {}) }, end);
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
