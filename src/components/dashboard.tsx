"use client";

import { FolderKanban, GitBranch, Plus, Gauge } from "lucide-react";
import type { ProjectDto } from "@/lib/dto";
import { Button } from "./ui";
import { formatDate } from "@/lib/client-api";
import ScoreTrend from "./score-trend";

interface Props {
  projects: ProjectDto[];
  onOpen: (id: string) => void;
  onNew: () => void;
}

const scoreText = (s: number) => (s >= 75 ? "text-added" : s >= 50 ? "text-modified" : "text-removed");
const scoreBar = (s: number) => (s >= 75 ? "bg-added" : s >= 50 ? "bg-modified" : "bg-removed");

export default function Dashboard({ projects, onOpen, onNew }: Props) {
  const analyzed = projects.filter((p) => p.latestScore != null);
  const avg = analyzed.length
    ? Math.round(analyzed.reduce((acc, p) => acc + (p.latestScore ?? 0), 0) / analyzed.length)
    : null;
  const totalVersions = projects.reduce((acc, p) => acc + p.currentVersionNumber, 0);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Ana Menü</h2>
          <p className="text-xs text-muted">Projelerinizin versiyon ve hazırlık skoru özeti</p>
        </div>
        <Button variant="primary" onClick={onNew}>
          <Plus className="h-4 w-4" /> Yeni Proje
        </Button>
      </div>

      <div className="mb-5 grid grid-cols-3 gap-3">
        <div className="rounded-lg border border-edge bg-panel p-3">
          <p className="text-[11px] text-muted">Toplam Proje</p>
          <p className="text-xl font-bold">{projects.length}</p>
        </div>
        <div className="rounded-lg border border-edge bg-panel p-3">
          <p className="text-[11px] text-muted">Toplam Versiyon</p>
          <p className="text-xl font-bold">{totalVersions}</p>
        </div>
        <div className="rounded-lg border border-edge bg-panel p-3">
          <p className="text-[11px] text-muted">Ortalama Skor</p>
          <p className={`text-xl font-bold ${avg != null ? scoreText(avg) : "text-muted"}`}>
            {avg != null ? `%${avg}` : "—"}
          </p>
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-edge py-16 text-center">
          <FolderKanban className="h-10 w-10 text-muted" />
          <p className="text-sm font-medium">Henüz proje yok</p>
          <p className="max-w-sm text-xs text-muted">
            &apos;Yeni Proje&apos; ile başlayın. Her ekleme, netleştirme sorularının ardından projeyi yeni bir versiyona taşır.
          </p>
          <Button variant="primary" onClick={onNew}>
            <Plus className="h-4 w-4" /> Yeni Proje
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => onOpen(p.id)}
              className="group flex flex-col rounded-lg border border-edge bg-panel p-4 text-left transition-colors hover:border-accent/60 hover:bg-panel2 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="truncate font-semibold group-hover:text-accent2">{p.title}</h3>
                <FolderKanban className="h-4 w-4 shrink-0 text-muted" />
              </div>
              <p className="mt-1 line-clamp-2 min-h-[2rem] text-xs text-muted">
                {p.description || "Açıklama yok"}
              </p>

              <div className="mt-3 flex items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1 text-fg">
                  <GitBranch className="h-3.5 w-3.5 text-accent2" />
                  <strong>{p.currentVersionNumber}</strong> versiyon
                </span>
                <span className="inline-flex items-center gap-1 text-muted">
                  <Gauge className="h-3.5 w-3.5" /> Hazırlık
                </span>
              </div>

              {p.latestScore == null ? (
                <p className="mt-2 text-[11px] text-muted">
                  Henüz analiz yok — projeyi açıp &apos;Analiz Et&apos; ile skor üretin.
                </p>
              ) : (
                <div className="mt-2">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-muted">Skor</span>
                    <span className={`font-bold ${scoreText(p.latestScore)}`}>%{p.latestScore}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel2">
                    <div className={`h-full rounded-full ${scoreBar(p.latestScore)}`} style={{ width: `${p.latestScore}%` }} />
                  </div>
                  {p.scoreTrend.length >= 2 && (
                    <div className="mt-2 flex items-center justify-between text-[10px] text-muted">
                      <span>Trend (v{p.scoreTrend[0].version} → v{p.scoreTrend[p.scoreTrend.length - 1].version})</span>
                      <ScoreTrend points={p.scoreTrend} width={110} height={28} />
                    </div>
                  )}
                </div>
              )}

              {p.testsFailing && <p className="mt-2 rounded border border-removed/40 bg-removed/10 px-2 py-1 text-[11px] text-removed" data-testid="dash-tests-failing">⚠ Testler kalıyor</p>}
              <p className="mt-3 text-[10px] text-muted">Güncelleme: {formatDate(p.updatedAt)}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}