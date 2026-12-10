import { NextResponse } from "next/server";
import { LlmError } from "./llm/client";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** İstemciye olduğu gibi gösterilebilecek, durum kodlu hata. */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ApiError";
  }
}

/** Route handler'ları tek tip hata yanıtına sarar. */
export function handlerError(err: unknown) {
  if (err instanceof ApiError) return fail(err.message, err.status);
  if (err instanceof LlmError) {
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 502;
    return fail(err.message, status);
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error("[studio-api]", err);
  return fail(message, 500);
}

const isJsonType = (req: Request) => /^application\/json\s*(;|$)/i.test(req.headers.get("content-type") ?? "");

/**
 * Yazma yapan (POST/PUT/PATCH/DELETE) her uçta en başta çağrılır.
 * - Origin başlığı varsa Host ile eşleşmeli (başka siteden gelen istek 403).
 * - Gövde varsa Content-Type application/json olmalı (415); böylece yabancı bir site
 *   `text/plain` gövdeyle tarayıcıdan istek tetikleyemez.
 */
export function guardWrite(req: Request): void {
  const origin = req.headers.get("origin");
  if (origin !== null) {
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {
      // "null" gibi geçersiz Origin reddedilir
    }
    if (host === "" || host !== req.headers.get("host")) throw new ApiError("İstek başka bir kaynaktan geldi (Origin).", 403);
  }
  const hasBody = req.headers.has("transfer-encoding") || Number(req.headers.get("content-length") ?? 0) > 0;
  if (hasBody && !isJsonType(req)) throw new ApiError("Content-Type application/json olmalı.", 415);
}

export async function readJson<T>(req: Request): Promise<T> {
  if (!isJsonType(req)) throw new ApiError("Content-Type application/json olmalı.", 415);
  try {
    return (await req.json()) as T;
  } catch {
    throw new Error("Geçersiz JSON gövdesi.");
  }
}

/**
 * Gövdeyi akış olarak okur; `maxBytes` aşılınca okumayı bırakıp 413 verir (Content-Length yok ya da yanlış olsa da).
 */
export async function readTextLimited(req: Request, maxBytes: number, message: string): Promise<string> {
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) throw new ApiError(message, 413);
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ApiError(message, 413);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const now = () => Date.now();
export const newId = () => crypto.randomUUID();
