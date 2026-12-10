"use client";

import { useState } from "react";
import { Check, Copy, Download, FileCode2 } from "lucide-react";
import type { PromptFormat } from "@/lib/types";
import type { PromptDto } from "@/lib/dto";
import { formatDate } from "@/lib/client-api";
import { splitPromptFiles } from "@/lib/prompt-files";
import type { StudioApi } from "../use-studio";
import { BusyLine, Button, ChoiceList, Empty, Field, Fold, Notice, Page, PageHeader, Select, copyText } from "./ui";
import { FORMAT_TEXT } from "./format";

const FORMAT_HINT: Record<PromptFormat, string> = {
  master: "Bütün proje tek bir prompt olur. Kod yazan araca olduğu gibi verilir.",
  phased: "İş aşamalara bölünür. Her aşamayı ayrı bir adımda yaptırırsın.",
  steps: "İş gerektiği kadar küçük adıma bölünür. Araç her adımdan sonra durur, onayını alınca devam eder.",
  docs: "Ürün gereksinimleri, mimari ve görev listesi ayrı belgeler olur.",
  all: "Tek parça, Aşamalı plan ve Belge paketi bir arada çıkar.",
  delta: "Yalnız iki sürüm arasında eklenen, değişen ve silinen işler. Çalışan kodu yeniden yazdırmaz.",
};
const FORMATS: PromptFormat[] = ["master", "phased", "steps", "docs", "all", "delta"];

function download(name: string, content: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Prompt (tasarım belgesi 4.6): biçim seçimi büyük satırlar, altında "Prompt çıkar"; çıkanlar kartlar, içerik katlı. */
export default function PromptPage({ s }: { s: StudioApi }) {
  const { detail, busy } = s;
  const [format, setFormat] = useState<PromptFormat>("master");
  const [fromV, setFromV] = useState<number | null>(null);
  const [toV, setToV] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const generating = busy?.action === "prompt";

  const nums = (detail?.versions ?? []).map((v) => v.versionNumber);
  const latestNo = nums.length ? nums[nums.length - 1] : 0;
  const to = toV !== null && nums.includes(toV) ? toV : latestNo;
  const from = fromV !== null && nums.includes(fromV) && fromV < to ? fromV : Math.max(nums[0] ?? 1, to - 1);
  const deltaBlocked = format === "delta" && (nums.length < 2 || from >= to);
  const slug = (detail?.project.title ?? "proje").toLocaleLowerCase("tr").replace(/[^a-z0-9ğüşıöç]+/gi, "-").replace(/^-+|-+$/g, "");
  const prompts = detail?.prompts ?? [];

  const copy = async (p: PromptDto) => {
    const ok = await copyText(p.contentMarkdown);
    setCopyFailed(!ok);
    setCopiedId(ok ? p.id : null);
    if (ok) setTimeout(() => setCopiedId((c) => (c === p.id ? null : c)), 2000);
  };

  return (
    <Page>
      <PageHeader title="Prompt" hint="Planını kod yazan bir araca verebileceğin metne çevir." />
      <div className="space-y-8">
        <section aria-label="Prompt çıkar" className="space-y-4">
          <h2 className="text-xl font-bold leading-7">Biçim</h2>
          <ChoiceList
            label="Prompt biçimi"
            value={format}
            onChange={setFormat}
            disabled={generating}
            options={FORMATS.map((f) => ({ value: f, title: FORMAT_TEXT[f], hint: FORMAT_HINT[f] }))}
          />
          {format === "delta" &&
            (nums.length < 2 ? (
              <Notice>Fark promptu için en az iki sürüm gerekir. Tam prompt için Tek parça'yı seç.</Notice>
            ) : (
              <div className="flex flex-wrap items-end gap-4">
                <Field label="Başlangıç sürümü">
                  <Select value={from} onChange={(e) => setFromV(Number(e.target.value))} disabled={generating} className="w-44">
                    {nums.slice(0, -1).map((n) => <option key={n} value={n}>Sürüm {n}</option>)}
                  </Select>
                </Field>
                <Field label="Bitiş sürümü">
                  <Select value={to} onChange={(e) => setToV(Number(e.target.value))} disabled={generating} className="w-44">
                    {nums.slice(1).map((n) => <option key={n} value={n}>Sürüm {n}</option>)}
                  </Select>
                </Field>
              </div>
            ))}
          <div className="flex flex-wrap items-center gap-4">
            <Button
              variant="primary"
              busy={generating}
              disabled={!detail?.project.currentVersionNumber || deltaBlocked || (!!busy && !generating)}
              onClick={() => s.handleGeneratePrompt(format, format === "delta" ? { fromVersion: from, toVersion: to } : undefined)}
            >
              Prompt çıkar
            </Button>
            {generating && busy && <BusyLine message={busy.message} startedAt={busy.startedAt} stage={busy.stage} />}
          </div>
        </section>

        <section aria-label="Çıkardıkların">
          <h2 className="mb-3 text-xl font-bold leading-7">Çıkardıkların{prompts.length > 0 && <span className="ml-2 text-base font-normal text-muted">({prompts.length})</span>}</h2>
          {copyFailed && <Notice tone="removed" role="alert" className="mb-3">Kopyalanamadı. İçeriği açıp metni seçerek elle kopyala ya da İndir'i kullan.</Notice>}
          {prompts.length === 0 ? (
            <Empty icon={<FileCode2 aria-hidden className="h-10 w-10" />} title="Henüz prompt yok" hint="Biçimi seç, Prompt çıkar'a bas. Çıktıyı Cursor, Claude Code ya da Copilot'a olduğu gibi verebilirsin." />
          ) : (
            <ul className="space-y-4">
              {prompts.map((p) => (
                <li key={p.id} className="rounded-[14px] border border-edge bg-panel p-4 min-[900px]:p-6">
                  <h3 className="text-[17px] font-semibold leading-6">{FORMAT_TEXT[p.format]}</h3>
                  <p className="text-sm text-muted">
                    {p.fromVersionNumber != null ? `Sürüm ${p.fromVersionNumber} → ${p.versionNumber}` : `Sürüm ${p.versionNumber}`} · {formatDate(p.createdAt)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={() => void copy(p)}>
                      {copiedId === p.id ? <Check aria-hidden className="h-4 w-4 text-added" /> : <Copy aria-hidden className="h-4 w-4" />}
                      {copiedId === p.id ? "Kopyalandı" : "Kopyala"}
                    </Button>
                    <Button onClick={() => download(`${slug}-${p.format}-v${p.versionNumber}.md`, p.contentMarkdown)}>
                      <Download aria-hidden className="h-4 w-4" /> İndir
                    </Button>
                    {(p.format === "docs" || p.format === "all") &&
                      splitPromptFiles(p.contentMarkdown).map((f) => (
                        <Button key={f.name} variant="text" onClick={() => download(f.name, f.content)} title={`${f.name} dosyasını ayrı indir`}>
                          <Download aria-hidden className="h-4 w-4" /> {f.name}
                        </Button>
                      ))}
                  </div>
                  <div className="mt-2">
                    <Fold title="İçeriği göster">
                      <pre tabIndex={0} aria-label="Prompt içeriği" className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-[10px] border border-edge bg-bg p-4 font-mono text-sm leading-[22px] text-fg">{p.contentMarkdown}</pre>
                    </Fold>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Page>
  );
}
