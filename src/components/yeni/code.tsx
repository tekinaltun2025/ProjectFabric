"use client";

import type { StudioApi } from "../use-studio";
import CodePanel from "../code-panel";
import { Page, PageHeader } from "./ui";

/**
 * Kodla. BU OTURUMDA YENİDEN TASARLANMADI: klasik CodePanel ortalanmış tek sütunda çalışır.
 * İkinci oturum bu dosyayı tasarım belgesi 4.7'ye göre yeniden yazacak (numaralı dört adım).
 * Kabuk bu bileşeni her zaman bağlı tutar (görünmezken `visible` false): canlı çıktı akışı ve haritadaki "Yazılıyor" rozeti sürer.
 */
export default function CodePage({ s, visible, onOpenSettings }: { s: StudioApi; visible: boolean; onOpenSettings: () => void }) {
  const { detail, latestVersion } = s;
  if (!detail) return null;
  return (
    <div className={visible ? "h-full" : "hidden"}>
      <Page center>
        <PageHeader title="Kodla" />
        <div className="klasik-icerik">
          <CodePanel
            projectId={detail.project.id}
            nodes={latestVersion?.structure.nodes ?? []}
            visible={visible}
            onCodingNodes={s.handleCodingNodes}
            onAccepted={s.handleCodeAccepted}
            onTestsChanged={s.handleTestsChanged}
            onOpenSettings={onOpenSettings}
          />
        </div>
      </Page>
    </div>
  );
}
