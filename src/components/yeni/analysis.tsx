"use client";

import { ScanSearch } from "lucide-react";
import type { StudioApi } from "../use-studio";
import { AnalysisTab } from "../right-panel";
import { Button, Empty, Page, PageHeader } from "./ui";

/**
 * Analiz. BU OTURUMDA YENİDEN TASARLANMADI: klasik panelin içeriği (AnalysisTab) ortalanmış tek sütunda çalışır.
 * İkinci oturum bu dosyayı tasarım belgesi 4.4'e göre yeniden yazacak (48 px skor, üç alt skor çubuğu, dört başlık).
 */
export default function AnalysisPage({ s, onAdd, canAdd }: { s: StudioApi; onAdd: (text: string) => void; canAdd: boolean }) {
  const { detail, mapVersion, latestVersion, busy } = s;
  return (
    <Page center>
      <PageHeader title="Analiz" actions={<Button variant="primary" onClick={s.handleAnalyze} busy={busy?.action === "analyze"} disabled={!latestVersion || (!!busy && busy.action !== "analyze")}>Analiz et</Button>} />
      {!detail || detail.analyses.length === 0 ? (
        <Empty icon={<ScanSearch className="h-10 w-10" />} title="Henüz analiz yok" hint="Analiz et'e bas. Model planına eleştirel bakıp bir olgunluk skoru çıkarır." />
      ) : (
        <div className="klasik-icerik">
          <AnalysisTab detail={detail} currentVersion={mapVersion} canAdd={canAdd} onAdd={onAdd} />
        </div>
      )}
    </Page>
  );
}
