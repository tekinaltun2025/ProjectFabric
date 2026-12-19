import type {
  ProjectDto,
  ProjectDetailDto,
  VersionDto,
  AnalysisDto,
  SuggestionDto,
  PromptDto,
  SettingsDto,
  ClarifySessionDto,
  DraftDto,
} from "./dto";
import type { PromptFormat, Settings } from "./types";
import type { AgentConfig } from "./agents/settings";
import type { DetectResult, PermissionOption, SandboxLevel } from "./agents/types";
import type { ProfileDto } from "./agents/profiles";
import type { PreflightResult } from "./agents/preflight";
import type { RunDto } from "./runs/store";
import type { AcceptResult, WorkspaceDto } from "./runs/actions";
import type { StepPlanDto } from "./runs/step-plans";
import type { ManualCheckDto } from "./runs/records";
import type { TestHealthDto, TestRunDto } from "./runs/test-store";
import type { ChangedFile } from "./runs/git";
import type { Op } from "./ops";
import type { ProjectDiff } from "./diff";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `İstek başarısız (${res.status})`);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

/** GET /api/agents: bağdaştırıcı bilgisi + kurulu mu. */
export interface AgentInfoDto {
  id: string;
  label: string;
  description: string;
  installHint: string;
  sandbox: SandboxLevel;
  sandboxNote: string;
  permissionOptions: PermissionOption[];
  verification: { sources: string[]; verifiedAt: string; realRunTested: boolean };
  supportsCustomModel: boolean;
  customModelNote: string;
  detect: DetectResult;
}
export type { AgentConfig, ProfileDto, PreflightResult, RunDto, WorkspaceDto, ChangedFile, AcceptResult, ManualCheckDto, TestHealthDto, TestRunDto, StepPlanDto };
export interface ProfileBody {
  label: string;
  baseUrl: string;
  modelName: string;
  apiKey: string;
}
export interface RunsInfoDto {
  runs: RunDto[];
  activeRunId: string | null;
  activeTestRunId: string | null;
  busyElsewhere: boolean;
}

export const clientApi = {
  // --- Faz 4: kod ajanı, model bağlantıları, çalışma klasörü, çalıştırmalar ---
  agents: () => api<{ agents: AgentInfoDto[]; config: AgentConfig; notices: string[] }>("/api/agents"),
  saveAgentConfig: (c: AgentConfig) => api<{ config: AgentConfig }>("/api/agents/settings", { method: "PUT", body: JSON.stringify(c) }),
  listProfiles: () => api<{ profiles: ProfileDto[] }>("/api/agents/profiles"),
  createProfile: (b: ProfileBody) => post<{ profile: ProfileDto }>("/api/agents/profiles", b),
  createProfileFromApp: () => post<{ profile: ProfileDto }>("/api/agents/profiles", { fromApp: true }),
  updateProfile: (id: string, b: ProfileBody) => api<{ profile: ProfileDto }>(`/api/agents/profiles/${id}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteProfile: (id: string) => api<{ deleted: boolean }>(`/api/agents/profiles/${id}`, { method: "DELETE" }),
  testProfile: (b: ProfileBody & { id?: string }) => post<PreflightResult>("/api/agents/profiles/test", b),
  getWorkspace: (pid: string) => api<{ workspace: WorkspaceDto | null }>(`/api/projects/${pid}/workspace`),
  saveWorkspace: (pid: string, b: { path?: string; agentId?: string | null; modelProfileId?: string | null; testCommand?: string | null; testResultFile?: string | null }) =>
    api<{ workspace: WorkspaceDto }>(`/api/projects/${pid}/workspace`, { method: "PUT", body: JSON.stringify(b) }),
  autoWorkspace: (pid: string, path?: string) => post<{ workspace: WorkspaceDto }>(`/api/projects/${pid}/workspace/auto`, path ? { path } : {}),
  browseDirs: (path?: string) => api<{ path: string; parent: string | null; isGit: boolean; dirs: { name: string; git: boolean }[] }>(`/api/fs/dirs${path ? `?path=${encodeURIComponent(path)}` : ""}`),
  makeFolder: (parent: string, name: string) => post<{ path: string }>("/api/fs/dirs", { parent, name }),
  listRuns: (pid: string) => api<RunsInfoDto>(`/api/projects/${pid}/runs`),
  startRun: (pid: string, planId?: string) => post<{ run: RunDto }>(`/api/projects/${pid}/runs`, planId ? { planId } : undefined),
  // --- adım adım kodlama ---
  getStepPlan: (pid: string) => api<{ stepPlan: StepPlanDto | null }>(`/api/projects/${pid}/step-plan`),
  createStepPlan: (pid: string) => post<{ stepPlan: StepPlanDto }>(`/api/projects/${pid}/step-plan`),
  cancelStepPlan: (pid: string) => api<{ stepPlan: null }>(`/api/projects/${pid}/step-plan`, { method: "DELETE" }),
  stopRun: (pid: string, rid: string) => post<{ run: RunDto }>(`/api/projects/${pid}/runs/${rid}/stop`),
  runFiles: (pid: string, rid: string) => api<{ files: ChangedFile[] }>(`/api/projects/${pid}/runs/${rid}/files`),
  runDiff: (pid: string, rid: string, path: string) =>
    api<{ path: string; diff: string; truncated: boolean }>(`/api/projects/${pid}/runs/${rid}/diff?path=${encodeURIComponent(path)}`),
  acceptRun: (pid: string, rid: string, nodeIds: string[], force = false) =>
    post<AcceptResult>(`/api/projects/${pid}/runs/${rid}/accept`, { nodeIds, ...(force ? { force: true } : {}) }),
  // --- Faz 5: test aşaması ---
  listTests: (pid: string) => api<{ tests: TestRunDto[]; health: TestHealthDto }>(`/api/projects/${pid}/tests`),
  startTest: (pid: string, runId?: string) => post<{ test: TestRunDto }>(`/api/projects/${pid}/tests`, runId ? { runId } : undefined),
  stopTest: (pid: string, tid: string) => post<{ test: TestRunDto }>(`/api/projects/${pid}/tests/${tid}/stop`),
  testStreamUrl: (pid: string, tid: string, offset: number) => `/api/projects/${pid}/tests/${tid}/stream?offset=${offset}`,
  manualChecks: (pid: string, versionId: string) => api<{ versionId: string; checks: ManualCheckDto[] }>(`/api/projects/${pid}/manual-checks?versionId=${encodeURIComponent(versionId)}`),
  setManualChecked: (pid: string, cid: string, checked: boolean) =>
    api<{ check: ManualCheckDto }>(`/api/projects/${pid}/manual-checks/${cid}`, { method: "PATCH", body: JSON.stringify({ checked }) }),
  revertRun: (pid: string, rid: string) => post<{ run: RunDto }>(`/api/projects/${pid}/runs/${rid}/revert`),
  streamUrl: (pid: string, rid: string, offset: number) => `/api/projects/${pid}/runs/${rid}/stream?offset=${offset}`,

  listProjects: (q?: string) =>
    api<{ projects: ProjectDto[] }>(`/api/projects${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  createProject: (title: string, description: string) =>
    post<{ project: ProjectDto }>("/api/projects", { title, description }),
  getProject: (id: string) => api<ProjectDetailDto>(`/api/projects/${id}`),
  renameProject: (id: string, title: string, description?: string) =>
    api<{ project: ProjectDto }>(`/api/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title, description }),
    }),
  deleteProject: (id: string) => api<{ deleted: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
  iterate: (id: string, userInput: string) =>
    post<{ draft: DraftDto }>(`/api/projects/${id}/iterate`, { userInput }),
  acceptDraft: (id: string, approvedRemovals: string[]) =>
    post<{ version: VersionDto }>(`/api/projects/${id}/draft/accept`, { approvedRemovals }),
  rejectDraft: (id: string) => api<{ rejected: boolean }>(`/api/projects/${id}/draft`, { method: "DELETE" }),
  revert: (id: string, versionNumber: number) =>
    post<{ version: VersionDto }>(`/api/projects/${id}/revert`, { versionNumber }),
  progress: (id: string) =>
    api<{ busy: boolean; stage?: string; elapsedMs?: number }>(`/api/projects/${id}/progress`),
  startClarify: (id: string, userInput: string) =>
    post<{ session: ClarifySessionDto }>(`/api/projects/${id}/clarify`, { userInput }),
  answerClarify: (id: string, sid: string, answers: { questionId: string; answer: string }[]) =>
    post<{ session: ClarifySessionDto }>(`/api/projects/${id}/clarify/${sid}/answer`, { answers }),
  commitClarify: (id: string, sid: string) =>
    post<{ draft: DraftDto; session: ClarifySessionDto }>(`/api/projects/${id}/clarify/${sid}/commit`),
  cancelClarify: (id: string, sid: string) =>
    api<{ cancelled: boolean }>(`/api/projects/${id}/clarify/${sid}`, { method: "DELETE" }),
  analyze: (id: string) => post<{ analysis: AnalysisDto }>(`/api/projects/${id}/analyze`),
  suggest: (id: string) => post<{ suggestions: SuggestionDto[] }>(`/api/projects/${id}/suggest`),
  applySuggestion: (id: string, sid: string) =>
    post<{ draft: DraftDto }>(`/api/projects/${id}/suggestions/${sid}`),
  applySuggestionsBatch: (id: string, suggestionIds: string[]) =>
    post<{ draft: DraftDto }>(`/api/projects/${id}/suggestions/batch`, { suggestionIds }),
  dismissSuggestion: (id: string, sid: string) =>
    api<{ updated: boolean }>(`/api/projects/${id}/suggestions/${sid}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "dismissed" }),
    }),
  generatePrompt: (id: string, format: PromptFormat, range?: { fromVersion: number; toVersion: number }) =>
    post<{ prompt: PromptDto }>(`/api/projects/${id}/generate-prompt`, { format, ...(format === "delta" ? range : {}) }),
  editProject: (id: string, ops: Op[]) => post<{ version: VersionDto }>(`/api/projects/${id}/edit`, { ops }),
  exportUrl: (id: string) => `/api/projects/${id}/export`,
  importProject: (fileText: string) =>
    api<{ project: { id: string; title: string; versions: number } }>("/api/projects/import", { method: "POST", body: fileText }),
  diff: (id: string, from: number, to: number) =>
    api<{ from: number; to: number; diff: ProjectDiff }>(
      `/api/projects/${id}/diff?from=${from}&to=${to}`
    ),
  getSettings: () => api<{ settings: SettingsDto }>("/api/settings"),
  saveSettings: (s: Settings) =>
    api<{ settings: SettingsDto }>("/api/settings", { method: "PUT", body: JSON.stringify(s) }),
  testSettings: (s: Settings) =>
    post<{ ok: boolean; latencyMs: number; reply?: string; error?: string }>("/api/settings/test", s),
};

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
