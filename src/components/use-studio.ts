"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectDetailDto, ProjectDto, VersionDto } from "@/lib/dto";
import { emptyStructure, type PromptFormat, type StructureNode } from "@/lib/types";
import { nodesToOps } from "@/lib/edit-ops";
import { resolveStructure } from "@/lib/ops";
import { computeProjectDiff } from "@/lib/diff";
import { clientApi } from "@/lib/client-api";

export type RightTab = "detail" | "analysis" | "suggestions" | "prompt" | "code";
export type BusyState = { action: string; message: string; startedAt: number; stage?: string } | null;
export type ConfirmKind = "revert" | "delete";
export type ConfirmFn = (message: string, kind: ConfirmKind) => boolean | Promise<boolean>;

/** Kullanıcıya gösterilen eylem ve durum iletileri. Klasik ve yeni tasarım kendi dilini verir (tasarım belgesi Bölüm 5). */
export interface StudioTexts {
  busyClarify: string;
  clarifyStarted: string;
  busyAnswer: string;
  busyCommit: string;
  draftReady: string;
  busyAccept: string;
  accepted: (n: number) => string;
  busyReject: string;
  rejected: string;
  confirmRevert: (n: number) => string;
  busyRevert: (n: number) => string;
  reverted: (n: number, newN: number) => string;
  clarifyCancelled: string;
  busyAnalyze: string;
  analyzed: string;
  busySuggest: string;
  suggested: string;
  busyPrompt: string;
  prompted: string;
  busyApply: (count: number) => string;
  busyEdit: string;
  edited: (n: number, summary: string) => string;
  codeAccepted: (n: number, message?: string) => string;
  codeAcceptedNoVersion: string;
  imported: (title: string, versions: number) => string;
  created: string;
  confirmDelete: (title: string) => string;
  deleted: string;
  renamed: string;
}

export const KLASIK_TEXTS: StudioTexts = {
  busyClarify: "Model eklemenizi inceliyor ve netleştirme soruları hazırlıyor…",
  clarifyStarted: "Netleştirme başladı — soruları yanıtlayın, hazır olduğunuzda 'Ekleme Tamam'a basın.",
  busyAnswer: "Yanıtlarınız işleniyor…",
  busyCommit: "Ekleme işleniyor ve taslak sürüm hazırlanıyor…",
  draftReady: "Taslak hazır. Farkı haritada inceleyin; Kabul et ya da Reddet.",
  busyAccept: "Taslak kabul ediliyor…",
  accepted: (n) => `Taslak kabul edildi → v${n}.`,
  busyReject: "Taslak reddediliyor…",
  rejected: "Taslak reddedildi; hiçbir sürüm yazılmadı.",
  confirmRevert: (n) => `v${n} yapısı yeni bir sürüm olarak kopyalansın mı? Geçmiş silinmez.`,
  busyRevert: (n) => `v${n} sürümüne dönülüyor…`,
  reverted: (n, newN) => `v${n} yapısı v${newN} olarak kopyalandı.`,
  clarifyCancelled: "Netleştirme iptal edildi.",
  busyAnalyze: "Proje eleştirel mimar gözüyle analiz ediliyor…",
  analyzed: "Analiz raporu hazır.",
  busySuggest: "Geliştirme önerileri üretiliyor…",
  suggested: "Öneriler hazır.",
  busyPrompt: "Geliştirme promptu derleniyor…",
  prompted: "Prompt üretildi.",
  busyApply: (count) => `${count} öneri işleniyor ve taslak sürüm hazırlanıyor…`,
  busyEdit: "Elle düzenleme kaydediliyor…",
  edited: (n, summary) => `Düzenleme kaydedildi → v${n} (${summary}).`,
  codeAccepted: (n, message) => `Kabul edildi → v${n}. ${message ?? 'Tamamlanan düğümler "yapıldı" oldu.'}`,
  codeAcceptedNoVersion: "Kabul edildi; işaretli düğüm olmadığı için yeni sürüm yazılmadı.",
  imported: (title, versions) => `"${title}" içe aktarıldı (${versions} sürüm). Yeni proje olarak eklendi.`,
  created: "Proje oluşturuldu. İlk eklemenizi yaparak v1'i başlatın.",
  confirmDelete: (title) => `"${title}" projesi ve tüm versiyonları silinsin mi?`,
  deleted: "Proje silindi.",
  renamed: "Proje yeniden adlandırıldı.",
};

/**
 * Ana ekranın durum ve eylem mantığı. Klasik kabuk (studio.tsx) ve yeni kabuk (yeni/kabuk.tsx) aynı kancayı kullanır;
 * mantık tek yerde durur, iki kabuk yalnız çizimi yapar.
 */
export function useStudio({ texts = KLASIK_TEXTS }: { texts?: StudioTexts } = {}) {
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
  // Onay sorusu: varsayılan tarayıcı confirm'ü; yeni tasarım kendi diyaloğunu bağlar (setConfirm).
  const confirmRef = useRef<ConfirmFn>((m) => confirm(m));
  const setConfirm = useCallback((fn: ConfirmFn | null) => { confirmRef.current = fn ?? ((m) => confirm(m)); }, []);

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
    return run("clarify", texts.busyClarify, async () => {
      await clientApi.startClarify(projectId, text);
      await refreshDetail(projectId);
      setRightTab("detail");
      if (texts.clarifyStarted) notify("ok", texts.clarifyStarted);
    });
  };

  const handleAnswerClarify = (answers: { questionId: string; answer: string }[]) => {
    if (!projectId || !detail?.clarify) return;
    const sid = detail.clarify.id;
    run("clarify-answer", texts.busyAnswer, async () => {
      await clientApi.answerClarify(projectId, sid, answers);
      await refreshDetail(projectId);
    });
  };

  const handleCommitClarify = () => {
    if (!projectId || !detail?.clarify) return;
    const sid = detail.clarify.id;
    run("commit", texts.busyCommit, async () => {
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
    if (texts.draftReady) notify("ok", texts.draftReady);
  };

  const handleAcceptDraft = () => {
    if (!projectId || !detail?.draft) return;
    run("accept", texts.busyAccept, async () => {
      const { version } = await clientApi.acceptDraft(projectId, approvedRemovals);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", texts.accepted(version.versionNumber));
    });
  };

  const handleRejectDraft = () => {
    if (!projectId || !detail?.draft) return;
    run("reject", texts.busyReject, async () => {
      await clientApi.rejectDraft(projectId);
      await refreshDetail(projectId);
      notify("ok", texts.rejected);
    });
  };

  const handleRevert = async (n: number) => {
    if (!projectId) return;
    if (!(await confirmRef.current(texts.confirmRevert(n), "revert"))) return;
    run("revert", texts.busyRevert(n), async () => {
      const { version } = await clientApi.revert(projectId, n);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", texts.reverted(n, version.versionNumber));
    });
  };

  const handleCancelClarify = async () => {
    if (!projectId || !detail?.clarify) return;
    try {
      await clientApi.cancelClarify(projectId, detail.clarify.id);
      await refreshDetail(projectId);
      notify("ok", texts.clarifyCancelled);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleAnalyze = () => {
    if (!projectId) return;
    run("analyze", texts.busyAnalyze, async () => {
      await clientApi.analyze(projectId);
      await refreshDetail(projectId);
      setRightTab("analysis");
      notify("ok", texts.analyzed);
    });
  };

  const handleSuggest = () => {
    if (!projectId) return;
    run("suggest", texts.busySuggest, async () => {
      await clientApi.suggest(projectId);
      await refreshDetail(projectId);
      setRightTab("suggestions");
      notify("ok", texts.suggested);
    });
  };

  const handleGeneratePrompt = (format: PromptFormat, range?: { fromVersion: number; toVersion: number }) => {
    if (!projectId) return;
    run("prompt", texts.busyPrompt, async () => {
      try {
        await clientApi.generatePrompt(projectId, format, range);
      } catch (err) {
        // "Herşey" kısmen tamamlanmış olabilir: kaydedilen bölümler görünsün, hata yine bildirilsin.
        await refreshDetail(projectId).catch(() => undefined);
        throw err;
      }
      await refreshDetail(projectId);
      setRightTab("prompt");
      notify("ok", texts.prompted);
    });
  };

  const handleApplySuggestionsBatch = (sids: string[]) => {
    if (!projectId || sids.length === 0) return;
    run("apply", texts.busyApply(sids.length), async () => {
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
    run("edit", texts.busyEdit, async () => {
      const { version } = await clientApi.editProject(projectId, ops);
      setEditNodes(null);
      await refreshDetail(projectId);
      await refreshProjects(search || undefined);
      setVersionNumber(version.versionNumber);
      setSelectedNodeId(null);
      notify("ok", texts.edited(version.versionNumber, version.userInput.replace("[Elle düzenleme] ", "")));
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
        notify("ok", texts.codeAccepted(versionNumber, message));
      } else notify("ok", texts.codeAcceptedNoVersion);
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
      notify("ok", texts.imported(project.title, project.versions));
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
      notify("ok", texts.created);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
  };

  /** Yeni tasarımın "Yeniden adlandır" eylemi (klasik ekranda yok). */
  const handleRenameProject = async (id: string, title: string): Promise<boolean> => {
    try {
      await clientApi.renameProject(id, title);
      await refreshProjects(search || undefined);
      if (projectId === id) await refreshDetail(id);
      notify("ok", texts.renamed);
      return true;
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const handleDeleteProject = async (id: string) => {
    const p = projects.find((x) => x.id === id);
    if (!(await confirmRef.current(texts.confirmDelete(p?.title ?? id), "delete"))) return;
    try {
      await clientApi.deleteProject(id);
      if (projectId === id) {
        setProjectId(null);
        setDetail(null);
        setVersionNumber(0);
      }
      await refreshProjects(search || undefined);
      notify("ok", texts.deleted);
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


  return {
    projects,
    search,
    setSearch,
    projectId,
    detail,
    versionNumber,
    setVersionNumber,
    view,
    setView,
    busy,
    toast,
    selectedNodeId,
    setSelectedNodeId,
    rightTab,
    setRightTab,
    settingsOpen,
    setSettingsOpen,
    newProjectOpen,
    setNewProjectOpen,
    showRemoved,
    setShowRemoved,
    approvedRemovals,
    setApprovedRemovals,
    editNodes,
    setEditNodes,
    codingIds,
    notify,
    refreshProjects,
    refreshDetail,
    openProject,
    handleCloseProject,
    handleStartClarify,
    handleAnswerClarify,
    handleCommitClarify,
    handleAcceptDraft,
    handleRejectDraft,
    handleRevert,
    handleCancelClarify,
    handleAnalyze,
    handleSuggest,
    handleGeneratePrompt,
    handleApplySuggestionsBatch,
    handleDismissSuggestion,
    handleSaveEdit,
    handleCodingNodes,
    handleCodeAccepted,
    handleTestsChanged,
    handleExport,
    handleImport,
    handleCreateProject,
    handleDeleteProject,
    handleRenameProject,
    versions,
    currentVersion,
    prevVersion,
    latestVersion,
    draft,
    canEdit,
    baseNodes,
    workNodes,
    pendingCount,
    titleInvalid,
    draftVersion,
    previewingDraft,
    mapVersion,
    mapPrev,
    setConfirm,
  };
}

export type StudioApi = ReturnType<typeof useStudio>;
