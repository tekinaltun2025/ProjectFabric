"use client";

import { Network, ListTree, ScanSearch, Lightbulb, FileCode2, Settings, Palette } from "lucide-react";
import clsx from "clsx";
import type { ProjectDto, VersionDto } from "@/lib/dto";
import { Button, Select } from "./ui";
import UserMenu from "./user-menu";

interface Props {
  project: ProjectDto | null;
  versions: VersionDto[];
  versionNumber: number;
  onVersionChange: (n: number) => void;
  view: "map" | "tree";
  onViewChange: (v: "map" | "tree") => void;
  onAnalyze: () => void;
  onSuggest: () => void;
  onPrompt: () => void;
  onOpenSettings: () => void;
  /** Tasarım seçimi (yeni / klasik). */
  onOpenAppearance: () => void;
  busyAction: string | null;
  canAct: boolean;
}

export default function TopBar(p: Props) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-edge bg-panel px-4">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold">{p.project?.title ?? "Proje seçilmedi"}</h2>
        {p.project && (
          <p className="truncate text-[10px] text-muted">
            {p.project.currentVersionNumber > 0
              ? `Güncel: v${p.project.currentVersionNumber}`
              : "Henüz versiyon yok"}
          </p>
        )}
      </div>

      {p.versions.length > 0 && (
        <Select
          value={p.versionNumber}
          onChange={(e) => p.onVersionChange(Number(e.target.value))}
          title="Görüntülenen versiyon"
        >
          {p.versions.map((v) => (
            <option key={v.id} value={v.versionNumber}>
              v{v.versionNumber}
              {v.versionNumber === p.project?.currentVersionNumber ? " (güncel)" : ""}
            </option>
          ))}
        </Select>
      )}

      <div className="ml-2 flex rounded-md border border-edge bg-panel2 p-0.5">
        <button
          className={clsx(
            "flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
            p.view === "map" ? "bg-accent text-white" : "text-muted hover:text-fg"
          )}
          onClick={() => p.onViewChange("map")}
        >
          <Network className="h-3.5 w-3.5" /> Görsel Harita
        </button>
        <button
          className={clsx(
            "flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
            p.view === "tree" ? "bg-accent text-white" : "text-muted hover:text-fg"
          )}
          onClick={() => p.onViewChange("tree")}
        >
          <ListTree className="h-3.5 w-3.5" /> Yapısal Ağaç & Diff
        </button>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <Button variant="subtle" size="sm" onClick={p.onAnalyze} disabled={!p.canAct} busy={p.busyAction === "analyze"} title="Güncel yapıyı eleştirel analiz et">
          <ScanSearch className="h-3.5 w-3.5 text-accent2" /> Analiz Et
        </Button>
        <Button variant="subtle" size="sm" onClick={p.onSuggest} disabled={!p.canAct} busy={p.busyAction === "suggest"} title="Geliştirme önerileri üret">
          <Lightbulb className="h-3.5 w-3.5 text-modified" /> Öner
        </Button>
        <Button variant="subtle" size="sm" onClick={p.onPrompt} disabled={!p.canAct} title="Kodlama promptu çıkar">
          <FileCode2 className="h-3.5 w-3.5 text-added" /> Prompt Çıkar
        </Button>
        <Button variant="subtle" size="sm" onClick={p.onOpenAppearance} title="Yeni tasarıma geç ya da tasarımı seç">
          <Palette className="h-3.5 w-3.5 text-accent2" /> Görünüm
        </Button>
        <button
          className="ml-1 rounded-md p-2 text-muted hover:bg-panel2 hover:text-fg cursor-pointer"
          onClick={p.onOpenSettings}
          title="Yapay Zeka / LLM Ayarları"
        >
          <Settings className="h-4 w-4" />
        </button>
        <div className="ml-1 h-6 w-px bg-edge" />
        <UserMenu />
      </div>
    </header>
  );
}
