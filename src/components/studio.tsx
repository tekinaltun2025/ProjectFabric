"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderKanban, CheckCircle2, AlertTriangle } from "lucide-react";
import type { ProjectDetailDto, ProjectDto, VersionDto } from "@/lib/dto";
import { emptyStructure, type PromptFormat, type StructureNode } from "@/lib/types";
import { nodesToOps } from "@/lib/edit-ops";
import { resolveStructure } from "@/lib/ops";
import { computeProjectDiff } from "@/lib/diff";
import { clientApi } from "@/lib/client-api";
import Sidebar from "./sidebar";
import TopBar from "./topbar";
import FlowMap from "./flow-map";
import StructureView from "./structure-view";
import RightPanel from "./right-panel";
import Dashboard from "./dashboard";
import SettingsModal from "./settings-modal";
import { BusyText, Button, EmptyState, Field, Input, Modal, Spinner, Textarea } from "./ui";

export type RightTab = "detail" | "analysis" | "suggestions" | "prompt" | "code";
export type BusyState = { action: string; message: string; startedAt: number; stage?: string } | null;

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
  // Taslaktaki silme önerilerinden kullanıcının onayladıkları ("node:<id>"); varsayılan: hiçbiri.
  const [approvedRemovals, setApprovedRemovals] = useState<string[]>([]);
  // U-01: düğümlerin çalışma kopyası (null = bekleyen düzenleme yok). Yalnız son sürüm düzenlenir.
  const [editNodes, setEditNodes] = useState<StructureNode[] | null>(null);
  // Faz 4: kodlama çalışırken işlenen düğümler (haritada "yazılıyor" rozeti).
  const [codingIds, setCodingIds] = useState<string[]>([]);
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
    setCodingIds([]);
    refreshProjects(search || undefined);
  }, [refreshProjects, search]);

  /** İşi çalıştırır; başarılıysa true döner (çağıran, örn. kutudaki metni yalnız başarıda temizler). */
  async function run(action: string, message: string, fn: () => Promise<void>): Promise<boolean> {
    setBusy({ action, message, startedAt: Date.now() });
    try {
      await fn();
      return true;
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  // C-07: iş sürerken sunucudan aşama bilgisini birkaç saniyede bir sor (yeni altyapı yok, düz GET).
  const busyStart = busy?.startedAt ?? null;
  useEffect(() => {
    if (busyStart === null || !projectId) return;
    let alive = true;
    const poll = async () => {
      try {
        const pr = await clientApi.progress(projectId);
        if (alive && pr.busy && pr.stage) setBusy((b) => (b && b.startedAt === busyStart ? { ...b, stage: pr.stage } : b));
      } catch {
        // aşama bilgisi isteğe bağlı; sessizce geç
      }
    };
    const t = setInterval(poll, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [busyStart, projectId]);

  const handleStartClarify = async (text: string): Promise<boolean> => {
    if (!projectId) return false;
    return run("clarify", "Model eklemenizi inceliyor ve netleştirme soruları hazırlıyor…", async () => {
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
    run("commit", "Ekleme işleniyor ve taslak sürüm hazırlanıyor…", async () => {
      await clientApi.commitClarify(projectId, sid);
      await showFreshDraft(projectId);
    });
  };

  /** Yeni taslak geldi: son sürümde kal, haritada taslak farkı görünsün. */
  const showFreshDraft = async (id: string) => {
    const d = await refreshDetail(id);
    setVersionNumber(d.project.currentVersionNumber);
    setSelectedNodeId(null);
    setRightTab("detail");
    notify("ok", "Taslak hazır. Farkı haritada inceleyin; Kabul et ya da Reddet.");
  };

  const handleAcceptDraft = () => {
    if (!projectId || !detail?.draft) return;
    run("accept", "Taslak kabul ediliyor…", async () => {
      const { version } = await clientApi.acceptDraft(projectId, approvedRemovals);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", `Taslak kabul edildi → v${version.versionNumber}.`);
    });
  };

  const handleRejectDraft = () => {
    if (!projectId || !detail?.draft) return;
    run("reject", "Taslak reddediliyor…", async () => {
      await clientApi.rejectDraft(projectId);
      await refreshDetail(projectId);
      notify("ok", "Taslak reddedildi; hiçbir sürüm yazılmadı.");
    });
  };

  const handleRevert = (n: number) => {
    if (!projectId) return;
    if (!confirm(`v${n} yapısı yeni bir sürüm olarak kopyalansın mı? Geçmiş silinmez.`)) return;
    run("revert", `v${n} sürümüne dönülüyor…`, async () => {
      const { version } = await clientApi.revert(projectId, n);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", `v${n} yapısı v${version.versionNumber} olarak kopyalandı.`);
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

  const handleGeneratePrompt = (format: PromptFormat, range?: { fromVersion: number; toVersion: number }) => {
    if (!projectId) return;
    run("prompt", "Geliştirme promptu derleniyor…", async () => {
      try {
        await clientApi.generatePrompt(projectId, format, range);
      } catch (err) {
        // "Herşey" kısmen tamamlanmış olabilir: kaydedilen bölümler görünsün, hata yine bildirilsin.
        await refreshDetail(projectId).catch(() => undefined);
        throw err;
      }
      await refreshDetail(projectId);
      setRightTab("prompt");
      notify("ok", "Prompt üretildi.");
    });
  };

  const handleApplySuggestionsBatch = (sids: string[]) => {
    if (!projectId || sids.length === 0) return;
    run("apply", `${sids.length} öneri işleniyor ve taslak sürüm hazırlanıyor…`, async () => {
      await clientApi.applySuggestionsBatch(projectId, sids);
      await showFreshDraft(projectId);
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

  const handleSaveEdit = () => {
    if (!projectId || !editNodes || !latestVersion) return;
    const ops = nodesToOps(latestVersion.structure.nodes, editNodes);
    if (ops.length === 0) return setEditNodes(null);
    run("edit", "Elle düzenleme kaydediliyor…", async () => {
      const { version } = await clientApi.editProject(projectId, ops);
      setEditNodes(null);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", `Düzenleme kaydedildi → v${version.versionNumber} (${version.userInput.replace("[Elle düzenleme] ", "")}).`);
    });
  };

  const handleCodingNodes = useCallback((ids: string[]) => setCodingIds((prev) => (prev.length === ids.length && prev.every((x, i) => x === ids[i]) ? prev : ids)), []);

  /** "Kabul et" sonrası: yeni sürüm yazıldıysa detay ve liste tazelenir, harita yeni sürüme geçer. */
  const handleCodeAccepted = async (versionNumber: number | null, message?: string) => {
    if (!projectId) return;
    try {
      const d = await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      if (versionNumber !== null) {
        setVersionNumber(d.project.currentVersionNumber);
        setSelectedNodeId(null);
        notify("ok", `Kabul edildi → v${versionNumber}. ${message ?? 'Tamamlanan düğümler "yapıldı" oldu.'}`);
      } else notify("ok", "Kabul edildi; işaretli düğüm olmadığı için yeni sürüm yazılmadı.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  /** Test çalıştırması bitti / geri alındı: "testler kalıyor" ve "bozuldu" bilgisi (detay + dashboard) tazelenir. */
  const handleTestsChanged = useCallback(async () => {
    if (!projectId) return;
    try {
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
    } catch {
      // bilgi amaçlı; sessizce geç
    }
  }, [projectId, refreshDetail, refreshProjects, search]);

  const handleExport = (id: string) => {
    // Çerezle kimlik doğrulanan düz GET; tarayıcı dosyayı Content-Disposition ile indirir.
    const a = document.createElement("a");
    a.href = clientApi.exportUrl(id);
    a.click();
  };

  const handleImport = async (file: File) => {
    try {
      const { project } = await clientApi.importProject(await file.text());
      await refreshProjects(search || undefined);
      notify("ok", `"${project.title}" içe aktarıldı (${project.versions} sürüm). Yeni proje olarak eklendi.`);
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

  // Taslak varken harita, taslağı "sürüm", son sürümü "önceki" gibi gösterir; fark seçili silmelere göre hesaplanır.
  const draft = detail?.draft ?? null;
  useEffect(() => setApprovedRemovals([]), [draft?.id]);
  // Bekleyen elle düzenleme, proje/sürüm/taslak değişince bırakılır (yalnız son sürüm düzenlenebilir).
  useEffect(() => setEditNodes(null), [projectId, versionNumber, draft?.id]);
  const canEdit = !!latestVersion && !draft && currentVersion?.id === latestVersion.id;
  const baseNodes = latestVersion?.structure.nodes ?? [];
  const workNodes = editNodes ?? baseNodes;
  const pendingCount = canEdit && editNodes ? nodesToOps(baseNodes, editNodes).length : 0;
  const titleInvalid = !!editNodes && editNodes.some((n) => !n.title.trim());
  const draftVersion = useMemo<VersionDto | null>(() => {
    if (!draft || !detail) return null;
    const base = versions.find((v) => v.id === draft.baseVersionId) ?? null;
    const structure = resolveStructure(base?.structure ?? emptyStructure(detail.project.title), draft.patch, new Set(approvedRemovals), detail.project.title);
    return {
      id: `draft-${draft.id}`,
      projectId: draft.projectId,
      versionNumber: draft.baseVersionNumber + 1,
      userInput: draft.userInput,
      structure,
      diff: computeProjectDiff(base?.structure ?? null, structure),
      changeSummary: draft.changeSummary,
      createdAt: draft.createdAt,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, approvedRemovals, detail?.project.title]);
  const previewingDraft = !!draftVersion && (!latestVersion || versionNumber === latestVersion.versionNumber);
  const mapVersion = previewingDraft ? draftVersion : currentVersion;
  const mapPrev = previewingDraft ? latestVersion : prevVersion;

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
        onExportProject={handleExport}
        onImportProject={handleImport}
        projectTitle={detail?.project.title ?? null}
        versions={versions}
        selectedVersion={versionNumber}
        onSelectVersion={(n) => {
          setVersionNumber(n);
          setSelectedNodeId(null);
        }}
        hasDraft={!!draft}
        onRevert={handleRevert}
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
            {detail?.testHealth.failing && (
              <div className="absolute bottom-2 left-2 z-20 flex max-w-[70%] items-center gap-2 rounded-md border border-removed/40 bg-panel px-3 py-1.5 text-xs text-removed shadow-lg" data-testid="tests-failing-banner">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Testler kalıyor (son test: {detail.testHealth.lastRun?.statusLabel}).
                  {detail.testHealth.nodeLevel
                    ? detail.testHealth.brokenNodeIds.length > 0
                      ? ` ${detail.testHealth.brokenNodeIds.length} doğrulanmış düğüm bozuldu.`
                      : " Doğrulanmış bir düğümün testi kalmıyor."
                    : " Düğüm düzeyi bilgi için Kodla sekmesinde JUnit sonuç dosyasını tanımlayın."}
                </span>
              </div>
            )}
            {!detail ? (
              <Dashboard projects={projects} onOpen={openProject} onNew={() => setNewProjectOpen(true)} />
            ) : !mapVersion ? (
              <EmptyState
                icon={<FolderKanban className="h-10 w-10" />}
                title="Bu projenin henüz versiyonu yok"
                hint="Sağdaki 'Projeye Ekleme Yap' kutusuna ilk fikrinizi yazın; model netleştirme soruları sorsun, 'Ekleme Tamam' ile v1'i başlatın."
              />
            ) : view === "map" ? (
              <FlowMap
                version={mapVersion}
                prevVersion={mapPrev}
                isDraft={previewingDraft}
                showRemoved={showRemoved}
                onToggleRemoved={() => setShowRemoved((v) => !v)}
                selectedNodeId={selectedNodeId}
                codingIds={codingIds}
                brokenIds={detail?.testHealth.brokenNodeIds ?? []}
                onSelectNode={(id) => {
                  setSelectedNodeId(id);
                  setRightTab("detail");
                }}
              />
            ) : (
              <StructureView
                versions={previewingDraft && draftVersion ? [...versions, draftVersion] : versions}
                currentVersionNumber={previewingDraft && draftVersion ? draftVersion.versionNumber : versionNumber}
                brokenIds={detail?.testHealth.brokenNodeIds ?? []}
              />
            )}

            {busy && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-bg/75 backdrop-blur-[2px]">
                <Spinner className="h-8 w-8 text-accent2" />
                <p className="max-w-md text-center text-sm text-muted">
                  <BusyText message={busy.message} startedAt={busy.startedAt} stage={busy.stage} />
                </p>
              </div>
            )}
          </main>

          <RightPanel
            detail={detail}
            currentVersion={mapVersion}
            prevVersion={mapPrev}
            latestVersion={latestVersion}
            draftPreview={draftVersion}
            approvedRemovals={approvedRemovals}
            onToggleRemoval={(key) => setApprovedRemovals((a) => (a.includes(key) ? a.filter((k) => k !== key) : [...a, key]))}
            onAcceptDraft={handleAcceptDraft}
            onRejectDraft={handleRejectDraft}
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
            canEdit={canEdit}
            workNodes={workNodes}
            baseNodes={baseNodes}
            pendingCount={pendingCount}
            titleInvalid={titleInvalid}
            onChangeNodes={setEditNodes}
            onSelectNode={setSelectedNodeId}
            onSaveEdit={handleSaveEdit}
            onDiscardEdit={() => setEditNodes(null)}
            codingActive={codingIds.length > 0}
            onCodingNodes={handleCodingNodes}
            onCodeAccepted={handleCodeAccepted}
            onTestsChanged={handleTestsChanged}
            brokenIds={detail?.testHealth.brokenNodeIds ?? []}
            onOpenSettings={() => setSettingsOpen(true)}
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
