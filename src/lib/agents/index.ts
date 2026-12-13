import { aider } from "./aider";
import { antigravity } from "./antigravity";
import { claudeCode } from "./claude-code";
import { codex } from "./codex";
import { custom } from "./custom";
import type { AgentAdapter } from "./types";

/**
 * Hazır ajanlar. Yeni ajan: src/lib/agents/ altına bir dosya yaz, buraya ekle; başka dosya değişmez.
 * OpenCode ve Cursor CLI eklenmedi (2026-12-10, ikinci deneme de aynı sonuç):
 * - OpenCode: `opencode run`, `--file`, `--model`, `--auto` var; ama görevi stdin'den alma, dosya yazmayı çalışma klasörüyle
 *   sınırlama ve özel OpenAI uyumlu sağlayıcıyı ortam değişkeniyle verme belgeden doğrulanamadı.
 * - Cursor CLI: `agent -p`, `--force`, `--output-format` belgeli; ama komut adı (`agent` / `cursor-agent`) tutarsız ve görev metnini
 *   stdin/dosyadan verme yolu belgelenmemiş (yalnız komut satırı argümanı).
 */
export const ADAPTERS: AgentAdapter[] = [claudeCode, codex, antigravity, aider, custom];
export const DEFAULT_AGENT_ID = "claude-code";

export function getAdapter(id: string): AgentAdapter | undefined {
  return ADAPTERS.find((a) => a.id === id);
}

export * from "./types";
