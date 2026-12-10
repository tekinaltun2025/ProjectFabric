"use client";

import { useRef } from "react";
import { Download, FolderKanban, MoreHorizontal, Pencil, Trash2, TriangleAlert, Upload } from "lucide-react";
import clsx from "clsx";
import type { ProjectDto } from "@/lib/dto";
import ScoreTrend from "../score-trend";
import { Menu, MenuItem } from "./menu";
import { Badge, Button, Empty, Page, PageHeader } from "./ui";

/** Ana sayfa (tasarım belgesi 4.1): "Projelerin" + alt alta geniş satır kartları. */
export default function HomePage({
  projects,
  loading,
  onOpen,
  onNew,
  onExport,
  onRename,
  onDelete,
  onImport,
}: {
  projects: ProjectDto[];
  loading: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onExport: (id: string) => void;
  onRename: (p: ProjectDto) => void;
  onDelete: (id: string) => void;
  onImport: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <Page>
      <PageHeader title="Projelerin" actions={projects.length > 0 ? <Button variant="primary" onClick={onNew}>Yeni proje</Button> : undefined} />
      {loading && projects.length === 0 ? (
        <div className="space-y-4" aria-hidden>
          {[0, 1, 2].map((i) => <div key={i} className="h-36 rounded-[14px] border border-edge bg-panel max-[899px]:h-40" />)}
        </div>
      ) : projects.length === 0 ? (
        <Empty icon={<FolderKanban className="h-10 w-10" />} title="İlk projeni oluştur" hint="Bir fikirle başla. Model sorular sorar, planın sürüm sürüm büyür." action={<Button variant="primary" onClick={onNew}>Yeni proje</Button>} />
      ) : (
        <ul className="space-y-4">
          {projects.map((p) => (
            <li key={p.id} className="relative rounded-[14px] border border-edge bg-panel transition-colors hover:bg-panel2">
              <button type="button" onClick={() => onOpen(p.id)} className="block w-full cursor-pointer rounded-[14px] p-6 pr-16 text-left max-[899px]:p-4 max-[899px]:pr-14">
                <h2 className="truncate text-xl font-bold leading-7">{p.title}</h2>
                <p className="mt-0.5 truncate text-base text-muted">{p.description || "Açıklama yok"}</p>
                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-base">
                  <span className="font-medium">{p.currentVersionNumber > 0 ? `Sürüm ${p.currentVersionNumber}` : "Henüz sürüm yok"}</span>
                  {p.latestScore == null ? (
                    <span className="text-muted">Henüz analiz yok</span>
                  ) : (
                    <span className="inline-flex items-center gap-3">
                      <span className="text-muted">Olgunluk</span>
                      <span className="font-semibold">{p.latestScore}</span>
                      <span aria-hidden className="h-1.5 w-24 overflow-hidden rounded-full bg-edge">
                        <span className={clsx("block h-full rounded-full", p.latestScore >= 75 ? "bg-added" : p.latestScore >= 50 ? "bg-modified" : "bg-removed")} style={{ width: `${p.latestScore}%` }} />
                      </span>
                      {p.scoreTrend.length >= 2 && <ScoreTrend points={p.scoreTrend} width={72} height={24} />}
                    </span>
                  )}
                  {p.testsFailing && (
                    <Badge tone="removed" icon={<TriangleAlert aria-hidden className="h-3.5 w-3.5" />}>
                      <span data-testid="dash-tests-failing">Testler kalıyor</span>
                    </Badge>
                  )}
                </div>
              </button>
              <div className="absolute right-3 top-3 max-[899px]:right-1 max-[899px]:top-1">
                <Menu ariaLabel={`${p.title}: işlemler`} align="end" buttonClassName="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-muted hover:bg-panel hover:text-fg" label={<MoreHorizontal aria-hidden className="h-5 w-5" />}>
                  {(close) => (
                    <>
                      <MenuItem onClick={() => { close(); onExport(p.id); }}><Download aria-hidden className="h-4 w-4 text-muted" /> Dışa aktar</MenuItem>
                      <MenuItem onClick={() => { close(); onRename(p); }}><Pencil aria-hidden className="h-4 w-4 text-muted" /> Yeniden adlandır</MenuItem>
                      <MenuItem danger onClick={() => { close(); onDelete(p.id); }}><Trash2 aria-hidden className="h-4 w-4" /> Sil</MenuItem>
                    </>
                  )}
                </Menu>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6">
        <Button variant="secondary" onClick={() => fileRef.current?.click()} title="Daha önce dışa aktarılmış bir proje dosyasını yeni proje olarak ekler">
          <Upload aria-hidden className="h-4 w-4" /> İçe aktar
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label="İçe aktarılacak proje dosyası"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onImport(f);
          }}
        />
      </div>
    </Page>
  );
}
