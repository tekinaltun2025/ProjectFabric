import { sqliteTable, text, integer, real, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";

/** User — Google ile giriş yapan kullanıcılar (misafir = "local") */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  name: text("name"),
  image: text("image"),
  createdAt: integer("created_at").notNull(),
});

/** Project */
export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("local"),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  currentVersionNumber: integer("current_version_number").notNull().default(0),
});

/** ProjectVersion — versiyonlanmış anlık görüntüler */
export const projectVersions = sqliteTable(
  "project_versions",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull(),
    versionNumber: integer("version_number").notNull(),
    userInput: text("user_input").notNull(),
    structureJson: text("structure_json").notNull(),
    diffJson: text("diff_json").notNull(),
    changeSummary: text("change_summary").notNull().default(""),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_project_version").on(t.projectId, t.versionNumber)]
);

/** AiAnalysis — "Analiz Et" raporları (versiyona bağlı) */
export const aiAnalyses = sqliteTable("ai_analyses", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  versionId: text("version_id").notNull(),
  reportJson: text("report_json").notNull(),
  readinessScore: integer("readiness_score").notNull(),
  createdAt: integer("created_at").notNull(),
});

/** AiSuggestion — "Öner" kartları */
export const aiSuggestions = sqliteTable("ai_suggestions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  versionId: text("version_id").notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  impact: text("impact").notNull().default(""),
  status: text("status").notNull().default("pending"), // pending | applied | dismissed
  createdAt: integer("created_at").notNull(),
});

/** GeneratedPrompt — "Prompt Çıkar" çıktıları */
export const generatedPrompts = sqliteTable("generated_prompts", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  versionId: text("version_id").notNull(),
  fromVersionId: text("from_version_id"), // yalnız fark promptunda (delta): hangi sürümden hesaplandı
  format: text("format").notNull(), // master | phased | steps | docs | all | delta
  contentMarkdown: text("content_markdown").notNull(),
  createdAt: integer("created_at").notNull(),
});

/** ClarifySession — ekleme öncesi interaktif netleştirme oturumu */
export const clarifySessions = sqliteTable("clarify_sessions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  userInput: text("user_input").notNull(),
  status: text("status").notNull().default("active"), // active | completed | cancelled
  roundsJson: text("rounds_json").notNull().default("[]"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** PendingVersion — kabul bekleyen taslak sürüm (proje başına en fazla bir) */
export const pendingVersions = sqliteTable("pending_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().unique(),
  baseVersionId: text("base_version_id").notNull().default(""), // taslağın dayandığı sürüm ("" = proje boştu)
  userInput: text("user_input").notNull(),
  structureJson: text("structure_json").notNull(), // silmeler uygulanmadan hesaplanan yapı
  diffJson: text("diff_json").notNull(),
  changeSummary: text("change_summary").notNull().default(""),
  opsJson: text("ops_json").notNull(), // modelin yaması: { overview?, ops }
  sourceJson: text("source_json").notNull(), // { type: iterate | clarify | suggestions, ... }
  createdAt: integer("created_at").notNull(),
});

/** AppSetting — kullanıcı başına LLM yapılandırması (id = userId; apiKey yalnızca sunucuda) */
export const appSettings = sqliteTable("app_settings", {
  id: text("id").primaryKey().default("local"),
  provider: text("provider").notNull().default("gemini"),
  baseUrl: text("base_url").notNull().default("https://generativelanguage.googleapis.com/v1beta/openai"),
  apiKey: text("api_key").notNull().default(""),
  modelName: text("model_name").notNull().default("gemini-3.5-flash-lite"),
  temperature: real("temperature").notNull().default(0.3),
});

/** Yerel giriş parolasının özeti (scrypt). Düz parola hiçbir yerde saklanmaz. */
export const authCredentials = sqliteTable("auth_credentials", {
  id: text("id").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Proje çalışma klasörü (Faz 4, K-01). */
export const projectWorkspaces = sqliteTable("project_workspaces", {
  projectId: text("project_id").primaryKey(),
  path: text("path").notNull(),
  lastCodedVersionId: text("last_coded_version_id"),
  agentId: text("agent_id"),
  /** K-02b: seçili model bağlantısı (agent_model_profiles.id); null = yok. */
  modelProfileId: text("model_profile_id"),
  /** T-03: uygulamanın çalıştıracağı test komutu ("npm test", "node test.mjs"); boş = test aşaması yok. */
  testCommand: text("test_command"),
  /** T-06: isteğe bağlı JUnit XML yolu (çalışma klasörüne göreli); düğüm düzeyinde sonuç için. */
  testResultFile: text("test_result_file"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Kodlama için model bağlantıları (K-02b). apiKey yalnız sunucuda tutulur. */
export const agentModelProfiles = sqliteTable("agent_model_profiles", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("local"),
  label: text("label").notNull(),
  baseUrl: text("base_url").notNull(),
  modelName: text("model_name").notNull(),
  apiKey: text("api_key").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

/** Kod ajanı ayarları (kullanıcı başına tek satır, JSON). */
export const agentSettings = sqliteTable("agent_settings", {
  userId: text("user_id").primaryKey(),
  configJson: text("config_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Kod ajanı çalıştırma kayıtları (K-04). */
export const agentRuns = sqliteTable("agent_runs", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  agentId: text("agent_id").notNull(),
  fromVersionId: text("from_version_id"),
  toVersionId: text("to_version_id"),
  status: text("status").notNull(),
  startedAt: integer("started_at").notNull(),
  endedAt: integer("ended_at"),
  startCommit: text("start_commit").notNull(),
  endCommit: text("end_commit"),
  logPath: text("log_path").notNull(),
  cwd: text("cwd").notNull(),
  exitCode: integer("exit_code"),
  errorMessage: text("error_message"),
  taskNodeIdsJson: text("task_node_ids_json").notNull().default("[]"),
  reportedDoneJson: text("reported_done_json").notNull().default("[]"),
  reportedNotes: text("reported_notes").notNull().default(""),
  /** T-05: düzeltme turunda önceki tur; ilk çalıştırmada null. */
  parentRunId: text("parent_run_id"),
  /** T-05: tur numarası (1 = ilk çalıştırma). */
  round: integer("round").notNull().default(1),
  /** T-05: bu zincir için izin verilen en çok düzeltme turu (çalıştırma başladığındaki ayar). */
  maxFixRounds: integer("max_fix_rounds").notNull().default(0),
  /** Adım adım kodlama: bağlı adım planı ve adım sırası (0 tabanlı); klasik çalıştırmada null. */
  planId: text("plan_id"),
  stepIndex: integer("step_index"),
});

/** Adım adım kodlama planı. steps_json: [{ title, nodeIds, removedIds }]. */
export const stepPlans = sqliteTable("step_plans", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  fromVersionId: text("from_version_id"),
  toVersionId: text("to_version_id").notNull(),
  tipVersionId: text("tip_version_id").notNull(),
  stepsJson: text("steps_json").notNull(),
  currentStep: integer("current_step").notNull().default(0),
  status: text("status").notNull(), // active | done | cancelled
  skippedDone: integer("skipped_done").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Uygulamanın çalıştırdığı test komutu kayıtları (T-03). Sonuç yalnız çıkış kodundan: 0 = geçti. */
export const testRuns = sqliteTable("test_runs", {
  id: text("id").primaryKey(),
  agentRunId: text("agent_run_id"),
  projectId: text("project_id").notNull(),
  status: text("status").notNull(), // running | passed | failed | timeout | stopped | error | interrupted
  exitCode: integer("exit_code"),
  durationMs: integer("duration_ms"),
  logPath: text("log_path").notNull(),
  command: text("command").notNull().default(""),
  errorMessage: text("error_message"),
  /** T-06: JUnit sonucu (JSON) ya da null. */
  resultJson: text("result_json"),
  startedAt: integer("started_at").notNull(),
  endedAt: integer("ended_at"),
  createdAt: integer("created_at").notNull(),
});

/** T-06: düğüm-test eşlemesi (T-02 sonuç bloğundaki `tests` alanından). */
export const nodeTests = sqliteTable(
  "node_tests",
  {
    projectId: text("project_id").notNull(),
    nodeId: text("node_id").notNull(),
    testName: text("test_name").notNull(),
    lastSeenRunId: text("last_seen_run_id"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.nodeId, t.testName] })]
);

/** T-08: elle test listesi. */
export const manualChecks = sqliteTable("manual_checks", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  versionId: text("version_id").notNull(),
  nodeId: text("node_id").notNull(),
  text: text("text").notNull(),
  checked: integer("checked").notNull().default(0),
  checkedAt: integer("checked_at"),
});
