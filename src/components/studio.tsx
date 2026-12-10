"use client";

import { useEffect, useState } from "react";
import { FolderKanban, CheckCircle2, AlertTriangle } from "lucide-react";
import Sidebar from "./sidebar";
import TopBar from "./topbar";
import FlowMap from "./flow-map";
import StructureView from "./structure-view";
import RightPanel from "./right-panel";
import Dashboard from "./dashboard";
import SettingsModal from "./settings-modal";
import AppearanceModal from "./appearance-modal";
import { BusyText, Button, EmptyState, Field, Input, Modal, Spinner, Textarea } from "./ui";
import type { StudioApi } from "./use-studio";

export type { RightTab, BusyState } from "./use-studio";

/** Klasik kabuk: bugünkü ekran. Durum ve eylemler useStudio kancasından gelir (app-root.tsx çağırır). */
export default function Studio({ s }: { s: StudioApi }) {
  const {
    projects, search, setSearch, projectId, detail, versionNumber, setVersionNumber, view, setView, busy, toast,
    selectedNodeId, setSelectedNodeId, rightTab, setRightTab, settingsOpen, setSettingsOpen, newProjectOpen, setNewProjectOpen,
    showRemoved, setShowRemoved, approvedRemovals, setApprovedRemovals, setEditNodes, codingIds, openProject,
    handleCloseProject, handleStartClarify, handleAnswerClarify, handleCommitClarify, handleAcceptDraft, handleRejectDraft,
    handleRevert, handleCancelClarify, handleAnalyze, handleSuggest, handleGeneratePrompt, handleApplySuggestionsBatch,
    handleDismissSuggestion, handleSaveEdit, handleCodingNodes, handleCodeAccepted, handleTestsChanged, handleExport,
    handleImport, handleCreateProject, handleDeleteProject, versions, canEdit, baseNodes, workNodes, pendingCount,
    titleInvalid, draftVersion, previewingDraft, mapVersion, mapPrev, latestVersion, draft,
  } = s;
  const [appearanceOpen, setAppearanceOpen] = useState(false);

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
          onOpenAppearance={() => setAppearanceOpen(true)}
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
      <AppearanceModal open={appearanceOpen} onOpenChange={setAppearanceOpen} />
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
