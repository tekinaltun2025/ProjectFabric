import { NextResponse } from "next/server";
import { LlmError } from "./llm/client";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Route handler'ları tek tip hata yanıtına sarar. */
export function handlerError(err: unknown) {
  if (err instanceof LlmError) {
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 502;
    return fail(err.message, status);
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error("[studio-api]", err);
  return fail(message, 500);
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new Error("Geçersiz JSON gövdesi.");
  }
}

export const now = () => Date.now();
export const newId = () => crypto.randomUUID();
