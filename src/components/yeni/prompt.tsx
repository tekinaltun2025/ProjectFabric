"use client";

import type { StudioApi } from "../use-studio";
import { PromptTab } from "../right-panel";
import { Page, PageHeader } from "./ui";

/**
 * Prompt. BU OTURUMDA YENİDEN TASARLANMADI: klasik panelin içeriği (PromptTab) ortalanmış tek sütunda çalışır.
 * İkinci oturum bu dosyayı tasarım belgesi 4.6'ya göre yeniden yazacak (büyük biçim satırları, kartlar, katlanır içerik).
 */
export default function PromptPage({ s }: { s: StudioApi }) {
  return (
    <Page center>
      <PageHeader title="Prompt" />
      <div className="klasik-icerik">
        <PromptTab detail={s.detail} busy={s.busy} onGenerate={s.handleGeneratePrompt} />
      </div>
    </Page>
  );
}
