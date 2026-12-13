import path from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../db";
import { ApiError, now } from "../api-utils";
import { splitArgs } from "./exec";
import { ADAPTERS, DEFAULT_AGENT_ID, getAdapter } from "./index";
import { validateAllowedCommands } from "./claude-code";

/** Kod ajanı ayarları (genel; proje bazında ajan project_workspaces.agent_id ile ezilir). */
export const agentConfigSchema = z.object({
  defaultAgentId: z.string().default(DEFAULT_AGENT_ID),
  /** Ajan kimliği -> elle girilen tam yol (boş = PATH'te ara). */
  commandPaths: z.record(z.string(), z.string().max(1000)).default({}),
  customCommand: z.string().max(1000).default(""),
  customArgs: z.string().max(4000).default(""),
  permission: z.enum(["varsayilan", "komut-izinli", "tum-izinler"]).default("varsayilan"),
  /** "komut-izinli" kipinde Claude Code'un çalıştırabileceği komut önekleri (satır satır; ör. "npm test"). */
  allowedCommands: z.array(z.string().max(1000)).max(200).default([]),
  timeoutSeconds: z.number().int().min(1).max(24 * 3600).default(1800),
  maxLogMb: z.number().int().min(1).max(1024).default(50),
  /** T-05: testler kalınca ustaya verilecek en çok düzeltme turu (0 = otomatik düzeltme kapalı). */
  fixRounds: z.number().int().min(0).max(10).default(3),
  /** T-05: düzeltme görevine eklenen test çıktısının son satır sayısı. */
  fixTailLines: z.number().int().min(5).max(2000).default(200),
  /** T-03: uygulamanın çalıştırdığı test komutunun süre sınırı (sn). */
  testTimeoutSeconds: z.number().int().min(5).max(24 * 3600).default(900),
  memoryLimitEnabled: z.boolean().default(true),
  memoryMax: z.string().regex(/^\d+(\.\d+)?[KMGT]?$/, "Bellek sınırı '8G', '4096M' gibi olmalı.").default("8G"),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

export function validateAgentConfig(input: unknown): AgentConfig {
  const cfg = agentConfigSchema.parse(input);
  if (!getAdapter(cfg.defaultAgentId)) throw new ApiError(`Bilinmeyen ajan: ${cfg.defaultAgentId}`, 400);
  for (const [id, p] of Object.entries(cfg.commandPaths)) {
    if (!getAdapter(id)) throw new ApiError(`Bilinmeyen ajan: ${id}`, 400);
    if (p !== "" && (!path.isAbsolute(p) || p.includes("\0"))) throw new ApiError("Komut yolu mutlak olmalı (boş bırakılabilir).", 400);
  }
  if (cfg.customCommand.includes("\0") || (cfg.customCommand !== "" && !path.isAbsolute(cfg.customCommand) && cfg.customCommand.includes("/"))) {
    throw new ApiError("Özel komut mutlak yol ya da PATH'te bulunan çıplak ad olmalı.", 400);
  }
  if (cfg.defaultAgentId === "custom" && cfg.customCommand.trim() === "") {
    throw new ApiError("Varsayılan usta olarak Özel komut seçildi ama Komut alanı boş. Çalıştırılacak programın yolunu ya da adını yazın.", 400);
  }
  if (/\s/.test(cfg.customCommand)) throw new ApiError("Özel komut alanına yalnız komutun kendisini yazın; argümanlar ayrı alandadır.", 400);
  try {
    splitArgs(cfg.customArgs);
  } catch (e) {
    throw new ApiError(`Özel komut argümanları: ${(e as Error).message}`, 400);
  }
  try {
    cfg.allowedCommands = validateAllowedCommands(cfg.allowedCommands);
  } catch (e) {
    throw new ApiError((e as Error).message, 400);
  }
  if (cfg.permission === "komut-izinli" && cfg.allowedCommands.length === 0) {
    throw new ApiError("İzinli komutlar kipi için en az bir komut öneki girin (ör. npm test).", 400);
  }
  return cfg;
}

/** Kayıtlı ama artık var olmayan usta kimliği (ör. kaldırılan "gemini") için kullanıcıya gösterilen not. */
export function unknownAgentNotice(id: string, scope: "genel" | "proje"): string {
  const hint = id === "gemini" ? " Gemini CLI'nin yerine Antigravity CLI eklendi; isterseniz onu seçin." : "";
  return `${scope === "genel" ? "Genel ayarda" : "Bu projede"} kayıtlı "${id}" ustası artık desteklenmiyor; ${scope === "genel" ? "bunun yerine" : "genel ayardaki usta,"} ${getAdapter(DEFAULT_AGENT_ID)!.label} kullanılıyor.${hint}`;
}

/**
 * Kayıttaki bilinmeyen usta kimliklerini ayıklar: varsayılan usta bilinmiyorsa claude-code'a döner (not üretir),
 * bilinmeyen kimlikli komut yolları atılır. Böylece eski kayıt ayarların kaydedilmesini engellemez ve uygulamayı çökertmez.
 */
export function sanitizeAgentConfig(cfg: AgentConfig): { config: AgentConfig; notices: string[] } {
  const notices: string[] = [];
  const config = { ...cfg, commandPaths: Object.fromEntries(Object.entries(cfg.commandPaths).filter(([id]) => getAdapter(id))) };
  if (!getAdapter(config.defaultAgentId)) {
    notices.push(unknownAgentNotice(config.defaultAgentId, "genel"));
    config.defaultAgentId = DEFAULT_AGENT_ID;
  }
  return { config, notices };
}

export function getAgentConfigWithNotices(userId: string): { config: AgentConfig; notices: string[] } {
  const row = getDb().select().from(schema.agentSettings).where(eq(schema.agentSettings.userId, userId)).get();
  let cfg: AgentConfig;
  try {
    cfg = row ? agentConfigSchema.parse(JSON.parse(row.configJson)) : agentConfigSchema.parse({});
  } catch {
    cfg = agentConfigSchema.parse({});
  }
  return sanitizeAgentConfig(cfg);
}

export function getAgentConfig(userId: string): AgentConfig {
  return getAgentConfigWithNotices(userId).config;
}

export function saveAgentConfig(userId: string, input: unknown): AgentConfig {
  const cfg = validateAgentConfig(input);
  const values = { userId, configJson: JSON.stringify(cfg), updatedAt: now() };
  getDb().insert(schema.agentSettings).values(values).onConflictDoUpdate({ target: schema.agentSettings.userId, set: values }).run();
  return cfg;
}

/** Ajanın kullanılacak komut yolu: özel komutta ayardaki komut, diğerlerinde elle girilen yol (varsa). */
export function commandOverrideFor(cfg: AgentConfig, agentId: string): string | undefined {
  if (agentId === "custom") return cfg.customCommand || undefined;
  return cfg.commandPaths[agentId] || undefined;
}

export const AGENT_IDS = () => ADAPTERS.map((a) => a.id);
