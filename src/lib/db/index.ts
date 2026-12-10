import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

/**
 * Sıfır kurulum: SQLite dosyası data/studio.db içinde otomatik oluşur
 * (STUDIO_DB_PATH tanımlıysa o yol kullanılır).
 * Tablolar IF NOT EXISTS ile oluşturulur; ayrıca `npm run db:init` çalıştırılabilir.
 */

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT,
  name TEXT,
  image TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'local',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  current_version_number INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS project_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  user_input TEXT NOT NULL,
  structure_json TEXT NOT NULL,
  diff_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_version ON project_versions(project_id, version_number);
CREATE TABLE IF NOT EXISTS ai_analyses (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL,
  report_json TEXT NOT NULL,
  readiness_score INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_suggestions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  impact TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS generated_prompts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL,
  format TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clarify_sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_input TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  rounds_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- Taslak sürüm (C-03): üretim sonucu kabul edilene kadar burada durur; proje başına tek satır.
CREATE TABLE IF NOT EXISTS pending_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  base_version_id TEXT NOT NULL DEFAULT '',
  user_input TEXT NOT NULL,
  structure_json TEXT NOT NULL,
  diff_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  ops_json TEXT NOT NULL,
  source_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY DEFAULT 'local',
  provider TEXT NOT NULL DEFAULT 'gemini',
  base_url TEXT NOT NULL DEFAULT 'https://generativelanguage.googleapis.com/v1beta/openai',
  api_key TEXT NOT NULL DEFAULT '',
  model_name TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite',
  temperature REAL NOT NULL DEFAULT 0.3
);
-- Faz 4 (Kodla): proje çalışma klasörü, ajan ayarı ve çalıştırma kayıtları.
CREATE TABLE IF NOT EXISTS project_workspaces (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  last_coded_version_id TEXT,
  agent_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_settings (
  user_id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  from_version_id TEXT,
  to_version_id TEXT,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  start_commit TEXT NOT NULL,
  end_commit TEXT,
  log_path TEXT NOT NULL,
  cwd TEXT NOT NULL,
  exit_code INTEGER,
  error_message TEXT,
  task_node_ids_json TEXT NOT NULL DEFAULT '[]',
  reported_done_json TEXT NOT NULL DEFAULT '[]',
  reported_notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_project ON agent_runs(project_id, started_at);
-- Faz 4 / K-02b: kodlama için model bağlantıları (anahtar yalnız sunucuda).
CREATE TABLE IF NOT EXISTS agent_model_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'local',
  label TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model_name TEXT NOT NULL,
  api_key TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
-- Faz 5 (test aşaması): uygulamanın çalıştırdığı test komutu kayıtları, düğüm-test eşlemesi, elle kontrol listesi.
CREATE TABLE IF NOT EXISTS test_runs (
  id TEXT PRIMARY KEY,
  agent_run_id TEXT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  exit_code INTEGER,
  duration_ms INTEGER,
  log_path TEXT NOT NULL,
  command TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  result_json TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_test_runs_project ON test_runs(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_test_runs_agent ON test_runs(agent_run_id);
CREATE TABLE IF NOT EXISTS node_tests (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  test_name TEXT NOT NULL,
  last_seen_run_id TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, node_id, test_name)
);
CREATE TABLE IF NOT EXISTS manual_checks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  text TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_manual_check ON manual_checks(project_id, version_id, node_id, text);
-- Adım adım kodlama: iş küçük adımlara bölünür, her adım ayrı çalıştırılır ve onaylanır.
CREATE TABLE IF NOT EXISTS step_plans (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_version_id TEXT,
  to_version_id TEXT NOT NULL,
  tip_version_id TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  current_step INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  skipped_done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_step_plans_project ON step_plans(project_id, created_at);
CREATE TABLE IF NOT EXISTS auth_credentials (
  id TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

export function createDb(filePath?: string) {
  const dbPath = filePath ?? (process.env.STUDIO_DB_PATH || path.join(process.cwd(), "data", "studio.db"));
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.exec(CREATE_SQL);

  // --- Migration: mevcut kurulumları kullanıcı kapsamlı şemaya taşı ---
  // Eski projects tablosunda user_id yoksa ekle (mevcut projeler misafire bağlanır).
  const cols = sqlite.pragma("table_info(projects)") as { name: string }[];
  if (!cols.some((c) => c.name === "user_id")) {
    sqlite.exec("ALTER TABLE projects ADD COLUMN user_id TEXT NOT NULL DEFAULT 'local'");
  }
  // U-04: fark promptunun başlangıç sürümü (boş bırakılabilir; mevcut satırlar NULL kalır).
  const gpCols = sqlite.pragma("table_info(generated_prompts)") as { name: string }[];
  if (!gpCols.some((c) => c.name === "from_version_id")) {
    sqlite.exec("ALTER TABLE generated_prompts ADD COLUMN from_version_id TEXT");
  }
  // K-02b: proje bazında seçilen model bağlantısı (boş = yok).
  const wsCols = sqlite.pragma("table_info(project_workspaces)") as { name: string }[];
  if (!wsCols.some((c) => c.name === "model_profile_id")) {
    sqlite.exec("ALTER TABLE project_workspaces ADD COLUMN model_profile_id TEXT");
  }
  // Faz 5: proje bazında test komutu ve (isteğe bağlı) JUnit sonuç dosyası; ajan çalıştırmalarında düzeltme turu bağı.
  for (const [col, ddl] of [
    ["test_command", "ALTER TABLE project_workspaces ADD COLUMN test_command TEXT"],
    ["test_result_file", "ALTER TABLE project_workspaces ADD COLUMN test_result_file TEXT"],
  ] as const) {
    if (!wsCols.some((c) => c.name === col)) sqlite.exec(ddl);
  }
  const arCols = sqlite.pragma("table_info(agent_runs)") as { name: string }[];
  for (const [col, ddl] of [
    ["parent_run_id", "ALTER TABLE agent_runs ADD COLUMN parent_run_id TEXT"],
    ["round", "ALTER TABLE agent_runs ADD COLUMN round INTEGER NOT NULL DEFAULT 1"],
    ["max_fix_rounds", "ALTER TABLE agent_runs ADD COLUMN max_fix_rounds INTEGER NOT NULL DEFAULT 0"],
    // Adım adım kodlama: çalıştırmanın bağlı olduğu adım planı ve adım sırası (boş = klasik çalıştırma).
    ["plan_id", "ALTER TABLE agent_runs ADD COLUMN plan_id TEXT"],
    ["step_index", "ALTER TABLE agent_runs ADD COLUMN step_index INTEGER"],
  ] as const) {
    if (!arCols.some((c) => c.name === col)) sqlite.exec(ddl);
  }
  // Misafir ayarlarını eski 'default' satırından 'local'e taşı (mevcut yapılandırma korunur).
  sqlite.exec(
    "INSERT INTO app_settings (id, provider, base_url, api_key, model_name, temperature) " +
      "SELECT 'local', provider, base_url, api_key, model_name, temperature FROM app_settings " +
      "WHERE id = 'default' AND NOT EXISTS (SELECT 1 FROM app_settings WHERE id = 'local')"
  );

  return drizzle(sqlite, { schema });
}

export type Db = BetterSQLite3Database<typeof schema>;

// Next.js dev HMR sırasında tek bağlantı kalması için global önbellek.
const globalForDb = globalThis as unknown as { __studioDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__studioDb) {
    globalForDb.__studioDb = createDb();
  }
  return globalForDb.__studioDb;
}

export { schema };
