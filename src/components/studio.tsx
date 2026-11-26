"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderKanban, CheckCircle2, AlertTriangle } from "lucide-react";
import type { ProjectDetailDto, ProjectDto } from "@/lib/dto";
import type { PromptFormat } from "@/lib/types";
import { clientApi } from "@/lib/client-api";
import Sidebar from "./sidebar";
import TopBar from "./topbar";
import FlowMap from "./flow-map";
import StructureView from "./structure-view";
import RightPanel from "./right-panel";
import SettingsModal from "./settings-modal";
import { Button, EmptyState, Field, Input, Modal, Spinner, Textarea } from "./ui";

export type RightTab = "detail" | "analysis" | "suggestions" | "prompt";
export type BusyState = { action: string; message: string } | null;

export default function Studio() {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [search, setSearch] = useState("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProjectDetailDto | null>(null);
  const [versionNumber, setVersionNumber] = useState(0);
  const [view, setView] = useState<"map" | "tree">("map");
  const [busy, setBusy] = useState<BusyState>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>("detail");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [showRemoved, setShowRemoved] = useState(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), kind === "err" ? 8000 : 4000);
  }, []);

  const refreshProjects = useCallback(async (q?: string) => {
    try {
      const { projects } = await clientApi.listProjects(q);
      setProjects(projects);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  }, [notify]);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    const t = setTimeout(() => refreshProjects(search || undefined), 250);
    return () => clearTimeout(t);
  }, [search, refreshProjects]);

  const openProject = useCallback(async (id: string) => {
    try {
      const d = await clientApi.getProject(id);
      setProjectId(id);
      setDetail(d);
      setVersionNumber(d.project.currentVersionNumber);
      setSelectedNodeId(null);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  }, [notify]);

  const refreshDetail = useCallback(async (id: string) => {
    const d = await clientApi.getProject(id);
    setDetail(d);
    return d;
  }, []);

  const handleCloseProject = useCallback(() => {
    setProjectId(null);
    setDetail(null);
    setVersionNumber(0);
    setSelectedNodeId(null);
    setRightTab("detail");
    refreshProjects(search || undefined);
  }, [refreshProjects, search]);

  async function run(action: string, message: string, fn: () => Promise<void>) {
    setBusy({ action, message });
    try {
      await fn();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const handleStartClarify = (text: string) => {
    if (!projectId) return;
    run("clarify", "Model eklemenizi inceliyor ve netleştirme soruları hazırlıyor…", async () => {
      await clientApi.startClarify(projectId, text);
      await refreshDetail(projectId);
      setRightTab("detail");
      notify("ok", "Netleştirme başladı — soruları yanıtlayın, hazır olduğunuzda 'Ekleme Tamam'a basın.");
    });
  };

  const handleAnswerClarify = (answers: { questionId: string; answer: string }[]) => {
    if (!projectId || !detail?.clarify) return;
    const sid = detail.clarify.id;
    run("clarify-answer", "Yanıtlarınız işleniyor…", async () => {
      await clientApi.answerClarify(projectId, sid, answers);
      await refreshDetail(projectId);
    });
  };

  const handleCommitClarify = () => {
    if (!projectId || !detail?.clarify) return;
    const sid = detail.clarify.id;
    run("commit", "Son hali kabul ediliyor ve yeni versiyon üretiliyor…", async () => {
      const { version } = await clientApi.commitClarify(projectId, sid);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", `Ekleme kabul edildi → v${version.versionNumber}. Fark haritada vurgulanıyor.`);
    });
  };

  const handleCancelClarify = async () => {
    if (!projectId || !detail?.clarify) return;
    try {
      await clientApi.cancelClarify(projectId, detail.clarify.id);
      await refreshDetail(projectId);
      notify("ok", "Netleştirme iptal edildi.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleAnalyze = () => {
    if (!projectId) return;
    run("analyze", "Proje eleştirel mimar gözüyle analiz ediliyor…", async () => {
      await clientApi.analyze(projectId);
      await refreshDetail(projectId);
      setRightTab("analysis");
      notify("ok", "Analiz raporu hazır.");
    });
  };

  const handleSuggest = () => {
    if (!projectId) return;
    run("suggest", "Geliştirme önerileri üretiliyor…", async () => {
      await clientApi.suggest(projectId);
      await refreshDetail(projectId);
      setRightTab("suggestions");
      notify("ok", "Öneriler hazır.");
    });
  };

  const handleGeneratePrompt = (format: PromptFormat) => {
    if (!projectId) return;
    run("prompt", "Geliştirme promptu derleniyor…", async () => {
      await clientApi.generatePrompt(projectId, format);
      await refreshDetail(projectId);
      setRightTab("prompt");
      notify("ok", "Prompt üretildi.");
    });
  };

  const handleApplySuggestionsBatch = (sids: string[]) => {
    if (!projectId || sids.length === 0) return;
    run("apply", `${sids.length} öneri toplu uygulanıyor ve yeni versiyon üretiliyor…`, async () => {
      const { version } = await clientApi.applySuggestionsBatch(projectId, sids);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      notify("ok", `${sids.length} öneri toplu uygulandı → v${version.versionNumber}.`);
    });
  };

  const handleDismissSuggestion = async (sid: string) => {
    if (!projectId) return;
    try {
      await clientApi.dismissSuggestion(projectId, sid);
      await refreshDetail(projectId);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateProject = async (title: string, description: string) => {
    try {
      const { project } = await clientApi.createProject(title, description);
      await refreshProjects();
      setNewProjectOpen(false);
      await openProject(project.id);
      notify("ok", "Proje oluşturuldu. İlk eklemenizi yaparak v1'i başlatın.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteProject = async (id: string) => {
    const p = projects.find((x) => x.id === id);
    if (!confirm(`"${p?.title ?? id}" projesi ve tüm versiyonları silinsin mi?`)) return;
    try {
      await clientApi.deleteProject(id);
      if (projectId === id) {
        setProjectId(null);
        setDetail(null);
        setVersionNumber(0);
      }
      await refreshProjects(search || undefined);
      notify("ok", "Proje silindi.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  const versions = detail?.versions ?? [];
  const currentVersion = versions.find((v) => v.versionNumber === versionNumber) ?? null;
  const prevVersion = versions.find((v) => v.versionNumber === versionNumber - 1) ?? null;
  const latestVersion = versions.length > 0 ? versions[versions.length - 1] : null;

  return (
    <div className="flex h-screen overflow-hidden bg-bg text-fg">
      <Sidebar
        projects={projects}
        search={search}
        onSearch={setSearch}
        projectId={projectId}
        onSelectProject={openProject}
        onCloseProject={handleCloseProject}
        onNewProject={() => setNewProjectOpen(true)}
        onDeleteProject={handleDeleteProject}
        projectTitle={detail?.project.title ?? null}
        versions={versions}
        selectedVersion={versionNumber}
        onSelectVersion={(n) => {
          setVersionNumber(n);
          setSelectedNodeId(null);
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          project={detail?.project ?? null}
          versions={versions}
          versionNumber={versionNumber}
          onVersionChange={(n) => {
            setVersionNumber(n);
            setSelectedNodeId(null);
          }}
          view={view}
          onViewChange={setView}
          onAnalyze={handleAnalyze}
          onSuggest={handleSuggest}
          onPrompt={() => setRightTab("prompt")}
          onOpenSettings={() => setSettingsOpen(true)}
          busyAction={busy?.action ?? null}
          canAct={!!latestVersion}
        />

        <div className="flex min-h-0 flex-1">
          <main className="relative min-w-0 flex-1">
            {!detail || !currentVersion ? (
              <EmptyState
                icon={<FolderKanban className="h-10 w-10" />}
                title={detail ? "Bu projenin henüz versiyonu yok" : "Bir proje seçin veya yeni proje oluşturun"}
                hint={
                  detail
                    ? "Sağdaki 'Projeye Ekleme Yap' kutusuna ilk fikrinizi yazın; model netleştirme soruları sorsun, 'Ekleme Tamam' ile v1'i başlatın."
                    : "Soldaki 'Yeni Proje' butonuyla başlayın. Her ekleme, netleştirme sorularının ardından projeyi yeni bir versiyona taşır."
                }
              />
            ) : view === "map" ? (
              <FlowMap
                version={currentVersion}
                prevVersion={prevVersion}
                showRemoved={showRemoved}
                onToggleRemoved={() => setShowRemoved((v) => !v)}
                selectedNodeId={selectedNodeId}
                onSelectNode={(id) => {
                  setSelectedNodeId(id);
                  setRightTab("detail");
                }}
              />
            ) : (
              <StructureView versions={versions} currentVersionNumber={versionNumber} />
            )}

            {busy && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-bg/75 backdrop-blur-[2px]">
                <Spinner className="h-8 w-8 text-accent2" />
                <p className="text-sm text-muted">{busy.message}</p>
              </div>
            )}
          </main>

          <RightPanel
            detail={detail}
            currentVersion={currentVersion}
            prevVersion={prevVersion}
            latestVersion={latestVersion}
            selectedNodeId={selectedNodeId}
            tab={rightTab}
            onTabChange={setRightTab}
            onStartClarify={handleStartClarify}
            onAnswerClarify={handleAnswerClarify}
            onCommitClarify={handleCommitClarify}
            onCancelClarify={handleCancelClarify}
            busy={busy}
            onApplySuggestionsBatch={handleApplySuggestionsBatch}
            onDismissSuggestion={handleDismissSuggestion}
            onGeneratePrompt={handleGeneratePrompt}
          />
        </div>
      </div>

      <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
      <NewProjectModal open={newProjectOpen} onOpenChange={setNewProjectOpen} onCreate={handleCreateProject} />

      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex max-w-md items-start gap-2 rounded-lg border px-4 py-3 text-sm shadow-xl animate-fade-in-up ${
            toast.kind === "ok" ? "border-added/40 bg-panel text-fg" : "border-removed/50 bg-panel text-fg"
          }`}
        >
          {toast.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-added" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-removed" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}

function NewProjectModal({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreate: (title: string, description: string) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle("");
      setDescription("");
    }
  }, [open]);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Yeni Proje">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim()) return;
          setSaving(true);
          await onCreate(title, description);
          setSaving(false);
        }}
      >
        <Field label="Proje Başlığı">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="örn. Kira Takip Platformu" autoFocus />
        </Field>
        <Field label="Kısa Açıklama (isteğe bağlı)">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Projenin amacı…" />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          <Button type="submit" variant="primary" busy={saving} disabled={!title.trim()}>Oluştur</Button>
        </div>
      </form>
    </Modal>
  );
}
