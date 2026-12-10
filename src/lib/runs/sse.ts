import { eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { getAdapter } from "../agents";
import { completeUtf8Length, readRange } from "./log";
import { getRunRow, runDto } from "./store";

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

export function runStream(projectId: string, runId: string, startOffset: number, signal: AbortSignal): Response {
  const row0 = getRunRow(projectId, runId);
  const adapter = getAdapter(row0.agentId);
  const enc = new TextEncoder();
  const send = (c: ReadableStreamDefaultController<Uint8Array>, event: string, data: unknown, id?: number) =>
    c.enqueue(enc.encode(`${id !== undefined ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  const statusOf = () => getDb().select().from(schema.agentRuns).where(eq(schema.agentRuns.id, runId)).get();

  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      let lastStatus = "";
      let pending = Buffer.alloc(0); // tamamlanmamış satır
      let pendingStart = Math.max(0, Math.floor(startOffset) || 0);
      try {
        for (;;) {
          if (signal.aborted) return;
          const row = statusOf();
          if (!row) break;
          if (row.status !== lastStatus) {
            lastStatus = row.status;
            send(c, "status", runDto(row));
          }
          const finished = row.status !== "running";
          const chunk = await readRange(row0.logPath, pendingStart + pending.length, CHUNK);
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
          parsed = adapter?.parseLine?.(clean) ?? undefined;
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
