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

export const clientApi = {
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
