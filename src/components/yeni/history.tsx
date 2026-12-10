"use client";

import { History, Undo2 } from "lucide-react";
import type { VersionDto } from "@/lib/dto";
import { formatDate } from "@/lib/client-api";
import { Badge, Button, Empty, Fold, Page, PageHeader } from "./ui";
import { diffSummary } from "./format";

/** Geçmiş (tasarım belgesi 4.3): en yeni üstte sürüm listesi. Satıra tıklayınca Plan o sürümle açılır. */
export default function HistoryPage({ versions, hasDraft, busy, onOpen, onRevert }: { versions: VersionDto[]; hasDraft: boolean; busy: boolean; onOpen: (n: number) => void; onRevert: (n: number) => void }) {
  const latest = versions.length > 0 ? versions[versions.length - 1].versionNumber : 0;
  return (
    <Page>
      <PageHeader title="Geçmiş" hint={versions.length > 0 ? "Bir sürüme tıkla, Plan o sürümle açılsın." : undefined} />
      {versions.length === 0 ? (
        <Empty icon={<History className="h-10 w-10" />} title="Henüz sürüm yok" hint="Plan bölümünde ilk fikrini yazınca Sürüm 1 burada görünür." />
      ) : (
        <ol className="space-y-4">
          {[...versions].reverse().map((v) => (
            <li key={v.id} className="rounded-[14px] border border-edge bg-panel">
              <button type="button" onClick={() => onOpen(v.versionNumber)} className="block w-full cursor-pointer rounded-t-[14px] p-6 pb-3 text-left hover:bg-panel2 max-[899px]:p-4 max-[899px]:pb-3">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xl font-bold leading-7">Sürüm {v.versionNumber}</span>
                  {v.versionNumber === latest && <Badge tone="accent">Son sürüm</Badge>}
                  <span className="text-sm text-muted">{formatDate(v.createdAt)}</span>
                </span>
                <span className="mt-1 block text-base font-medium">{diffSummary(v.diff)}</span>
                {v.changeSummary && <span className="mt-1 block text-base text-muted">{v.changeSummary}</span>}
              </button>
              <div className="px-6 pb-4 max-[899px]:px-4">
                {v.userInput && (
                  <Fold title="Eklediğin metin">
                    <p className="whitespace-pre-wrap text-base">{v.userInput}</p>
                  </Fold>
                )}
                {v.versionNumber !== latest && (
                  <div className="mt-2">
                    <Button variant="text" onClick={() => onRevert(v.versionNumber)} disabled={hasDraft || busy} title={hasDraft ? "Önce bekleyen taslağı kabul et ya da reddet." : "Bu sürümün yapısını yeni bir sürüm olarak kopyalar. Geçmiş silinmez."}>
                      <Undo2 aria-hidden className="h-4 w-4" /> Bu sürüme geri dön
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Page>
  );
}
