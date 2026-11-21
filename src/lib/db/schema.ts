import { sqliteTable, text, integer, real, uniqueIndex } from "drizzle-orm/sqlite-core";

/** Project */
export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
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
  format: text("format").notNull(), // master | phased | docs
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

/** AppSetting — tek satırlık LLM yapılandırması (apiKey yalnızca sunucuda) */
export const appSettings = sqliteTable("app_settings", {
  id: text("id").primaryKey().default("default"),
  provider: text("provider").notNull().default("custom"),
  baseUrl: text("base_url").notNull().default("http://localhost:1234/v1"),
  apiKey: text("api_key").notNull().default(""),
  modelName: text("model_name").notNull().default(""),
  temperature: real("temperature").notNull().default(0.3),
});
