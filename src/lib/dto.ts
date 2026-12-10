import type { Structure, AnalysisReport, PromptFormat, ClarifyQuestion } from "./types";
import type { ProjectDiff } from "./diff";
import type { OpKind, StoredPatch } from "./ops";
import type { TestHealthDto } from "./runs/test-store";

/** İstemci-sunucu arası veri taşıma nesneleri (tarihler ISO string). */

export interface ProjectDto {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  currentVersionNumber: number;
  /** En güncel analizin hazırlık skoru (0-100); analiz yoksa null. */
  latestScore: number | null;
  /** Sürüm başına olgunluk skoru (sürüm başına en güncel analiz), sürüm numarasına göre artan. */
  scoreTrend: { version: number; score: number }[];
  /** T-06: projenin son test çalıştırması kaldı (dashboard uyarısı). */
  testsFailing: boolean;
}

export interface VersionDto {
  id: string;
  projectId: string;
  versionNumber: number;
  userInput: string;
  structure: Structure;
  diff: ProjectDiff;
  changeSummary: string;
  createdAt: string;
}

export interface AnalysisDto {
  id: string;
  projectId: string;
  versionId: string;
  versionNumber: number;
  report: AnalysisReport;
  readinessScore: number;
  createdAt: string;
}

export interface SuggestionDto {
  id: string;
  projectId: string;
  versionId: string;
  versionNumber: number;
  category: "feature" | "architecture" | "ux" | "quick_win";
  title: string;
  description: string;
  impact: string;
  status: "pending" | "applied" | "dismissed";
  createdAt: string;
}

export interface PromptDto {
  id: string;
  projectId: string;
  versionId: string;
  versionNumber: number;
  /** Yalnız fark promptunda (U-04): hangi sürümden hesaplandı. */
  fromVersionNumber: number | null;
  format: PromptFormat;
  contentMarkdown: string;
  createdAt: string;
}

export interface ClarifyRoundDto {
  questions: ClarifyQuestion[];
  answers: { questionId: string; answer: string }[];
}

export interface ClarifySessionDto {
  id: string;
  projectId: string;
  userInput: string;
  status: "active" | "completed" | "cancelled";
  rounds: ClarifyRoundDto[];
  /** Son turun yanıtlanmamış soruları (boşsa modelin sorusu kalmamış demektir). */
  pendingQuestions: ClarifyQuestion[];
  createdAt: string;
  updatedAt: string;
}

/** Taslağın kaynağı: kabul edilince hangi kaydın durumu güncellenir. */
export type DraftSource =
  | { type: "iterate" }
  | { type: "clarify"; sessionId: string }
  | { type: "suggestions"; suggestionIds: string[] };

/** Taslaktaki silme önerisi; varsayılan olarak uygulanmaz, kullanıcı onaylarsa uygulanır. */
export interface DraftRemovalDto {
  /** "node:<id>" biçiminde; kabul isteğindeki onay listesi bu anahtarları taşır. */
  key: string;
  kind: OpKind;
  id: string;
  label: string;
}

/** Kabul bekleyen taslak sürüm. `structure` ve `diff`, silmeler uygulanmadan hesaplanmıştır. */
export interface DraftDto {
  id: string;
  projectId: string;
  baseVersionId: string | null;
  baseVersionNumber: number;
  userInput: string;
  changeSummary: string;
  createdAt: string;
  patch: StoredPatch;
  structure: Structure;
  diff: ProjectDiff;
  removals: DraftRemovalDto[];
  source: DraftSource;
}

export interface ProjectDetailDto {
  project: ProjectDto;
  versions: VersionDto[];
  analyses: AnalysisDto[];
  suggestions: SuggestionDto[];
  prompts: PromptDto[];
  clarify: ClarifySessionDto | null;
  draft: DraftDto | null;
  /** T-06: son test çalıştırması ve "bozuldu" düğümleri (görsel katman; yapıya yazılmaz). */
  testHealth: TestHealthDto;
}

export interface SettingsDto {
  provider: "openai" | "gemini" | "anthropic" | "custom";
  baseUrl: string;
  modelName: string;
  temperature: number;
  hasApiKey: boolean;
  apiKeyMasked: string;
}
