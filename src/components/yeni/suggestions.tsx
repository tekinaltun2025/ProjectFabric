"use client";

import { Lightbulb } from "lucide-react";
import type { StudioApi } from "../use-studio";
import { SuggestionsTab } from "../right-panel";
import { Button, Empty, Page, PageHeader } from "./ui";

/**
 * Öneriler. BU OTURUMDA YENİDEN TASARLANMADI: klasik panelin içeriği (SuggestionsTab) ortalanmış tek sütunda çalışır.
 * İkinci oturum bu dosyayı tasarım belgesi 4.5'e göre yeniden yazacak (kategori başlıkları, büyük onay kutusu, sabit şerit).
 */
export default function SuggestionsPage({ s }: { s: StudioApi }) {
  const { detail, latestVersion, busy } = s;
  return (
    <Page center>
      <PageHeader title="Öneriler" actions={<Button variant="primary" onClick={s.handleSuggest} busy={busy?.action === "suggest"} disabled={!latestVersion || (!!busy && busy.action !== "suggest")}>Öneri iste</Button>} />
      {!detail || detail.suggestions.length === 0 ? (
        <Empty icon={<Lightbulb className="h-10 w-10" />} title="Henüz öneri yok" hint="Öneri iste'ye bas, model planına bakıp fikir versin." />
      ) : (
        <div className="klasik-icerik">
          <SuggestionsTab detail={detail} latestVersion={latestVersion} busy={busy} onApplyBatch={s.handleApplySuggestionsBatch} onDismiss={s.handleDismissSuggestion} />
        </div>
      )}
    </Page>
  );
}
