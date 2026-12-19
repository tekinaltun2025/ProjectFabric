"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, FileDiff, FlaskConical, ListOrdered, Play, RotateCw, Square, Undo2 } from "lucide-react";
import clsx from "clsx";
import type { StudioApi } from "../use-studio";
import { formatDate, type ManualCheckDto, type RunDto, type StepPlanDto, type TestRunDto } from "@/lib/client-api";
import { TYPE_LABEL, agentTitle, notReady } from "./format";
import { MAX_LINES, STATUS_TONE, TEST_TONE, elapsedText, isLocalUrl, useCodePanel, type CodePanelApi, type OutLine } from "../use-code-panel";
import FolderPicker from "./folder-picker";
import { Badge, BusyLine, Button, Checkbox, ChoiceList, Disclosure, Field, Fold, Input, Modal, Notice, Page, PageHeader, Select, Spinner } from "./ui";

type StepId = 1 | 2 | 3 | 4;
const WORDS = { verified: "Doğrulandı", done: "Yapıldı" };

/**
 * Kodla (tasarım belgesi 4.7): numaralı dört adım; o anki adım açık, ötekiler tek satır özet.
 * 1 Klasör, 2 Usta (model bağlantısı ve test ayarları dahil), 3 Çalıştır (canlı çıktı), 4 Sonuç (kabul / geri al).
 * Mantık klasik paneldekiyle aynı kancada (use-code-panel.ts). Kabuk bu bileşeni her zaman bağlı tutar (görünmezken `visible` false):
 * canlı çıktı akışı ve haritadaki "Yazılıyor" rozeti sürer.
 */
export default function CodePage({ s, visible, onOpenSettings }: { s: StudioApi; visible: boolean; onOpenSettings: () => void }) {
  const { detail } = s;
  if (!detail) return null;
  return (
    <div className={visible ? "h-full" : "hidden"}>
      <Page>
        <PageHeader title="Kodla" hint="Klasörü seç, ustayı seç, çalıştır, sonucu kabul et." />
        <CodeSteps projectId={detail.project.id} s={s} visible={visible} onOpenSettings={onOpenSettings} />
      </Page>
    </div>
  );
}

const counts = (p: { added: number; modified: number; removed: number }) => [p.added > 0 && `${p.added} yeni`, p.modified > 0 && `${p.modified} değişti`, p.removed > 0 && `${p.removed} silinecek`].filter(Boolean).join(", ") || "Değişiklik yok";

function CodeSteps({ projectId, s, visible, onOpenSettings }: { projectId: string; s: StudioApi; visible: boolean; onOpenSettings: () => void }) {
  const c = useCodePanel({
    projectId,
    nodes: s.latestVersion?.structure.nodes ?? [],
    visible,
    onCodingNodes: s.handleCodingNodes,
    onAccepted: s.handleCodeAccepted,
    onTestsChanged: s.handleTestsChanged,
    words: WORDS,
  });
  const { ws, phase, shownRun, runsInfo, loadError } = c;
  const current: StepId = phase === "setup" ? 1 : phase === "decide" ? 4 : 3;

  // Adımların açık durumu: varsayılan yalnız o anki adım; kullanıcı "Değiştir" / "Göster" ile kendi seçimini yapar, adım değişince sıfırlanır.
  const [over, setOver] = useState<Partial<Record<StepId, boolean>>>({});
  useEffect(() => setOver({}), [phase, shownRun?.id]);
  const isOpen = (n: StepId) => over[n] ?? n === current;
  const toggleStep = (n: StepId) => setOver((o) => ({ ...o, [n]: !isOpen(n) }));
  const closeStep = (n: StepId) => setOver((o) => ({ ...o, [n]: false }));

  if (ws === undefined) {
    return loadError ? <Notice tone="removed" role="alert">Kodla bölümü yüklenemedi. {loadError}</Notice> : <div className="flex justify-center py-12"><Spinner className="h-6 w-6 text-accent2" /></div>;
  }
  const running = phase === "agent" || phase === "test";

  return (
    <div className="space-y-8">
      <ol className="space-y-4">
        <FolderStep c={c} n={1} open={isOpen(1)} onToggle={() => toggleStep(1)} onDone={() => closeStep(1)} />
        <AgentStep c={c} n={2} open={isOpen(2)} onToggle={() => toggleStep(2)} onOpenSettings={onOpenSettings} />
        <RunStep c={c} n={3} open={isOpen(3)} onToggle={() => toggleStep(3)} />
        <ResultStep c={c} n={4} open={isOpen(4)} onToggle={() => toggleStep(4)} />
      </ol>
      {ws && runsInfo.runs.length > 0 && !running && (
        <section aria-label="Önceki çalıştırmalar" className="border-t border-edge pt-4">
          <Fold title="Önceki çalıştırmalar" count={Math.min(runsInfo.runs.length, 6)}>
            <ul className="divide-y divide-edge">
              {runsInfo.runs.slice(0, 6).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-base">
                  <span className="text-sm text-muted">{formatDate(r.startedAt)}</span>
                  <span className="min-w-0 flex-1">{c.agentLabel(r.agentId)}{r.round > 1 ? ` · ${r.round}. tur` : ""}</span>
                  <Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.statusLabel}</Badge>
                </li>
              ))}
            </ul>
          </Fold>
        </section>
      )}
    </div>
  );
}

/* ---------------- Adım kabuğu ---------------- */

function Step({ n, title, open, done, summary, actionLabel, onToggle, testId, children }: { n: StepId; title: string; open: boolean; done?: boolean; summary: ReactNode; actionLabel?: string; onToggle?: () => void; testId?: string; children: ReactNode }) {
  return (
    <li data-testid={testId} className="rounded-[14px] border border-edge bg-panel">
      <div className="flex items-start gap-3 p-4 min-[900px]:px-6 min-[900px]:py-5">
        <span aria-hidden className={clsx("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold", done ? "border-2 border-added text-added" : open ? "bg-primary text-on-primary" : "border-2 border-edge-strong text-muted")}>
          {done ? <Check className="h-4 w-4" /> : n}
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="text-[17px] font-semibold leading-6">
            <span className="sr-only">Adım {n}: </span>
            {title}
          </h2>
          {!open && <div className="mt-0.5 text-base text-muted">{summary}</div>}
        </div>
        {onToggle && (
          <Button variant="text" onClick={onToggle} aria-expanded={open} className="-my-1 shrink-0">
            {open ? "Kapat" : actionLabel ?? "Göster"}
            <span className="sr-only"> (Adım {n}: {title})</span>
          </Button>
        )}
      </div>
      {open && <div className="space-y-4 border-t border-edge p-4 min-[900px]:p-6">{children}</div>}
    </li>
  );
}

/* ---------------- 1 Klasör ---------------- */

function FolderStep({ c, n, open, onToggle, onDone }: { c: CodePanelApi; n: StepId; open: boolean; onToggle: () => void; onDone: () => void }) {
  const { ws, pathInput, setPathInput, pathBusy, pathError, savePath, autoPath, phase } = c;
  const [picking, setPicking] = useState(false);
  const locked = phase === "agent" || phase === "test";
  // Kayıtlı klasör değiştirilirken alan mevcut yolla dolar.
  useEffect(() => {
    if (ws && open) setPathInput(ws.path);
  }, [ws?.path, open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Step
      n={n}
      title="Klasör"
      open={open}
      done={!!ws}
      summary={ws ? <span className="break-all font-mono text-sm" title={ws.path}>{ws.path}</span> : "Henüz seçilmedi. Kodun yazılacağı klasörü seç."}
      actionLabel="Değiştir"
      onToggle={ws && !locked ? onToggle : undefined}
      testId="step-folder"
    >
      <Field label="Klasörün yolu" hint="Kodun yazılacağı git deposunun tam yolu. Klasör deponun kökü olmalı ve içinde daha önce en az bir kayıt yapılmış olmalı.">
        <Input
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          placeholder="/home/kullanici/projeler/uygulamam"
          autoComplete="off"
          spellCheck={false}
          data-testid="folder-path"
          onKeyDown={(e) => {
            if (e.key === "Enter" && pathInput.trim()) void savePath().then((ok) => ok && onDone());
          }}
        />
      </Field>
      {pathError && (
        <Notice tone="removed" role="alert">
          <span>{pathError}</span>
          {/git deposu değil/.test(pathError) && pathInput.trim() && (
            <Button variant="secondary" className="mt-3" busy={pathBusy} onClick={() => void autoPath(pathInput.trim()).then((ok) => ok && onDone())} data-testid="folder-init">
              Bu klasörü git deposu yap ve kaydet
            </Button>
          )}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={ws ? "secondary" : "primary"} busy={pathBusy} disabled={!pathInput.trim() || (!!ws && pathInput.trim() === ws.path)} onClick={() => void savePath().then((ok) => ok && onDone())} data-testid="folder-save">
          Kaydet
        </Button>
        <Button variant="secondary" disabled={pathBusy} onClick={() => setPicking(true)} data-testid="folder-browse">Gözat…</Button>
        <Button variant="secondary" disabled={pathBusy} onClick={() => void autoPath().then((ok) => ok && onDone())} data-testid="folder-auto" title="Documents altında proje adıyla yeni bir klasör açar, git deposu yapar ve seçer.">Otomatik oluştur</Button>
      </div>
      <p className="text-sm text-muted">Otomatik oluştur: proje adıyla Documents altında yeni bir klasör açar, git deposu yapar ve seçer.</p>
      <FolderPicker
        open={picking}
        onOpenChange={setPicking}
        start={pathInput.trim() || ws?.path}
        onPick={(p) => {
          setPicking(false);
          setPathInput(p);
          void savePath(p).then((ok) => ok && onDone());
        }}
      />
    </Step>
  );
}

/* ---------------- 2 Usta ---------------- */

function AgentStep({ c, n, open, onToggle, onOpenSettings }: { c: CodePanelApi; n: StepId; open: boolean; onToggle: () => void; onOpenSettings: () => void }) {
  const { ws, agents, agent, profile, profiles, phase, saveChoice, agentLabel, draft, setDraft, hasTests, isOpen, toggle, startError } = c;
  const locked = phase === "agent" || phase === "test";
  const sandboxWord = !agent ? null : agent.sandbox === "yok" ? <span className="font-medium text-removed">klasörle sınırlı değil</span> : agent.sandbox === "kismi" ? "kısmen sınırlı" : "klasörle sınırlı";
  const summary = !ws ? (
    "Önce klasörü seç."
  ) : !agents ? (
    "Ustalar yükleniyor…"
  ) : (
    <>
      {agent ? agent.label : "Usta seçilmedi"}
      {agent && (agent.detect.installed ? " · kurulu" : <> · <span className="font-medium text-removed">{notReady(agent.id)}</span></>)}
      {sandboxWord && <> · {sandboxWord}</>}
      {profile && ` · ${profile.label}`}
      {hasTests && " · test komutu var"}
    </>
  );
  return (
    <Step n={n} title="Usta" open={open} done={!!ws && !!agent?.detect.installed} summary={summary} actionLabel="Değiştir" onToggle={ws && !locked ? onToggle : undefined} testId="step-agent">
      {ws && !agents && <Spinner className="h-5 w-5 text-accent2" />}
      {ws && agents && (
        <>
          <ChoiceList
            label="Usta"
            value={ws.agentId ?? ""}
            disabled={locked}
            onChange={(v) => void saveChoice({ agentId: v || null, ...(ws.modelProfileId ? { modelProfileId: null } : {}) })}
            options={[
              { value: "", title: `Genel ayardaki usta (${agentLabel(agents.config.defaultAgentId)})` },
              // Özel komut her zaman seçilebilir; komut yoksa aşağıdaki bilgi satırı Ayarlar'a yönlendirir. Öteki kurulu olmayan ustalar kilitli.
              ...agents.list.map((a) => ({ value: a.id, title: agentTitle(a), disabled: a.id !== "custom" && !a.detect.installed })),
            ]}
          />
          {ws.agentNotice && <Notice tone="modified">{ws.agentNotice}</Notice>}
          {agent && <AgentInfo c={c} />}
          {agent?.supportsCustomModel && (
            <div className="space-y-3">
              <Field label="Model bağlantısı" hint="Ücretsiz ya da yerel yol: usta, bu bağlantıdaki modeli kullanır.">
                <Select className="block w-full" value={ws.modelProfileId ?? ""} disabled={locked} onChange={(e) => void saveChoice({ modelProfileId: e.target.value || null })}>
                  <option value="">Yok (ustanın kendi modeli)</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.label} · {p.modelName}</option>)}
                </Select>
              </Field>
              {profiles.length === 0 && <Button variant="text" className="-ml-3" onClick={onOpenSettings}>Ayarlar'dan model bağlantısı ekle</Button>}
              {profile && (
                <Notice tone="modified">
                  <p>Yerel ya da küçük modeller çok dosyalı işte zayıf kalabilir. Küçük ve açık görevler ver. Bağlam penceresi küçükse büyük görev kesilir.</p>
                  {isLocalUrl(profile.baseUrl) && <p>Bu model bilgisayarının belleğini kullanır. Kodlama sürerken başka ağır iş çalıştırma.</p>}
                </Notice>
              )}
            </div>
          )}
          {startError && phase === "ready" && <Notice tone="removed" role="alert">{startError}</Notice>}
          <Disclosure
            title="Test ayarları"
            open={isOpen("testset", false)}
            onToggle={() => toggle("testset", false)}
            summary={hasTests ? <Badge tone="added">Tanımlı</Badge> : <Badge>Yok</Badge>}
            testId="sec-testset"
          >
            <TestFields c={c} shown={draft ?? { command: ws.testCommand, resultFile: ws.testResultFile }} disabled={locked} onChange={setDraft} />
          </Disclosure>
        </>
      )}
    </Step>
  );
}

function AgentInfo({ c }: { c: CodePanelApi }) {
  const { agent, agents } = c;
  if (!agent || !agents) return null;
  const opt = agent.permissionOptions.find((o) => o.id === agents.config.permission);
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-base">
        <b>{agent.label}</b>
        {agent.detect.installed ? <Badge tone="added">Kurulu</Badge> : <Badge tone="removed">{agent.id === "custom" ? "Ayarlanmadı" : "Kurulu değil"}</Badge>}
        {agent.detect.version && <span className="text-sm text-muted">{agent.detect.version}</span>}
      </p>
      {!agent.detect.installed && agent.detect.hint && <p className="text-base text-muted">{agent.detect.hint}</p>}
      {agent.sandbox === "yok" ? (
        <Notice tone="removed" role="alert">
          <p className="font-semibold">Klasörle sınırlı değil.</p>
          <p>Bu usta çalışma klasörünün dışına da yazabilir. {agent.sandboxNote}</p>
        </Notice>
      ) : agent.sandbox === "kismi" ? (
        <Notice tone="modified">
          <p className="font-semibold">Kısmen sınırlı.</p>
          <p>{agent.sandboxNote}</p>
        </Notice>
      ) : (
        <p className="text-base text-muted">Klasörle sınırlı: usta yalnız çalışma klasörüne yazar.</p>
      )}
      {opt && <p className="text-base text-muted">İzin düzeyi: {opt.label}</p>}
      {opt?.warning && <Notice tone="removed" role="alert">{opt.warning}</Notice>}
      {opt?.note && <Notice tone="modified">{opt.note}</Notice>}
      {!agent.verification.realRunTested && <p className="text-base text-muted">Bu usta gerçek bir işte henüz denenmedi.</p>}
    </div>
  );
}

function TestFields({ c, shown, disabled, onChange }: { c: CodePanelApi; shown: { command: string; resultFile: string }; disabled: boolean; onChange: (d: { command: string; resultFile: string } | null) => void }) {
  const { ws, draft, saveChoice } = c;
  const dirty = !!ws && draft !== null && (draft.command !== ws.testCommand || draft.resultFile !== ws.testResultFile);
  return (
    <div className="space-y-4">
      <Field label="Test komutu (isteğe bağlı)" hint="Komut kabuk olmadan çalışır: boşlukla bölünür, tırnak kullanılabilir. | && ; gibi kabuk işleçleri çalışmaz. Unity'de testleri sessiz ve başsız çalıştıran biçimi kullan.">
        <Input value={shown.command} disabled={disabled} onChange={(e) => onChange({ ...shown, command: e.target.value })} placeholder="npm test" autoComplete="off" spellCheck={false} data-testid="test-command" />
      </Field>
      <Field label="Sonuç dosyası (isteğe bağlı)" hint="JUnit XML. Çalışma klasörüne göre yol yaz. Tanımlıysa, daha önce Doğrulandı olup testi kalan düğümler haritada Bozuldu görünür. Yoksa yalnız Testler kalıyor uyarısı çıkar.">
        <Input value={shown.resultFile} disabled={disabled} onChange={(e) => onChange({ ...shown, resultFile: e.target.value })} placeholder="reports/junit.xml" autoComplete="off" spellCheck={false} data-testid="test-result-file" />
      </Field>
      <Button disabled={!dirty || disabled} onClick={async () => { if (draft && (await saveChoice({ testCommand: draft.command, testResultFile: draft.resultFile }))) onChange(null); }} data-testid="save-test-settings">
        Kaydet
      </Button>
    </div>
  );
}

/* ---------------- 3 Çalıştır ---------------- */

function RunStep({ c, n, open, onToggle }: { c: CodePanelApi; n: StepId; open: boolean; onToggle: () => void }) {
  const { ws, phase, shownRun, hasTests } = c;
  const plan = ws?.plan;
  const running = phase === "agent" || phase === "test";
  let summary: ReactNode = "Önce klasörü seç.";
  if (ws && plan) {
    if (running) summary = phase === "test" ? "Test çalışıyor…" : "Usta çalışıyor…";
    else if (phase === "decide" && shownRun) summary = `${shownRun.maxFixRounds > 0 && hasTests ? `Tur ${shownRun.round}/${shownRun.maxFixRounds + 1} · ` : ""}${shownRun.statusLabel}${shownRun.endedAt ? ` · ${elapsedText(Date.parse(shownRun.endedAt) - Date.parse(shownRun.startedAt))}` : ""}`;
    else if (c.stepPlan) summary = `Adım adım: ${c.stepPlan.currentStep} / ${c.stepPlan.steps.length} adım tamam`;
    else summary = plan.toVersionNumber === null ? "Projede henüz sürüm yok." : plan.empty ? "Kodlanacak iş yok." : `${plan.fromVersionNumber === null ? "İlk kodlama" : `Sürüm ${plan.fromVersionNumber}`} → Sürüm ${plan.toVersionNumber}: ${counts(plan)}`;
  }
  return (
    <Step n={n} title="Çalıştır" open={open} done={phase === "decide"} summary={summary} actionLabel="Göster" onToggle={ws && !running ? onToggle : undefined} testId="step-run">
      {ws && (phase === "ready" ? <ReadyRun c={c} /> : phase === "decide" ? <RunOutput c={c} /> : <Running c={c} />)}
    </Step>
  );
}

function ReadyRun({ c }: { c: CodePanelApi }) {
  const { ws, agents, agent, runsInfo, testsInfo, hasTests, lastTest, notice, startError, actError, starting, acting, profile, stepPlan, start, createStepPlan, cancelStepPlan, runTests, isOpen, toggle, nodeTitle } = c;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  // Çalışma biçimi seçimi yereldir, saklanmaz.
  const [mode, setMode] = useState<"once" | "steps">("once");
  const keepRef = useRef<HTMLButtonElement>(null);
  const cancelPlanRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  if (!ws) return null;
  const plan = ws.plan;
  let blocked: string | null = null;
  // Adım planı etkinken "kodlanacak iş yok" denetimi uygulanmaz: iş planda saklıdır.
  if (!stepPlan && plan.toVersionNumber === null) blocked = "Önce plana bir ekleme yap.";
  else if (!stepPlan && plan.empty) blocked = "Kodlanacak iş yok. Plana yeni bir ekleme yapınca Kodla açılır.";
  else if (!agents) blocked = "Usta bilgisi yükleniyor…";
  else if (agent && !agent.detect.installed) blocked = `${agent.label} bu bilgisayarda bulunamadı. ${agent.detect.hint ?? ""}`.trim();
  else if (runsInfo.busyElsewhere) blocked = "Başka bir projede kodlama sürüyor. Bitmesini bekle.";
  const health = testsInfo.health;
  return (
    <>
      {notice && <Notice tone="added" role="status" testId="accept-notice">{notice}</Notice>}
      {stepPlan ? (
        <StepPlanView stepPlan={stepPlan} />
      ) : (
      <p className="text-base">
        {plan.toVersionNumber === null ? (
          "Projede henüz sürüm yok."
        ) : plan.empty ? (
          <>Sürüm {plan.toVersionNumber} kodlandı. Planda yeni değişiklik yok.</>
        ) : (
          <>
            <span className="font-semibold">Yapılacak iş: </span>
            {plan.fromVersionNumber === null ? "İlk kodlama" : `Sürüm ${plan.fromVersionNumber}`} → <b>Sürüm {plan.toVersionNumber}</b>: {counts(plan)}
          </>
        )}
      </p>
      )}
      {!stepPlan && plan.toVersionNumber !== null && !plan.empty && (
        <div data-testid="mode-choice">
        <ChoiceList
          label="Çalışma biçimi"
          value={mode}
          onChange={setMode}
          options={[
            { value: "once", title: "Tek seferde", hint: "Bütün iş ustaya bir kerede verilir." },
            { value: "steps", title: "Adım adım", hint: "İş küçük adımlara bölünür. Her adımdan sonra durur; sen onaylayınca sıradaki adımı başlatırsın." },
          ]}
        />
        </div>
      )}
      {agent?.sandbox === "yok" && <Notice tone="modified">Bu usta klasörün dışına da yazabilir. Başlamadan önce Usta adımındaki uyarıyı oku.</Notice>}
      {hasTests && health?.failing && health.lastRun && (
        <Notice tone="removed" testId="tests-failing">
          <p>
            Testler kalıyor (son çalıştırma {formatDate(health.lastRun.createdAt)}).{" "}
            {health.nodeLevel
              ? health.brokenNodeIds.length > 0
                ? `Daha önce doğrulanıp bozulan düğümler: ${health.brokenNodeIds.map(nodeTitle).join(", ")}.`
                : "Kalan testler daha önce doğrulanmış bir düğümle eşleşmiyor."
              : "Düğüm düzeyinde bilgi için Usta adımında sonuç dosyasını tanımla."}
          </p>
        </Notice>
      )}
      {startError && <Notice tone="removed" role="alert">{startError}</Notice>}
      {actError && <Notice tone="removed" role="alert">{actError}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        {!stepPlan && mode === "steps" ? (
          <Button variant="primary" onClick={() => void createStepPlan()} busy={acting === "plan"} disabled={!!blocked || !!acting} data-testid="split-btn">
            <ListOrdered aria-hidden className="h-4 w-4" /> Adımlara böl
          </Button>
        ) : (
          <Button ref={startRef} variant="primary" onClick={() => setConfirmOpen(true)} busy={starting !== null} disabled={!!blocked} data-testid="start-btn">
            <Play aria-hidden className="h-4 w-4" /> {stepPlan ? `Adım ${stepPlan.currentStep + 1}: başlat` : "Kodla"}
          </Button>
        )}
        {stepPlan && (
          <Button ref={keepRef} variant="text" onClick={() => setCancelOpen(true)} disabled={!!acting || starting !== null} data-testid="plan-cancel-btn">Adım adım kodlamayı bırak</Button>
        )}
        {hasTests && (
          <Button onClick={runTests} busy={acting === "test"} disabled={!!acting || runsInfo.busyElsewhere} data-testid="run-tests-btn">
            <FlaskConical aria-hidden className="h-4 w-4" /> Testleri şimdi çalıştır
          </Button>
        )}
      </div>
      {blocked && <p className="text-base text-muted">{blocked}</p>}
      <Modal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Kodlama başlasın mı?"
        description={
          stepPlan
            ? `${agent?.label ?? "Usta"}, ${ws.path.split("/").filter(Boolean).slice(-2).join("/")} klasöründe Adım ${stepPlan.currentStep + 1} / ${stepPlan.steps.length} (${stepPlan.steps[stepPlan.currentStep]?.title ?? ""}, ${(stepPlan.steps[stepPlan.currentStep]?.nodes.length ?? 0) + (stepPlan.steps[stepPlan.currentStep]?.removed.length ?? 0)} iş) için çalışacak. Bu, ustanın kendi hesabını ya da modelini kullanır.`
            : `${agent?.label ?? "Usta"}, ${ws.path.split("/").filter(Boolean).slice(-2).join("/")} klasöründe ${plan.added + plan.modified + plan.removed} iş için çalışacak. Bu, ustanın kendi hesabını ya da modelini kullanır.`
        }
        onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
        onCloseAutoFocus={(e) => { e.preventDefault(); startRef.current?.focus(); }}
      >
        <div className="flex items-center justify-end gap-2">
          <Button ref={cancelRef} variant="text" onClick={() => setConfirmOpen(false)} data-testid="start-cancel">Vazgeç</Button>
          <Button variant="primary" onClick={() => { setConfirmOpen(false); void start(stepPlan?.id); }} data-testid="start-confirm">Başlat</Button>
        </div>
      </Modal>
      <Modal
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Adım adım kodlama bırakılsın mı?"
        description="Onayladığın adımların kodu ve commit'leri kalır. Kalan iş sonraki kodlamada yeniden hesaplanır."
        onOpenAutoFocus={(e) => { e.preventDefault(); cancelPlanRef.current?.focus(); }}
        onCloseAutoFocus={(e) => { e.preventDefault(); keepRef.current?.focus(); }}
      >
        <div className="flex items-center justify-end gap-2">
          <Button ref={cancelPlanRef} variant="text" onClick={() => setCancelOpen(false)} data-testid="plan-cancel-keep">Vazgeç</Button>
          <Button variant="danger" onClick={() => { setCancelOpen(false); void cancelStepPlan(); }} data-testid="plan-cancel-confirm">Bırak</Button>
        </div>
      </Modal>
      {starting !== null && <BusyLine message={profile ? "Model bağlantısı denetleniyor, ardından usta başlatılıyor…" : "Usta başlatılıyor…"} startedAt={starting} />}
      {hasTests && health?.lastRun && (
        <Disclosure title="Son test çalıştırması" open={isOpen("test", false)} onToggle={() => toggle("test", false)} summary={<TestBadge t={lastTest} />} testId="sec-test">
          <TestBlock c={c} t={lastTest} live={false} />
        </Disclosure>
      )}
    </>
  );
}

const STEP_STATE: Record<"done" | "current" | "pending", { label: string; tone: "added" | "accent" | "neutral" }> = {
  done: { label: "Tamam", tone: "added" },
  current: { label: "Sıradaki", tone: "accent" },
  pending: { label: "Bekliyor", tone: "neutral" },
};

/** Etkin adım planı: ilerleme, numaralı adımlar (sıradaki açık, ötekiler katlı). */
function StepPlanView({ stepPlan }: { stepPlan: StepPlanDto }) {
  const [open, setOpen] = useState<Record<number, boolean>>({});
  return (
    <div className="space-y-3" data-testid="step-plan">
      <p className="text-base">Adım adım kodlama: {stepPlan.currentStep} / {stepPlan.steps.length} adım tamam.</p>
      {stepPlan.skippedDone > 0 && <Notice>{stepPlan.skippedDone} iş zaten yapıldı işaretli; adımlara alınmadı.</Notice>}
      <ol className="divide-y divide-edge rounded-[12px] border border-edge px-3">
        {stepPlan.steps.map((st) => {
          const isOpen = open[st.index] ?? st.state === "current";
          const badge = STEP_STATE[st.state];
          return (
            <li key={st.index} data-testid={`step-row-${st.index}`}>
              <Disclosure
                title={`${st.index + 1}. ${st.title}`}
                open={isOpen}
                onToggle={() => setOpen((o) => ({ ...o, [st.index]: !isOpen }))}
                summary={<><span>{st.nodes.length + st.removed.length} iş</span><Badge tone={badge.tone}>{badge.label}</Badge></>}
              >
                <ul className="space-y-1 text-base">
                  {st.nodes.map((n) => (
                    <li key={n.id}><span className="text-muted">{TYPE_LABEL[n.type as keyof typeof TYPE_LABEL] ?? n.type}</span> {n.title}</li>
                  ))}
                  {st.removed.map((n) => (
                    <li key={n.id}>Kaldırılacak: {n.title}</li>
                  ))}
                </ul>
              </Disclosure>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Gösterilen çalıştırma bir adımsa üstte hangi adım olduğunu söyler. */
function StepLine({ run, stepPlan }: { run: RunDto | null; stepPlan: StepPlanDto | null }) {
  if (!run || !run.planId || run.stepIndex === null) return null;
  const plan = stepPlan && stepPlan.id === run.planId ? stepPlan : null;
  const title = plan?.steps[run.stepIndex]?.title;
  return (
    <p className="text-base font-semibold" data-testid="step-line">
      {plan ? `Adım ${run.stepIndex + 1} / ${plan.steps.length}${title ? `: ${title}` : ""}` : `Adım ${run.stepIndex + 1}`}
    </p>
  );
}

function Running({ c }: { c: CodePanelApi }) {
  const { phase, running, lastTest, shownRun, hasTests, acting, actError, stop, agentLabel, toggle, agentOpen, testOpen, agentLog, outRef, stickRef } = c;
  const run = running;
  const t = lastTest;
  const startedAt = run ? Date.parse(run.startedAt) : t ? Date.parse(t.startedAt) : Date.now();
  return (
    <>
      <StepLine run={shownRun} stepPlan={c.stepPlan} />
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone="accent" icon={<Spinner className="h-3 w-3" />}>{phase === "test" ? "Test çalışıyor" : "Çalışıyor"}</Badge>
        <span className="text-base text-muted">{run ? agentLabel(run.agentId) : "Test"} · geçen süre {elapsedText(Date.now() - startedAt)}</span>
        <Button variant="danger" className="ml-auto" onClick={stop} busy={acting === "stop"} data-testid="stop-btn">
          <Square aria-hidden className="h-4 w-4" /> Durdur
        </Button>
      </div>
      <RoundLine run={shownRun} hasTests={hasTests} />
      {run && (
        <Disclosure title="Usta çıktısı" open={agentOpen} onToggle={() => toggle("agent", phase === "agent")} summary={<Badge tone={STATUS_TONE[run.status]}>{run.statusLabel}</Badge>} testId="sec-agent">
          <Term lines={agentLog.lines} trimmed={agentLog.trimmed} boxRef={outRef} stickRef={stickRef} label="Usta canlı çıktısı" />
        </Disclosure>
      )}
      {hasTests && (
        <Disclosure title="Test" open={testOpen} onToggle={() => toggle("test", phase === "test")} summary={<TestBadge t={t} />} testId="sec-test">
          <TestBlock c={c} t={t} live />
        </Disclosure>
      )}
      {actError && <Notice tone="removed" role="alert">{actError}</Notice>}
      <p className="text-base text-muted">Durdur, çalışan süreci ve varsa sonraki düzeltme turlarını durdurur.</p>
      {run && run.taskNodeIds.length > 0 && run.status === "running" && <p className="text-base text-muted">Haritada işlenen {run.taskNodeIds.length} düğüm Yazılıyor rozetiyle görünür.</p>}
    </>
  );
}

/** Çalıştır adımı açılınca (sonuç hazırken): geçmiş turun çıktısı, katlı. */
function RunOutput({ c }: { c: CodePanelApi }) {
  const { pending, hasTests, lastTest, agentOpen, testOpen, toggle, agentLog, outRef, stickRef, shownRun } = c;
  if (!pending) return null;
  return (
    <>
      <RoundLine run={shownRun} hasTests={hasTests} />
      <Disclosure title="Usta çıktısı" open={agentOpen} onToggle={() => toggle("agent", false)} summary={<Badge tone={STATUS_TONE[pending.status]}>{pending.statusLabel}</Badge>} testId="sec-agent">
        <Term lines={agentLog.lines} trimmed={agentLog.trimmed} boxRef={outRef} stickRef={stickRef} compact label="Usta çıktısı" />
      </Disclosure>
      {hasTests && (
        <Disclosure title="Test" open={testOpen} onToggle={() => toggle("test", false)} summary={<TestBadge t={lastTest} />} testId="sec-test">
          <TestBlock c={c} t={lastTest} live={false} />
        </Disclosure>
      )}
    </>
  );
}

function RoundLine({ run, hasTests }: { run: RunDto | null; hasTests: boolean }) {
  if (!run || !hasTests || run.maxFixRounds <= 0) return null;
  return (
    <p className="text-base text-muted" data-testid="round-counter">
      Tur <b className="text-fg">{run.round}/{run.maxFixRounds + 1}</b>
      {run.round > 1 ? ` · ${run.round - 1}. düzeltme turu` : " · ilk çalıştırma"}
    </p>
  );
}

function TestBadge({ t }: { t: TestRunDto | null }) {
  if (!t) return null;
  return <Badge tone={TEST_TONE[t.status] ?? "neutral"} icon={t.status === "running" ? <Spinner className="h-3 w-3" /> : undefined}>{t.statusLabel}</Badge>;
}

function TestBlock({ c, t, live }: { c: CodePanelApi; t: TestRunDto | null; live: boolean }) {
  const { ws, testLog, testOutRef, testStickRef } = c;
  return (
    <>
      <p className="break-all font-mono text-sm text-muted" data-testid="test-command-line">$ {ws?.testCommand}</p>
      {t && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base" data-testid="test-result">
          <TestBadge t={t} />
          {t.exitCode !== null && <span className="text-muted">çıkış kodu {t.exitCode}</span>}
          {t.durationMs !== null && <span className="text-muted">{elapsedText(t.durationMs)}</span>}
          {t.junit && (
            <span className="text-muted">
              {t.junit.total} test · <span className="text-added">{t.junit.passed} geçti</span> · <span className="text-removed">{t.junit.failed} kaldı</span>
              {t.junit.skipped > 0 ? ` · ${t.junit.skipped} atlandı` : ""}
            </span>
          )}
        </p>
      )}
      {t?.errorMessage && <Notice tone="removed">{t.errorMessage}</Notice>}
      {t?.junitNote && <p className="text-sm text-muted">Sonuç dosyası: {t.junitNote}</p>}
      {!t && <p className="text-base text-muted">Henüz test çalıştırılmadı.</p>}
      {t && <Term lines={testLog.lines} trimmed={testLog.trimmed} boxRef={testOutRef} stickRef={testStickRef} compact={!live} testId="test-output" label="Test çıktısı" />}
    </>
  );
}

/** Koyu zeminli, mono canlı çıktı. DOM'da en çok MAX_LINES satır (kanca eskileri atar); kullanıcı yukarı kaydırdıysa otomatik alta kaydırma durur. */
function Term({ lines, trimmed, boxRef, stickRef, compact, testId = "run-output", label }: { lines: OutLine[]; trimmed: boolean; boxRef: React.RefObject<HTMLDivElement | null>; stickRef: React.RefObject<boolean>; compact?: boolean; testId?: string; label: string }) {
  return (
    <div
      ref={boxRef}
      role="log"
      aria-live="off"
      aria-label={label}
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className={clsx("overflow-auto rounded-[10px] border border-edge-strong bg-term-bg p-4 font-mono text-sm leading-[22px] text-term-fg", compact ? "max-h-52" : "h-[360px] max-h-[60vh] min-h-[320px]")}
      data-testid={testId}
    >
      {trimmed && <p className="mb-2 text-term-muted">Önceki çıktı kısaltıldı. Son {MAX_LINES} satır gösteriliyor.</p>}
      {lines.length === 0 && <p className="text-term-muted">Çıktı bekleniyor…</p>}
      {lines.map((l) => (
        <div key={l.id} className={clsx("whitespace-pre-wrap break-all", l.kind === "error" && "text-term-error", l.kind === "tool" && "text-term-tool", l.kind === "info" && "text-term-muted")}>{l.text || " "}</div>
      ))}
    </div>
  );
}

/* ---------------- 4 Sonuç ---------------- */

function ResultStep({ c, n, open, onToggle }: { c: CodePanelApi; n: StepId; open: boolean; onToggle: () => void }) {
  const { ws, phase, lastTest, pending } = c;
  const summary = !ws ? "Önce klasörü seç." : phase === "agent" || phase === "test" ? "Çalışma bitince sonuç burada görünür." : phase === "decide" ? "Sonuç hazır." : lastTest ? `Son test: ${lastTest.statusLabel}` : "Henüz sonuç yok.";
  return (
    <Step n={n} title="Sonuç" open={open} summary={summary} actionLabel="Göster" onToggle={phase === "decide" ? onToggle : undefined} testId="step-result">
      {phase === "decide" && pending ? <Decide c={c} run={pending} /> : <p className="text-base text-muted">Çalışma bitince sonuç burada görünür.</p>}
    </Step>
  );
}

function Decide({ c, run }: { c: CodePanelApi; run: RunDto }) {
  const { hasTests, lastTest, files, openFile, diff, checked, setChecked, manual, confirmRevert, setConfirmRevert, confirmForce, setConfirmForce, acting, actError, accept, revert, runTests, toggleManual, showDiff, nodeTitle } = c;
  const lt = run.latestTest ?? lastTest;
  const ids = run.taskNodeIds;
  const totalAdd = (files ?? []).reduce((a, f) => a + (f.added ?? 0), 0);
  const totalDel = (files ?? []).reduce((a, f) => a + (f.deleted ?? 0), 0);
  const testsPassed = lt?.status === "passed";
  const testFailed = !!lt && (lt.status === "failed" || lt.status === "timeout");
  const exhausted = Boolean(hasTests && testFailed && run.maxFixRounds > 0 && run.round - 1 >= run.maxFixRounds);
  const canAccept = !hasTests || testsPassed;
  const openManualNodes = new Set(manual.filter((m) => !m.checked).map((m) => m.nodeId));
  const manualDone = manual.filter((m) => m.checked).length;
  const manualByNode = useMemo(() => {
    const m = new Map<string, ManualCheckDto[]>();
    for (const x of manual) m.set(x.nodeId, [...(m.get(x.nodeId) ?? []), x]);
    return m;
  }, [manual]);
  const busyAny = !!acting;
  const isStep = Boolean(run.planId);
  return (
    <>
      <StepLine run={run} stepPlan={c.stepPlan} />
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={STATUS_TONE[run.status] ?? "neutral"}>{run.statusLabel}</Badge>
        <span className="text-base text-muted">{c.agentLabel(run.agentId)}{run.endedAt ? ` · ${elapsedText(Date.parse(run.endedAt) - Date.parse(run.startedAt))}` : ""}</span>
        {hasTests && <TestBadge t={lt} />}
      </div>

      {run.errorMessage && <Notice tone="removed" role="alert">{run.errorMessage}</Notice>}
      {hasTests && testsPassed && <Notice tone="added" testId="banner-passed"><p className="font-semibold">Testler geçti.</p><p>Kabul et'e basarsan işaretli düğümler Doğrulandı olur.</p></Notice>}
      {hasTests && testFailed && !exhausted && <Notice tone="removed" testId="banner-failed"><p className="font-semibold">Testler kaldı{run.maxFixRounds === 0 ? " (otomatik düzeltme kapalı)" : ""}.</p><p>Kabul et şimdilik kapalı. Testi geçirmeden kabul etmek için Yine de kabul et'i kullanabilirsin.</p></Notice>}
      {exhausted && (
        <Notice tone="removed" testId="banner-exhausted">
          <p className="font-semibold">{run.maxFixRounds} düzeltme denemesinde geçmedi.</p>
          <p>Yine de kabul et dersen düğümler yalnız Yapıldı olur. Geri al dersen tüm turlar geri alınır. Ya da klasörde kendin düzeltip testi yeniden çalıştırırsın.</p>
        </Notice>
      )}
      {hasTests && !lt && run.status !== "done" && <p className="text-base text-muted">Usta başarıyla bitmediği için test çalıştırılmadı. İstersen testi elle çalıştırabilirsin.</p>}
      {run.reportedNotes && <p className="text-base text-muted">Ustanın notu: {run.reportedNotes}</p>}

      <section aria-label="Değişen dosyalar">
        <Fold title="Değişen dosyalar" count={files?.length}>
          {files === null ? (
            <Spinner className="h-5 w-5 text-accent2" />
          ) : files.length === 0 ? (
            <p className="text-base text-muted">Hiçbir dosya değişmedi.</p>
          ) : (
            <>
              <p className="mb-1 text-sm text-muted">{files.length} dosya · <span className="text-added">+{totalAdd}</span> <span className="text-removed">−{totalDel}</span>. Farkı görmek için dosyaya bas.</p>
              <ul>
                {files.map((f) => (
                  <li key={f.path}>
                    <button
                      type="button"
                      onClick={() => void showDiff(f.path)}
                      aria-expanded={openFile === f.path}
                      className={clsx("flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] px-2 text-left text-sm hover:bg-panel2", openFile === f.path && "bg-panel2")}
                    >
                      <FileDiff aria-hidden className="h-4 w-4 shrink-0 text-muted" />
                      <span className="min-w-0 flex-1 truncate font-mono" title={f.path}>{f.path}</span>
                      {f.binary ? <span className="text-muted">ikili</span> : <><span className="text-added">+{f.added}</span><span className="text-removed">−{f.deleted}</span></>}
                    </button>
                    {openFile === f.path && <DiffView diff={diff} path={f.path} />}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Fold>
      </section>

      <section aria-label="Biten işler" className="space-y-1">
        <h3 className="text-[17px] font-semibold leading-6">Hangi işler bitti? <span className="text-base font-normal text-muted">({checked.size}/{ids.length})</span></h3>
        {ids.length === 0 ? (
          <p className="text-base text-muted">Görevde düğüm yok.</p>
        ) : (
          <>
            <p className="text-base text-muted">{run.chainReportedDone.length > 0 ? "Ustanın bitti dedikleri işaretli. İstersen değiştir." : "Usta biten düğüm bildirmedi. Bitenleri kendin işaretle."}</p>
            <ul>
              {ids.map((id) => (
                <li key={id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-base">
                    <Checkbox
                      checked={checked.has(id)}
                      onChange={() => setChecked((cur) => { const nx = new Set(cur); if (nx.has(id)) nx.delete(id); else nx.add(id); return nx; })}
                    />
                    <span>
                      {nodeTitle(id)}
                      {canAccept && hasTests && openManualNodes.has(id) && checked.has(id) && <span className="block text-sm text-modified">Elle kontrolleri açık: Doğrulandı yerine Yapıldı olur.</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {manual.length > 0 && (
        <section aria-label="Elle kontrol" className="space-y-1" data-testid="sec-manual">
          <h3 className="text-[17px] font-semibold leading-6">Elle kontrol <span className="text-base font-normal text-muted">({manualDone}/{manual.length})</span></h3>
          <p className="text-base text-muted">Bunları kendin dene. Elle kontrolü olan bir düğümün Doğrulandı olması için hepsi işaretli olmalı.</p>
          {[...manualByNode].map(([nodeId, list]) => (
            <div key={nodeId}>
              <p className="mt-2 text-base font-semibold">{nodeTitle(nodeId)}</p>
              {list.map((m) => (
                <label key={m.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-base">
                  <Checkbox checked={m.checked} onChange={() => void toggleManual(m)} data-testid="manual-check" />
                  <span className={m.checked ? "text-muted line-through" : ""}>{m.text}</span>
                </label>
              ))}
            </div>
          ))}
        </section>
      )}

      {actError && <Notice tone="removed" role="alert">{actError}</Notice>}
      {confirmRevert ? (
        <Notice tone="removed" role="alert">
          <p>{isStep ? `Yalnız bu adım geri alınır: çalışma klasörü adımın başlangıcındaki hâline döner, önceki adımların commit'leri kalır. Ustanın ${run.round > 1 ? `${run.round} turdaki` : "bu adımdaki"} değişiklikleri silinir. Plan aynı adımda kalır.` : `Çalışma klasörü ilk çalıştırmadan önceki hâline döner. Ustanın ${run.round > 1 ? `${run.round} turdaki` : "bu çalıştırmadaki"} tüm değişiklikleri silinir. Plana yeni sürüm yazılmaz.`}</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button variant="danger" onClick={() => void revert()} busy={acting === "revert"}>Evet, geri al</Button>
            <Button variant="text" onClick={() => setConfirmRevert(false)} disabled={acting === "revert"}>Vazgeç</Button>
          </div>
        </Notice>
      ) : confirmForce ? (
        <Notice tone="modified" role="alert" testId="confirm-force">
          <p>Testler geçmedi. Düğümler yalnız Yapıldı olur, Doğrulandı olmaz. Devam edilsin mi?</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button variant="primary" onClick={() => void accept(true)} busy={acting === "force"}>Evet, yine de kabul et</Button>
            <Button variant="text" onClick={() => setConfirmForce(false)} disabled={acting === "force"}>Vazgeç</Button>
          </div>
        </Notice>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => void accept(false)} busy={acting === "accept"} disabled={busyAny || !canAccept} data-testid="accept-btn">
              <Check aria-hidden className="h-4 w-4" /> {isStep ? "Bu adımı onayla" : "Kabul et"}
            </Button>
            <Button variant="danger" onClick={() => setConfirmRevert(true)} disabled={busyAny} data-testid="revert-btn">
              <Undo2 aria-hidden className="h-4 w-4" /> {isStep ? "Bu adımı geri al" : "Geri al"}
            </Button>
            {hasTests && !canAccept && (
              <Button onClick={() => setConfirmForce(true)} disabled={busyAny} data-testid="force-btn">Yine de kabul et</Button>
            )}
            {hasTests && (
              <Button onClick={() => void runTests()} busy={acting === "test"} disabled={busyAny} data-testid="rerun-btn">
                <RotateCw aria-hidden className="h-4 w-4" /> {lt ? "Testi yeniden çalıştır" : "Testi çalıştır"}
              </Button>
            )}
          </div>
          <p className="text-sm text-muted">
            {isStep
              ? `Onaylayınca bu adımın değişiklikleri proje klasöründe commit'lenir, işaretli düğümler ${hasTests ? "testler geçtiyse Doğrulandı" : "Yapıldı"} olur ve sıradaki adım gösterilir. İşaretlemediğin düğümler "kalanlar" adımı olarak sıraya girer. Model çağrılmaz.`
              : `${hasTests ? "Kabul et: testler geçtiyse işaretli düğümler tek yeni sürümde Doğrulandı olur." : "Kabul et: işaretli düğümler tek yeni sürümde Yapıldı olur."} Model çağrılmaz.`}
          </p>
        </div>
      )}
    </>
  );
}

function DiffView({ diff, path }: { diff: { text: string; truncated: boolean } | "loading" | null; path: string }) {
  const rows = useMemo(() => (diff && diff !== "loading" ? diff.text.split("\n").slice(0, 2000) : []), [diff]);
  if (diff === "loading" || diff === null) return <div className="p-3"><Spinner className="h-5 w-5 text-accent2" /></div>;
  return (
    <div tabIndex={0} aria-label={`Fark: ${path}`} className="mb-2 mt-1 max-h-80 overflow-auto rounded-[10px] border border-edge-strong bg-term-bg py-2 font-mono text-sm leading-[22px] text-term-fg" data-testid="diff-view">
      {rows.map((l, i) => {
        const header = /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity)/.test(l);
        return (
          <div
            key={i}
            className={clsx("whitespace-pre-wrap break-all px-3", header && "text-term-muted", !header && l.startsWith("+") && "bg-term-added/15 text-term-added", !header && l.startsWith("-") && "bg-term-error/15 text-term-error", l.startsWith("@@") && "text-term-tool")}
          >
            {l || " "}
          </div>
        );
      })}
      {diff.truncated && <p className="px-3 text-term-muted">Fark çok uzun, kısaltıldı.</p>}
    </div>
  );
}
