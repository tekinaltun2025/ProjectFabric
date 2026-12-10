import { aider } from "./aider";
import { claudeCode } from "./claude-code";
import { codex } from "./codex";
import { custom } from "./custom";
import { gemini } from "./gemini";
import type { AgentAdapter } from "./types";

/**
 * Hazır ajanlar. Yeni ajan: src/lib/agents/ altına bir dosya yaz, buraya ekle; başka dosya değişmez.
 * OpenCode ve Cursor CLI eklenmedi: resmi dokümandan başsız kip ve izin bayrakları doğrulanamadı (2026-12-10).
 */
export const ADAPTERS: AgentAdapter[] = [claudeCode, codex, gemini, aider, custom];
export const DEFAULT_AGENT_ID = "claude-code";

export function getAdapter(id: string): AgentAdapter | undefined {
  return ADAPTERS.find((a) => a.id === id);
}

export * from "./types";
