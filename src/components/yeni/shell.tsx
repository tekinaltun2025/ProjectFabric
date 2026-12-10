"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { ChevronDown, Ellipsis, FileCode2, FolderKanban, History, LayoutDashboard, Lightbulb, LogOut, Network, Palette, Plus, ScanSearch, Settings, Terminal } from "lucide-react";
import clsx from "clsx";
import type { ProjectDto } from "@/lib/dto";
import type { ConfirmKind, StudioApi } from "../use-studio";
import { Menu, MenuItem } from "./menu";
import { Button, Field, Input, Modal, Spinner, Textarea, Toast } from "./ui";
import HomePage from "./home";
import PlanPage from "./plan";
import HistoryPage from "./history";
import AnalysisPage from "./analysis";
import SuggestionsPage from "./suggestions";
import PromptPage from "./prompt";
import CodePage from "./code";
import SettingsPage from "./settings";
import AppearancePage from "./appearance";
import { isNarrowPlan, readNarrowPlanView } from "./format";

type Section = "home" | "plan" | "history" | "analysis" | "suggestions" | "prompt" | "code" | "appearance" | "settings" | "more";

const PROJECT_SECTIONS: Section[] = ["plan", "history", "analysis", "suggestions", "prompt", "code"];
const NAV: { id: Section; label: string; icon: typeof Network }[] = [
  { id: "plan", label: "Plan", icon: Network },
  { id: "history", label: "Geçmiş", icon: History },
  { id: "analysis", label: "Analiz", icon: ScanSearch },
  { id: "suggestions", label: "Öneriler", icon: Lightbulb },
  { id: "prompt", label: "Prompt", icon: FileCode2 },
  { id: "code", label: "Kodla", icon: Terminal },
];
/** Telefon alt çubuğu: Plan, Geçmiş, Öneriler, Kodla, Diğer (Analiz, Prompt, Görünüm, Ayarlar, Çıkış "Diğer"de). */
const TABS: Section[] = ["plan", "history", "suggestions", "code"];
const MORE_SECTIONS: Section[] = ["more", "analysis", "prompt", "appearance", "settings"];

export default function YeniShell({ s }: { s: StudioApi }) {
  const { projectId, detail, projects, toast, setConfirm } = s;
  // Tasarım değişince kabuk yeniden kurulur; proje açıksa Plan'dan başlar.
  const [section, setSection] = useState<Section>(projectId ? "plan" : "home");
  const [idea, setIdea] = useState("");
  const [renaming, setRenaming] = useState<ProjectDto | null>(null);
  const [confirmReq, setConfirmReq] = useState<{ message: string; kind: ConfirmKind; resolve: (v: boolean) => void } | null>(null);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  // Proje açılırken (yükleme sürerken) proje düzeni hemen kurulur: sekmeler ve üst çubuk, veri gelince yer değiştirmez.
  const [opening, setOpening] = useState<{ title: string } | null>(null);
  const hasProject = !!projectId || !!opening;

  // Proje yokken yalnız proje dışı bölümler geçerli.
  const current: Section = !hasProject && PROJECT_SECTIONS.includes(section) ? "home" : section;

  const go = useCallback(
    (next: Section) => {
      if (next !== "plan") s.setSelectedNodeId(null);
      setSection(next);
    },
    [s]
  );

  // Telefonda Plan "Liste" ile açılır (kayıtlı seçim varsa o); ilk boyamadan önce karar verilir, harita sonradan listeye dönüşüp kaymaz.
  useLayoutEffect(() => {
    if (isNarrowPlan()) s.setView(readNarrowPlanView());
    // yalnız kabuk kurulurken
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (projects.length > 0) setProjectsLoaded(true);
    const t = setTimeout(() => setProjectsLoaded(true), 1500);
    return () => clearTimeout(t);
  }, [projects]);

  // Onay soruları (silme, geri dönme) uygulama içi pencereyle sorulur.
  useEffect(() => {
    setConfirm((message, kind) => new Promise<boolean>((resolve) => setConfirmReq({ message, kind, resolve })));
    return () => setConfirm(null);
  }, [setConfirm]);

  // Taslak yeni geldiyse (öneriler toplu uygulandı, netleştirme bitti) Plan'a geç; açık projede var olan taslak zorlamaz.
  const prevDraft = useRef<{ pid: string | null; did: string | null }>({ pid: null, did: null });
  const draftId = detail?.draft?.id ?? null;
  useEffect(() => {
    const prev = prevDraft.current;
    if (draftId && prev.pid === projectId && prev.did !== draftId) setSection("plan");
    prevDraft.current = { pid: projectId, did: draftId };
  }, [draftId, projectId]);

  const openProject = async (id: string) => {
    setSection("plan");
    setOpening({ title: projects.find((p) => p.id === id)?.title ?? "" });
    try {
      await s.openProject(id);
    } finally {
      setOpening(null);
    }
  };
  const closeProject = () => {
    s.handleCloseProject();
    setSection("home");
  };
  const addIdea = async (text: string) => {
    if (await s.handleStartClarify(text)) setSection("plan");
  };
  const canAddIdea = !!detail && !!s.latestVersion && !detail.draft && detail.clarify?.status !== "active" && !s.busy;
  const logout = () => signOut({ redirect: false }).then(() => { window.location.href = "/giris"; });
  const pendingSuggestions = detail?.suggestions.filter((x) => x.status === "pending").length ?? 0;
  const coding = s.codingIds.length > 0;

  const switcher = (
    <Menu
      ariaLabel="Proje değiştir"
      buttonClassName="flex h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[10px] px-3 text-left text-base font-bold hover:bg-panel2"
      panelClassName="w-[300px] max-[899px]:w-[min(92vw,320px)]"
      label={
        <>
          <span className="min-w-0 flex-1 truncate">{detail?.project.title ?? opening?.title ?? "Projeler"}</span>
          <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted" />
        </>
      }
    >
      {(close) => (
        <>
          <div className="max-h-[50vh] overflow-y-auto">
            {projects.map((p) => (
              <MenuItem key={p.id} selected={p.id === projectId} onClick={() => { close(); if (p.id !== projectId) openProject(p.id); else setSection("plan"); }}>
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                {p.currentVersionNumber > 0 && <span className="shrink-0 text-sm text-muted">Sürüm {p.currentVersionNumber}</span>}
              </MenuItem>
            ))}
          </div>
          <div className="my-1 border-t border-edge" />
          <MenuItem onClick={() => { close(); closeProject(); }}><FolderKanban aria-hidden className="h-4 w-4 text-muted" /> Tüm projeler</MenuItem>
          <MenuItem onClick={() => { close(); s.setNewProjectOpen(true); }}><Plus aria-hidden className="h-4 w-4 text-muted" /> Yeni proje</MenuItem>
        </>
      )}
    </Menu>
  );

  const navItem = (id: Section, label: string, Icon: typeof Network, extra?: React.ReactNode) => (
    <button
      key={id}
      type="button"
      aria-current={current === id ? "page" : undefined}
      onClick={() => go(id)}
      className={clsx(
        "flex h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 text-left text-base transition-colors hover:bg-panel2",
        current === id ? "bg-panel2 font-semibold shadow-[inset_3px_0_0_var(--color-accent)]" : "text-fg"
      )}
    >
      <Icon aria-hidden className="h-5 w-5 shrink-0 text-muted" />
      <span className="flex-1">{label}</span>
      {extra}
    </button>
  );

  const pageMobileTop = (
    <header className="flex h-14 shrink-0 items-center border-b border-edge bg-panel px-2 min-[900px]:hidden">
      {hasProject ? <div className="min-w-0 flex-1">{switcher}</div> : <p className="px-3 text-base font-bold">Proje Evrim Stüdyosu</p>}
    </header>
  );

  const body = (() => {
    switch (current) {
      case "code":
        return null;
      case "plan":
        return detail ? (
          <PlanPage s={s} switcher={switcher} idea={idea} setIdea={setIdea} />
        ) : (
            <div className="flex h-full min-h-0 flex-col">
              <header className="flex h-16 shrink-0 items-center gap-3 border-b border-edge px-4 min-[900px]:px-8">
                <div className="min-w-0 flex-1 min-[900px]:hidden">{switcher}</div>
                <h1 className="hidden text-xl font-bold leading-7 min-[900px]:block">Plan</h1>
              </header>
              <div className="flex flex-1 items-center justify-center text-muted"><Spinner className="h-6 w-6" /></div>
            </div>
          );
      case "history":
        return <HistoryPage versions={s.versions} hasDraft={!!s.draft} busy={!!s.busy} onOpen={(n) => { s.setVersionNumber(n); setSection("plan"); }} onRevert={s.handleRevert} />;
      case "analysis":
        return <AnalysisPage s={s} canAdd={canAddIdea} onAdd={addIdea} />;
      case "suggestions":
        return <SuggestionsPage s={s} />;
      case "prompt":
        return <PromptPage s={s} />;
      case "appearance":
        return <AppearancePage />;
      case "settings":
        return <SettingsPage />;
      case "more":
        return <MorePage go={go} onLogout={logout} />;
      default:
        return (
          <HomePage
            projects={projects}
            loading={!projectsLoaded}
            onOpen={openProject}
            onNew={() => s.setNewProjectOpen(true)}
            onExport={s.handleExport}
            onRename={setRenaming}
            onDelete={s.handleDeleteProject}
            onImport={s.handleImport}
          />
        );
    }
  })();

  return (
    <div className="flex h-dvh overflow-hidden bg-bg text-fg">
      <aside className="hidden w-[232px] shrink-0 flex-col border-r border-edge bg-panel min-[900px]:flex">
        <div className="p-3">{switcher}</div>
        <nav aria-label="Bölümler" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-1">
          {hasProject ? (
            NAV.map((n) =>
              navItem(
                n.id,
                n.label,
                n.icon,
                n.id === "suggestions" && pendingSuggestions > 0 ? (
                  <>
                    <span aria-hidden className="rounded-full bg-accent px-2 text-[13px] font-semibold leading-5 text-on-accent">{pendingSuggestions}</span>
                    <span className="sr-only">, {pendingSuggestions} bekliyor</span>
                  </>
                ) : n.id === "code" && coding ? (
                  <span className="text-[13px] font-medium text-accent2">Çalışıyor</span>
                ) : undefined
              )
            )
          ) : (
            navItem("home", "Projelerin", LayoutDashboard)
          )}
        </nav>
        <div className="space-y-1 border-t border-edge p-3">
          {navItem("appearance", "Görünüm", Palette)}
          {navItem("settings", "Ayarlar", Settings)}
          <button type="button" onClick={logout} className="flex h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 text-left text-base hover:bg-panel2">
            <LogOut aria-hidden className="h-5 w-5 shrink-0 text-muted" />
            Çıkış
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {current !== "plan" && pageMobileTop}
        <main className="relative min-h-0 flex-1 overflow-hidden">
          {body}
          {/* Kodla her zaman bağlı kalır: canlı çıktı akışı ve haritadaki "Yazılıyor" rozeti bölüm değişse de sürer. */}
          {detail && <CodePageHost s={s} visible={current === "code"} onOpenSettings={() => go("settings")} />}
        </main>

        <nav aria-label="Ana gezinme" className="flex shrink-0 border-t border-edge bg-panel pb-[env(safe-area-inset-bottom)] min-[900px]:hidden">
          {hasProject ? (
            <>
              {TABS.map((id) => {
                const item = NAV.find((n) => n.id === id)!;
                return tabButton(id, item.label, item.icon, current === id, () => go(id), id === "suggestions" ? pendingSuggestions : 0);
              })}
              {tabButton("more", "Diğer", Ellipsis, MORE_SECTIONS.includes(current), () => go("more"), 0)}
            </>
          ) : (
            <>
              {tabButton("home", "Projeler", FolderKanban, current === "home", () => go("home"), 0)}
              {tabButton("more", "Diğer", Ellipsis, MORE_SECTIONS.includes(current), () => go("more"), 0)}
            </>
          )}
        </nav>
      </div>

      <Toast toast={toast} top={current !== "plan"} />

      <NewProjectDialog
        open={s.newProjectOpen}
        onOpenChange={s.setNewProjectOpen}
        onCreate={async (title, description) => {
          await s.handleCreateProject(title, description);
          setSection("plan");
        }}
      />
      <RenameDialog project={renaming} onClose={() => setRenaming(null)} onSave={async (id, title) => { if (await s.handleRenameProject(id, title)) setRenaming(null); }} />
      <ConfirmDialog req={confirmReq} onAnswer={(v) => { confirmReq?.resolve(v); setConfirmReq(null); }} />
    </div>
  );
}

function CodePageHost({ s, visible, onOpenSettings }: { s: StudioApi; visible: boolean; onOpenSettings: () => void }) {
  return (
    <div className={visible ? "absolute inset-0 bg-bg" : "hidden"}>
      <CodePage s={s} visible={visible} onOpenSettings={onOpenSettings} />
    </div>
  );
}

function tabButton(id: Section, label: string, Icon: typeof Network, active: boolean, onClick: () => void, badge: number) {
  return (
    <button
      key={id}
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={clsx("relative flex h-16 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-[13px] font-medium leading-4", active ? "font-semibold text-fg" : "text-muted")}
    >
      <span className={clsx("relative flex h-7 w-12 items-center justify-center rounded-full", active && "bg-panel2")}>
        <Icon aria-hidden className="h-5 w-5" />
        {badge > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-accent px-1 text-center text-[13px] font-semibold leading-[18px] text-on-accent">{badge}</span>}
      </span>
      {label}
      {badge > 0 && <span className="sr-only">, {badge} bekliyor</span>}
    </button>
  );
}

/** Telefonda "Diğer": Analiz, Prompt, Görünüm, Ayarlar, Çıkış. */
function MorePage({ go, onLogout }: { go: (s: Section) => void; onLogout: () => void }) {
  const row = (label: string, Icon: typeof Network, onClick: () => void, danger?: boolean) => (
    <li key={label}>
      <button type="button" onClick={onClick} className={clsx("flex min-h-14 w-full cursor-pointer items-center gap-4 border-b border-edge px-4 text-left text-base hover:bg-panel2", danger && "text-removed")}>
        <Icon aria-hidden className="h-5 w-5 text-muted" />
        {label}
      </button>
    </li>
  );
  return (
    <div className="anim-fade h-full overflow-y-auto">
      <h1 className="px-4 pb-2 pt-6 text-[28px] font-bold leading-9">Diğer</h1>
      <ul className="border-t border-edge">
        {row("Analiz", ScanSearch, () => go("analysis"))}
        {row("Prompt", FileCode2, () => go("prompt"))}
        {row("Görünüm", Palette, () => go("appearance"))}
        {row("Ayarlar", Settings, () => go("settings"))}
        {row("Çıkış", LogOut, onLogout)}
      </ul>
    </div>
  );
}

function NewProjectDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (v: boolean) => void; onCreate: (title: string, description: string) => Promise<void> }) {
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
    <Modal open={open} onOpenChange={onOpenChange} title="Yeni proje">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim()) return;
          setSaving(true);
          await onCreate(title, description);
          setSaving(false);
        }}
      >
        <Field label="Proje adı">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Örnek: Kira Takip Platformu" autoFocus />
        </Field>
        <Field label="Kısa açıklama (isteğe bağlı)">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Projenin amacı" />
        </Field>
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="text" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          <Button type="submit" variant="primary" busy={saving} disabled={!title.trim()}>Oluştur</Button>
        </div>
      </form>
    </Modal>
  );
}

function RenameDialog({ project, onClose, onSave }: { project: ProjectDto | null; onClose: () => void; onSave: (id: string, title: string) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (project) setTitle(project.title);
  }, [project]);
  return (
    <Modal open={!!project} onOpenChange={(v) => !v && onClose()} title="Yeniden adlandır">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!project || !title.trim()) return;
          setSaving(true);
          await onSave(project.id, title.trim());
          setSaving(false);
        }}
      >
        <Field label="Proje adı">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="text" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" variant="primary" busy={saving} disabled={!title.trim()}>Kaydet</Button>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmDialog({ req, onAnswer }: { req: { message: string; kind: ConfirmKind } | null; onAnswer: (v: boolean) => void }) {
  const del = req?.kind === "delete";
  return (
    <Modal open={!!req} onOpenChange={(v) => !v && onAnswer(false)} title={del ? "Projeyi sil" : "Eski sürüme dön"}>
      <p className="mb-6 text-base">{req?.message}</p>
      <div className="flex items-center justify-end gap-2">
        <Button variant="text" onClick={() => onAnswer(false)}>Vazgeç</Button>
        <Button variant={del ? "danger" : "primary"} onClick={() => onAnswer(true)}>{del ? "Sil" : "Geri dön"}</Button>
      </div>
    </Modal>
  );
}
