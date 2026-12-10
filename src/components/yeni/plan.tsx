"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ListTree, Network, Sparkles } from "lucide-react";
import clsx from "clsx";
import type { StudioApi } from "../use-studio";
import PlanMap from "./map";
import PlanList from "./plan-list";
import { saveNarrowPlanView } from "./format";
import IdeaBox from "./idea-box";
import ClarifyPage from "./clarify-page";
import { NodeDrawer, RemovalsDrawer, useDrawerNode } from "./node-drawer";
import { DraftStrip, OldVersionStrip, PendingStrip, TestsFailingStrip } from "./strips";
import { BusyLine, Button, Empty, IconButton, Select, Spinner, useNarrow } from "./ui";

/**
 * Plan (tasarım belgesi 4.2): tüm alan harita; altta ortada fikir kutusu; sürüm ve görünüm anahtarı üst satırda.
 * Çekmece, şeritler ve sorular sayfası haritanın üstünde yüzer.
 */
export default function PlanPage({ s, switcher, idea, setIdea }: { s: StudioApi; switcher: ReactNode; idea: string; setIdea: (v: string) => void }) {
  const { detail, versions, versionNumber, latestVersion, mapVersion, mapPrev, draft, draftVersion, previewingDraft, busy, view, selectedNodeId, setSelectedNodeId, setVersionNumber, canEdit, pendingCount, titleInvalid } = s;
  const narrow = useNarrow();
  const [removalsOpen, setRemovalsOpen] = useState(false);
  const [clarifyOpen, setClarifyOpen] = useState(true);
  const resumeRef = useRef<HTMLButtonElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [dockH, setDockH] = useState(0);
  const activeClarify = !draft && detail?.clarify?.status === "active" ? detail.clarify : null;
  const node = useDrawerNode(s, selectedNodeId);
  const removalsShown = removalsOpen && !!draft;
  const drawerOpen = removalsShown || !!node;

  useEffect(() => {
    if (!draft) setRemovalsOpen(false);
  }, [draft]);
  // Yeni tur geldiğinde küçültülmüş sorular sayfası yeniden açılır.
  const clarifyKey = activeClarify ? `${activeClarify.id}:${activeClarify.rounds.length}` : "";
  useEffect(() => {
    if (clarifyKey) setClarifyOpen(true);
  }, [clarifyKey]);

  // Sorular sayfası Escape ile küçülünce odak "Soruları aç" düğmesine geçer.
  useEffect(() => {
    if (!clarifyOpen) resumeRef.current?.focus();
  }, [clarifyOpen]);

  const isLatest = !latestVersion || versionNumber === latestVersion.versionNumber;
  const clarifyShown = !!activeClarify && clarifyOpen;
  const showIdea = !!detail && !busy && !activeClarify && !draft && pendingCount === 0 && isLatest;
  const dockBusy = !!busy && !clarifyShown;
  const dockVisible = dockBusy || showIdea || (!!activeClarify && !clarifyOpen);
  const floating = view === "map" || !mapVersion;

  // Fikir kutusunun (ya da bekleme / soru satırının) yüksekliği: harita sığdırması, alttaki geçiş bandı ve gezinme düğmeleri bu paya göre durur.
  // Boyamadan önce ölçülür (layout effect): düğmeler ve bant sonradan yer değiştirmez.
  useLayoutEffect(() => {
    const el = dockRef.current;
    if (!el || !dockVisible) {
      setDockH(0);
      return;
    }
    const ro = new ResizeObserver(() => setDockH(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    setDockH(Math.round(el.getBoundingClientRect().height));
    return () => ro.disconnect();
  }, [dockVisible]);
  const health = detail?.testHealth;

  const submitIdea = async () => {
    const text = idea.trim();
    if (!text || !detail) return;
    if (await s.handleStartClarify(text)) setIdea("");
  };

  const strips = (
    <>
      {!isLatest && !previewingDraft && latestVersion && (
        <OldVersionStrip
          version={versionNumber}
          canRevert={!draft}
          onLatest={() => {
            setVersionNumber(latestVersion.versionNumber);
            setSelectedNodeId(null);
          }}
          onRevert={() => s.handleRevert(versionNumber)}
        />
      )}
      {draft && draftVersion && (
        <DraftStrip draft={draft} preview={draftVersion} busy={busy} onAccept={s.handleAcceptDraft} onReject={s.handleRejectDraft} onShowRemovals={() => { setSelectedNodeId(null); setRemovalsOpen(true); }} />
      )}
      {pendingCount > 0 && <PendingStrip count={pendingCount} titleInvalid={titleInvalid} busy={busy} onSave={s.handleSaveEdit} onDiscard={() => s.setEditNodes(null)} />}
      {health?.failing && (
        <TestsFailingStrip>
          Testler kalıyor{health.lastRun?.statusLabel ? ` (son test: ${health.lastRun.statusLabel})` : ""}.{" "}
          {health.nodeLevel
            ? health.brokenNodeIds.length > 0
              ? `${health.brokenNodeIds.length} doğrulanmış düğüm bozuldu.`
              : "Doğrulanmış bir düğümün testi kalmıyor."
            : "Düğüm düzeyi bilgi için Kodla bölümünde sonuç dosyasını tanımla."}
        </TestsFailingStrip>
      )}
    </>
  );
  const hasStrips = (!isLatest && !previewingDraft) || !!draft || pendingCount > 0 || !!health?.failing;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-edge px-4 min-[900px]:px-8">
        <div className="min-w-0 flex-1 min-[900px]:hidden">{switcher}</div>
        <h1 className="hidden text-xl font-bold leading-7 min-[900px]:block">Plan</h1>
        <div className="ml-auto flex shrink-0 items-center gap-2 max-[899px]:ml-0">
          {versions.length > 0 && (
            <Select
              aria-label="Sürüm"
              value={versionNumber}
              onChange={(e) => {
                setVersionNumber(Number(e.target.value));
                setSelectedNodeId(null);
              }}
            >
              {[...versions].reverse().map((v) => (
                <option key={v.id} value={v.versionNumber}>
                  Sürüm {v.versionNumber}
                  {v.versionNumber === latestVersion?.versionNumber && !narrow ? " (son)" : ""}
                </option>
              ))}
            </Select>
          )}
          <ViewToggle view={view} onChange={(v) => { s.setView(v); saveNarrowPlanView(v); }} narrow={narrow} />
        </div>
      </header>

      {!floating && hasStrips && <div className="flex flex-col items-center gap-3 px-4 pt-4">{strips}</div>}

      <div className={clsx("relative min-h-0 flex-1", drawerOpen && "min-[900px]:[--map-right:436px]")} style={{ "--dock-h": `${dockH}px` } as CSSProperties}>
        {/* Haritanın alt kenarında, fikir kutusunun arkasında zemin renginden saydama geçiş: arkadan düğüm görünmez. */}
        {dockVisible && view === "map" && !!mapVersion && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] bg-gradient-to-t from-bg via-bg/90 to-transparent" style={{ height: dockH + 40 }} />}
        {floating && hasStrips && (
          <div className={clsx("pointer-events-none absolute inset-x-0 top-4 z-20 flex flex-col items-center gap-3 px-4", drawerOpen && "min-[900px]:pr-[436px]")}>{strips}</div>
        )}

        {clarifyShown && activeClarify && (
          <div className={clsx("pointer-events-none absolute inset-0 z-20 flex items-end justify-center px-4 pb-4 pt-4 min-[900px]:pb-6", drawerOpen && "min-[900px]:pr-[436px]")}>
            <div className="pointer-events-auto flex max-h-full w-full justify-center">
              <ClarifyPage session={activeClarify} busy={busy} onAnswer={s.handleAnswerClarify} onCommit={s.handleCommitClarify} onCancel={s.handleCancelClarify} onMinimize={() => setClarifyOpen(false)} />
            </div>
          </div>
        )}

        {dockVisible && (
          <div ref={dockRef} className={clsx("pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-4 min-[900px]:pb-6", drawerOpen && "min-[900px]:pr-[436px]")}>
            <div className="pointer-events-auto w-full max-w-[720px]">
              {dockBusy ? (
                <div className="anim-fade rounded-[18px] border border-edge-strong bg-panel px-5 py-4 shadow-[var(--shadow-float)]">
                  <BusyLine message={busy!.message} startedAt={busy!.startedAt} stage={busy!.stage} />
                </div>
              ) : activeClarify ? (
                <div className="anim-fade flex flex-wrap items-center gap-3 rounded-[18px] border border-edge-strong bg-panel px-5 py-3 shadow-[var(--shadow-float)]">
                  <p className="min-w-0 flex-1 basis-48 text-base">Model sana sorular sordu.</p>
                  <Button ref={resumeRef} variant="primary" onClick={() => setClarifyOpen(true)}>Soruları aç</Button>
                  <Button variant="text" onClick={s.handleCancelClarify}>Vazgeç</Button>
                </div>
              ) : (
                <IdeaBox value={idea} onChange={setIdea} onSubmit={submitIdea} firstIdea={versions.length === 0} />
              )}
            </div>
          </div>
        )}

        {/* Harita DOM'da fikir kutusundan sonra: Tab ile önce şeritlere ve kutuya, sonra kartlara gelinir. */}
        {!detail ? (
          <div className="flex h-full items-center justify-center text-muted"><Spinner className="h-6 w-6" /></div>
        ) : !mapVersion ? (
          <Empty icon={<Sparkles className="h-10 w-10" />} title="Bu projede henüz plan yok" hint="Aşağıya ilk fikrini yaz. Model birkaç soru sorabilir, sonra planın ilk sürümünü hazırlar." />
        ) : view === "map" ? (
          <PlanMap
            version={mapVersion}
            prevVersion={mapPrev}
            selectedNodeId={selectedNodeId}
            codingIds={s.codingIds}
            brokenIds={health?.brokenNodeIds ?? []}
            focusChanged={previewingDraft}
            bottomReserve={dockVisible ? (dockH || 140) + 8 : 0}
            onSelectNode={(id) => {
              setRemovalsOpen(false);
              setSelectedNodeId(id);
            }}
          />
        ) : (
          <PlanList
            version={mapVersion}
            prevVersion={mapPrev}
            selectedNodeId={selectedNodeId}
            codingIds={s.codingIds}
            brokenIds={health?.brokenNodeIds ?? []}
            bottomReserve={dockVisible ? (dockH || 140) + 8 : 0}
            onSelectNode={(id) => {
              setRemovalsOpen(false);
              setSelectedNodeId(id);
            }}
          />
        )}

        {removalsShown ? (
          <RemovalsDrawer s={s} onClose={() => setRemovalsOpen(false)} />
        ) : node ? (
          <NodeDrawer s={s} node={node} onClose={() => setSelectedNodeId(null)} />
        ) : null}
      </div>
    </div>
  );
}

function ViewToggle({ view, onChange, narrow }: { view: "map" | "tree"; onChange: (v: "map" | "tree") => void; narrow: boolean }) {
  // Telefonda tek düğme: öteki görünüme geçirir.
  if (narrow) {
    const next = view === "map" ? "tree" : "map";
    return (
      <IconButton aria-label={next === "tree" ? "Liste görünümüne geç" : "Harita görünümüne geç"} onClick={() => onChange(next)} className="border border-edge-strong bg-panel text-fg">
        {next === "tree" ? <ListTree aria-hidden className="h-5 w-5" /> : <Network aria-hidden className="h-5 w-5" />}
      </IconButton>
    );
  }
  const items = [
    { id: "map" as const, label: "Harita", icon: Network },
    { id: "tree" as const, label: "Liste", icon: ListTree },
  ];
  return (
    <div role="group" aria-label="Görünüm" className="flex rounded-[10px] border border-edge-strong bg-panel p-0.5">
      {items.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          aria-label={label}
          onClick={() => onChange(id)}
          className={clsx(
            "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[8px] px-3 text-base font-semibold transition-colors",
            view === id ? "bg-primary text-on-primary" : "text-muted hover:bg-panel2 hover:text-fg"
          )}
        >
          <Icon aria-hidden className="h-4 w-4" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
