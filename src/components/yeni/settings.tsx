"use client";

import { SettingsForm } from "../settings-modal";
import { Page, PageHeader } from "./ui";

/**
 * Ayarlar. BU OTURUMDA YENİDEN TASARLANMADI: klasik ayar formu (SettingsForm) ortalanmış tek sütunda çalışır.
 * İkinci oturum bu dosyayı tasarım belgesi 4.8'e göre yeniden yazacak (solda alt başlıklar, alan başına bir satır).
 */
export default function SettingsPage() {
  return (
    <Page center>
      <PageHeader title="Ayarlar" />
      <div className="klasik-icerik">
        <SettingsForm open />
      </div>
    </Page>
  );
}
