import type { Structure, AnalysisReport, PromptFormat, ClarifyQuestion } from "./types";
import type { ProjectDiff } from "./diff";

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

export interface ProjectDetailDto {
  project: ProjectDto;
  versions: VersionDto[];
  analyses: AnalysisDto[];
  suggestions: SuggestionDto[];
  prompts: PromptDto[];
  clarify: ClarifySessionDto | null;
}

export interface SettingsDto {
  provider: "openai" | "gemini" | "anthropic" | "custom";
  baseUrl: string;
  modelName: string;
  temperature: number;
  hasApiKey: boolean;
  apiKeyMasked: string;
}
