"use client";

import { useRef } from "react";
import { Plus, Search, Palette, Trash2, GitBranch, Layers, FolderKanban, Undo2, Download, Upload } from "lucide-react";
import clsx from "clsx";
import type { ProjectDto, VersionDto } from "@/lib/dto";
import { diffCounts } from "@/lib/diff";
import { formatDate } from "@/lib/client-api";
import { Badge, Button, Input } from "./ui";
import { useDesign } from "./design-provider";

interface Props {
  projects: ProjectDto[];
  search: string;
  onSearch: (q: string) => void;
  projectId: string | null;
  onSelectProject: (id: string) => void;
  onCloseProject: () => void;
  onNewProject: () => void;
  onDeleteProject: (id: string) => void;
  onExportProject: (id: string) => void;
  onImportProject: (file: File) => void;
  projectTitle: string | null;
  versions: VersionDto[];
  selectedVersion: number;
  onSelectVersion: (n: number) => void;
  /** Bekleyen taslak varken sürüme dönüş kapalıdır. */
  hasDraft: boolean;
  onRevert: (n: number) => void;
}

export default function Sidebar(p: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { setDesign } = useDesign();
  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-edge bg-panel">
      <div className="flex items-center gap-2 border-b border-edge px-4 py-3">
        <Layers className="h-5 w-5 text-accent2" />
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold leading-tight">Proje Evrim Stüdyosu</h1>
          <p className="text-[10px] text-muted">Fikir → Yapı → Evrim</p>
        </div>
      </div>

      <div className="space-y-2 border-b border-edge p-3">
        <Button variant="subtle" className="w-full" onClick={p.onCloseProject} disabled={!p.projectId} title="Mevcut projeden çık, proje listesine dön">
          <FolderKanban className="h-4 w-4" /> Projeler
        </Button>
        <Button variant="primary" className="w-full" onClick={p.onNewProject}>
          <Plus className="h-4 w-4" /> Yeni Proje
        </Button>
        <Button variant="subtle" className="w-full" onClick={() => fileRef.current?.click()} title="Daha önce dışa aktarılmış bir proje dosyasını yeni proje olarak ekler">
          <Upload className="h-4 w-4" /> İçe aktar
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) p.onImportProject(f);
          }}
        />
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <Input
            className="pl-8"
            placeholder="Proje ara…"
            value={p.search}
            onChange={(e) => p.onSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="p-2">
          {p.projects.length === 0 && (
            <p className="px-2 py-4 text-center text-xs text-muted">Henüz proje yok.</p>
          )}
          {p.projects.map((proj) => (
            <div
              key={proj.id}
              className={clsx(
                "group mb-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 transition-colors",
                proj.id === p.projectId ? "bg-accent/15 border border-accent/40" : "border border-transparent hover:bg-panel2"
              )}
              onClick={() => p.onSelectProject(proj.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") p.onSelectProject(proj.id); }}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{proj.title}</p>
                <p className="text-[10px] text-muted">
                  {proj.currentVersionNumber > 0 ? `v${proj.currentVersionNumber}` : "versiyon yok"} · {formatDate(proj.updatedAt)}
                </p>
              </div>
              <button
                className="hidden shrink-0 items-center gap-1 text-[10px] text-muted hover:text-fg group-hover:flex cursor-pointer"
                title="Projeyi (sürümler, analizler, öneriler, promptlar) JSON dosyası olarak indir"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onExportProject(proj.id);
                }}
              >
                <Download className="h-3.5 w-3.5" /> Dışa aktar
              </button>
              <button
                className="hidden shrink-0 text-muted hover:text-removed group-hover:block cursor-pointer"
                title="Projeyi sil"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onDeleteProject(proj.id);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {p.projectTitle && (
          <div className="border-t border-edge p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted">
              <GitBranch className="h-3.5 w-3.5" />
              Versiyon Zaman Çizelgesi
            </div>
            {p.versions.length === 0 && (
              <p className="text-xs text-muted/70">İlk eklemenizle v1 oluşacak.</p>
            )}
            <div className="relative ml-2 space-y-2 border-l border-edge pl-3">
              {[...p.versions].reverse().map((v) => {
                const c = diffCounts(v.diff);
                const active = v.versionNumber === p.selectedVersion;
                const latest = v.versionNumber === p.versions[p.versions.length - 1].versionNumber;
                return (
                  <div key={v.id}>
                  <button
                    onClick={() => p.onSelectVersion(v.versionNumber)}
                    className={clsx(
                      "relative block w-full rounded-md border p-2 text-left transition-colors cursor-pointer",
                      active
                        ? "border-accent/50 bg-accent/10"
                        : "border-edge bg-panel2/50 hover:border-accent/30"
                    )}
                  >
                    <span
                      className={clsx(
                        "absolute -left-[17px] top-3 h-2.5 w-2.5 rounded-full border-2 border-panel",
                        active ? "bg-accent2" : "bg-muted/50"
                      )}
                    />
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold">v{v.versionNumber}</span>
                      <span className="flex gap-1">
                        {c.added > 0 && <Badge tone="added">+{c.added}</Badge>}
                        {c.modified > 0 && <Badge tone="modified">~{c.modified}</Badge>}
                        {c.removed > 0 && <Badge tone="removed">-{c.removed}</Badge>}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">{formatDate(v.createdAt)}</p>
                    <p className="mt-1 line-clamp-2 text-[11px] text-fg/80" title={v.userInput}>
                      “{v.userInput}”
                    </p>
                    {v.changeSummary && (
                      <p className="mt-1 line-clamp-2 text-[10px] italic text-muted" title={v.changeSummary}>
                        {v.changeSummary}
                      </p>
                    )}
                  </button>
                  {active && !latest && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-1 w-full"
                      disabled={p.hasDraft}
                      title={p.hasDraft ? "Önce bekleyen taslağı kabul edin ya da reddedin." : `v${v.versionNumber} yapısını yeni sürüm olarak kopyalar; geçmiş silinmez.`}
                      onClick={() => p.onRevert(v.versionNumber)}
                    >
                      <Undo2 className="h-3 w-3" /> Bu sürüme dön
                    </Button>
                  )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Her zaman görünür (liste kayarken sabit): yeni tasarıma geçiş. Üst çubuk dar ekranda kırpıldığı için buraya konur. */}
      <div className="shrink-0 border-t border-edge p-3">
        <Button variant="subtle" className="w-full" onClick={() => setDesign("yeni")} title="Yeni tasarım ve renk temaları">
          <Palette className="h-4 w-4 text-accent2" /> Yeni tasarıma geç
        </Button>
      </div>
    </aside>
  );
}
