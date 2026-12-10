"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, Play, Square, FolderGit2, Check, Undo2, FileDiff, ChevronRight, FlaskConical, RotateCw } from "lucide-react";
import type { StructureNode } from "@/lib/types";
import {
  clientApi,
  formatDate,
  type AgentConfig,
  type AgentInfoDto,
  type ManualCheckDto,
  type ProfileDto,
  type RunDto,
  type RunsInfoDto,
  type TestHealthDto,
  type TestRunDto,
  type WorkspaceDto,
  type ChangedFile,
} from "@/lib/client-api";
import { Badge, BusyText, Button, Input, Select, Spinner } from "./ui";

/** DOM'da tutulan en çok çıktı satırı (uzun çıktıda eskiler atılır). */
const MAX_LINES = 400;
/** Yeniden bağlanırken log'un yalnız son bu kadar baytı okunur. */
const TAIL_BYTES = 200_000;
const FINISHED = ["done", "failed", "stopped", "timeout", "interrupted"];

interface OutLine {
  id: number;
  text: string;
  kind?: string;
}

interface Props {
  projectId: string;
  /** Son sürümün düğümleri (başlık göstermek için). */
  nodes: StructureNode[];
  /** Sekme görünür mü (görünür olunca ajan listesi tazelenir). */
  visible: boolean;
  /** O an işlenen düğüm kimlikleri (haritadaki "yazılıyor" rozeti için). */
  onCodingNodes: (ids: string[]) => void;
  /** "Kabul et" sonrası: yeni sürüm yazıldıysa numarası; message: kullanıcıya gösterilecek ek bilgi (ör. doğrulanamayan düğümler). */
  onAccepted: (versionNumber: number | null, message?: string) => void;
  /** Test çalıştırması bitti ya da kabul edildi: harita/dashboard "testler kalıyor" ve "bozuldu" bilgisini tazeler. */
  onTestsChanged: () => void;
  onOpenSettings: () => void;
}

const isLocalUrl = (u: string) => {
  try {
    const h = new URL(u).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".local") || /^(10|192\.168)\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  } catch {
    return false;
  }
};

function elapsedText(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${String(sec % 60).padStart(2, "0")} sn`;
}

type Tone = "neutral" | "added" | "modified" | "removed" | "accent";
const STATUS_TONE: Record<string, Tone> = {
  running: "accent",
  testing: "accent",
  done: "added",
  accepted: "added",
  failed: "removed",
  timeout: "removed",
  interrupted: "removed",
  stopped: "modified",
  reverted: "neutral",
};
const TEST_TONE: Record<string, Tone> = { running: "accent", passed: "added", failed: "removed", timeout: "removed", error: "removed", stopped: "modified", interrupted: "removed" };

/** Canlı çıktı (SSE). EventSource koparsa Last-Event-ID ile kaldığı yerden bağlanır. `key` null ise bağlanmaz. */
function useLogStream(key: string | null, makeUrl: (offset: number) => string, logSize: () => number, onEnd: () => void) {
  const [lines, setLines] = useState<OutLine[]>([]);
  const [trimmed, setTrimmed] = useState(false);
  const bufRef = useRef<OutLine[]>([]);
  const seqRef = useRef(0);
  const cb = useRef({ makeUrl, logSize, onEnd });
  cb.current = { makeUrl, logSize, onEnd };
  useEffect(() => {
    bufRef.current = [];
    setLines([]);
    setTrimmed(false);
    if (!key) return;
    const offset = Math.max(0, cb.current.logSize() - TAIL_BYTES);
    if (offset > 0) setTrimmed(true);
    let skipFirst = offset > 0; // ortadan başlayan ilk satır yarım olabilir
    let total = 0;
    const es = new EventSource(cb.current.makeUrl(offset));
    const flush = () => {
      if (bufRef.current.length === 0) return;
      const add = bufRef.current;
      bufRef.current = [];
      total += add.length;
      if (total > MAX_LINES) setTrimmed(true);
      setLines((prev) => [...prev, ...add].slice(-MAX_LINES));
    };
    const timer = setInterval(flush, 120);
    es.addEventListener("line", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { text: string; parsed?: { kind: string; text: string } };
      if (skipFirst) {
        skipFirst = false;
        return;
      }
      if (d.parsed) {
        if (!d.parsed.text) return;
        for (const t of d.parsed.text.split("\n")) bufRef.current.push({ id: ++seqRef.current, text: t, kind: d.parsed.kind });
      } else bufRef.current.push({ id: ++seqRef.current, text: d.text });
    });
    es.addEventListener("end", () => {
      flush();
      es.close();
      cb.current.onEnd();
    });
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        flush();
        cb.current.onEnd();
      }
    };
    return () => {
      clearInterval(timer);
      es.close();
    };
  }, [key]);
  return { lines, trimmed };
}

/** Katlanabilir bölüm: varsayılan yalnız o anki adım açık; kullanıcı tıklayınca kendi seçimi geçerli olur. */
function Section({ title, badge, open, onToggle, children, testId }: { title: string; badge?: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <div className="rounded-lg border border-edge bg-panel2/30" data-testid={testId}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-left text-xs font-semibold text-muted hover:text-fg">
        <ChevronRight className={clsx("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-90")} />
        <span>{title}</span>
        <span className="ml-auto flex items-center gap-1">{badge}</span>
      </button>
      {open && <div className="space-y-2 border-t border-edge/60 p-2.5">{children}</div>}
    </div>
  );
}

const Hint = () => (
  <p className="text-[10px] leading-relaxed text-muted">
    Komut kabuk olmadan çalışır: boşlukla bölünür, tırnak kullanılabilir; <code>|</code> <code>&amp;&amp;</code> <code>;</code> gibi kabuk işleçleri çalışmaz. Unity projelerinde testleri sessiz (ses çalmayan, başsız) çalıştıran biçimi kullanın.
  </p>
);

function TestFields({ command, resultFile, onCommand, onResultFile }: { command: string; resultFile: string; onCommand: (v: string) => void; onResultFile: (v: string) => void }) {
  return (
    <div className="space-y-2">
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-muted">Test komutu (isteğe bağlı)</span>
        <Input value={command} onChange={(e) => onCommand(e.target.value)} placeholder="npm test" data-testid="test-command" />
      </label>
      <Hint />
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-muted">Sonuç dosyası (isteğe bağlı, JUnit XML, çalışma klasörüne göreli)</span>
        <Input value={resultFile} onChange={(e) => onResultFile(e.target.value)} placeholder="reports/junit.xml" data-testid="test-result-file" />
      </label>
      <p className="text-[10px] leading-relaxed text-muted">Tanımlıysa uygulama dosyayı okur ve daha önce "Doğrulandı" olup testi kalan düğümleri haritada "Bozuldu" gösterir. Yoksa yalnız "testler kalıyor" uyarısı çıkar.</p>
    </div>
  );
}

export default function CodePanel({ projectId, nodes, visible, onCodingNodes, onAccepted, onTestsChanged, onOpenSettings }: Props) {
  const [agents, setAgents] = useState<{ list: AgentInfoDto[]; config: AgentConfig } | null>(null);
  const [profiles, setProfiles] = useState<ProfileDto[]>([]);
  const [ws, setWs] = useState<WorkspaceDto | null | undefined>(undefined);
  const [runsInfo, setRunsInfo] = useState<RunsInfoDto>({ runs: [], activeRunId: null, activeTestRunId: null, busyElsewhere: false });
  const [testsInfo, setTestsInfo] = useState<{ tests: TestRunDto[]; health: TestHealthDto | null }>({ tests: [], health: null });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [cmdInput, setCmdInput] = useState("");
  const [resultInput, setResultInput] = useState("");
  /** Hazır görünümündeki test ayarı taslağı (null = düzenlenmiyor; kayıtlı değerler gösterilir). */
  const [draft, setDraft] = useState<{ command: string; resultFile: string } | null>(null);
  const [pathBusy, setPathBusy] = useState(false);
  const [pathError, setPathError] = useState<string | null>(null);
  const [starting, setStarting] = useState<number | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [files, setFiles] = useState<ChangedFile[] | null>(null);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ text: string; truncated: boolean } | "loading" | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState<ManualCheckDto[]>([]);
  const [confirmRevert, setConfirmRevert] = useState(false);
  const [confirmForce, setConfirmForce] = useState(false);
  const [acting, setActing] = useState<"accept" | "force" | "revert" | "stop" | "test" | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openKeys, setOpenKeys] = useState<Record<string, boolean>>({});
  const [, tick] = useState(0);
  const outRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const testOutRef = useRef<HTMLDivElement>(null);
  const testStickRef = useRef(true);

  // Proje değişince eski projenin geç gelen yanıtı yeni projenin durumunu ezmesin.
  const currentProject = useRef(projectId);
  currentProject.current = projectId;
  const reload = useCallback(async () => {
    try {
      const [w, r, t] = await Promise.all([clientApi.getWorkspace(projectId), clientApi.listRuns(projectId), clientApi.listTests(projectId)]);
      if (currentProject.current !== projectId) return null;
      setWs(w.workspace);
      setRunsInfo(r);
      setTestsInfo({ tests: t.tests, health: t.health });
      setLoadError(null);
      return r;
    } catch (e) {
      if (currentProject.current === projectId) setLoadError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [projectId]);

  // Proje değişince her şey sıfırlanır; yenileme sırasında sürmekte olan çalıştırma listeden bulunup yeniden bağlanılır.
  useEffect(() => {
    setWs(undefined);
    setRunsInfo({ runs: [], activeRunId: null, activeTestRunId: null, busyElsewhere: false });
    setTestsInfo({ tests: [], health: null });
    setFiles(null);
    setOpenFile(null);
    setDiff(null);
    setManual([]);
    setStartError(null);
    setActError(null);
    setNotice(null);
    setConfirmRevert(false);
    setConfirmForce(false);
    setPathInput("");
    setCmdInput("");
    setResultInput("");
    setDraft(null);
    setPathError(null);
    void reload();
  }, [projectId, reload]);

  // Sekme görünür olunca ajan/profil listesi tazelenir (ayarlar penceresinde değişmiş olabilir).
  useEffect(() => {
    if (!visible) return;
    clientApi.agents().then((a) => setAgents({ list: a.agents, config: a.config })).catch(() => undefined);
    clientApi.listProfiles().then((p) => setProfiles(p.profiles)).catch(() => undefined);
    void reload();
  }, [visible, reload]);

  const latest = runsInfo.runs[0] ?? null;
  const pending = latest && FINISHED.includes(latest.status) ? latest : null;
  const running = runsInfo.runs.find((r) => r.id === runsInfo.activeRunId) ?? null;
  const standaloneTest = !running && runsInfo.activeTestRunId ? testsInfo.tests.find((t) => t.id === runsInfo.activeTestRunId) ?? null : null;
  type Phase = "setup" | "agent" | "test" | "decide" | "ready";
  const phase: Phase = !ws ? "setup" : running ? (running.status === "testing" ? "test" : "agent") : standaloneTest ? "test" : pending ? "decide" : "ready";
  const shownRun: RunDto | null = running ?? pending;
  const hasTests = Boolean(ws?.testCommand);
  const lastTest: TestRunDto | null = shownRun?.latestTest ?? standaloneTest ?? (phase === "ready" ? testsInfo.tests[0] ?? null : null);

  // Süren iş (ajan, test, zincir) varken durum birkaç saniyede bir tazelenir: tur geçişleri ve test sonucu panele yansır.
  const activeKey = runsInfo.activeRunId ?? runsInfo.activeTestRunId;
  useEffect(() => {
    if (!activeKey) return;
    const t = setInterval(() => void reload(), 1500);
    return () => clearInterval(t);
  }, [activeKey, reload]);

  // Test bitince (yeni "geçti/kaldı") harita/dashboard bilgisi tazelenir.
  const finishedTestId = lastTest && lastTest.status !== "running" ? lastTest.id : null;
  const seenTestRef = useRef<string | null>(null);
  useEffect(() => {
    if (finishedTestId && seenTestRef.current !== finishedTestId) {
      if (seenTestRef.current !== null) onTestsChanged();
      seenTestRef.current = finishedTestId;
    }
  }, [finishedTestId, onTestsChanged]);

  // Haritadaki "yazılıyor" rozeti.
  useEffect(() => {
    onCodingNodes(running && running.status === "running" ? running.taskNodeIds : []);
  }, [running, onCodingNodes]);
  useEffect(() => () => onCodingNodes([]), [onCodingNodes]);

  // Bölümler: varsayılan yalnız o anki adım açık; adım değişince kullanıcının elle açıp kapattıkları sıfırlanır.
  useEffect(() => setOpenKeys({}), [phase, shownRun?.id]);
  const isOpen = (key: string, def: boolean) => openKeys[key] ?? def;
  const toggle = (key: string, def: boolean) => setOpenKeys((o) => ({ ...o, [key]: !(o[key] ?? def) }));

  // Canlı çıktılar: ajan logu (çalışan ya da kararı bekleyen tur) ve test logu.
  const agentOpen = isOpen("agent", phase === "agent");
  const agentLog = useLogStream(agentOpen && shownRun ? shownRun.id : null, (o) => clientApi.streamUrl(projectId, shownRun!.id, o), () => shownRun?.logSize ?? 0, () => void reload());
  const testOpen = isOpen("test", phase === "test");
  const testLog = useLogStream(testOpen && lastTest ? lastTest.id : null, (o) => clientApi.testStreamUrl(projectId, lastTest!.id, o), () => lastTest?.logSize ?? 0, () => void reload());

  // Otomatik alta kaydır (kullanıcı yukarı kaydırdıysa dokunma).
  useEffect(() => {
    const el = outRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [agentLog.lines]);
  useEffect(() => {
    const el = testOutRef.current;
    if (el && testStickRef.current) el.scrollTop = el.scrollHeight;
  }, [testLog.lines]);

  // Geçen süre sayacı
  useEffect(() => {
    if (phase !== "agent" && phase !== "test") return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Bitmiş çalıştırma: dosya listesi, işaretli düğümler ve elle test listesi
  const pendingId = phase === "decide" ? pending!.id : null;
  const pendingVersionId = phase === "decide" ? pending!.toVersionId : null;
  useEffect(() => {
    setFiles(null);
    setOpenFile(null);
    setDiff(null);
    setConfirmRevert(false);
    setConfirmForce(false);
    setActError(null);
    setManual([]);
    if (!pendingId) return;
    clientApi.runFiles(projectId, pendingId).then((r) => setFiles(r.files)).catch((e) => setActError(e instanceof Error ? e.message : String(e)));
    if (pendingVersionId) clientApi.manualChecks(projectId, pendingVersionId).then((r) => setManual(r.checks)).catch(() => undefined);
    const run = runsInfo.runs.find((r) => r.id === pendingId);
    setChecked(new Set(run?.chainReportedDone ?? []));
    // runsInfo bilerek bağımlılık değil
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingId, projectId]);

  const agentId = ws ? ws.agentId ?? agents?.config.defaultAgentId ?? null : null;
  const agent = agents?.list.find((a) => a.id === agentId) ?? null;
  const profile = ws?.modelProfileId ? profiles.find((p) => p.id === ws.modelProfileId) ?? null : null;
  const agentLabel = (id: string) => agents?.list.find((a) => a.id === id)?.label ?? id;
  const nodeTitle = (id: string) => nodes.find((n) => n.id === id)?.title ?? id;

  const savePath = async () => {
    setPathBusy(true);
    setPathError(null);
    try {
      const { workspace } = await clientApi.saveWorkspace(projectId, { path: pathInput, testCommand: cmdInput, testResultFile: resultInput });
      setWs(workspace);
      void reload();
    } catch (e) {
      setPathError(e instanceof Error ? e.message : String(e));
    } finally {
      setPathBusy(false);
    }
  };

  const saveChoice = async (b: { agentId?: string | null; modelProfileId?: string | null; testCommand?: string; testResultFile?: string }) => {
    try {
      const { workspace } = await clientApi.saveWorkspace(projectId, b);
      setWs(workspace);
      setStartError(null);
      void reload();
      return true;
    } catch (e) {
      setStartError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  const start = async () => {
    setStartError(null);
    setNotice(null);
    setStarting(Date.now());
    try {
      await clientApi.startRun(projectId);
      stickRef.current = true;
      await reload();
    } catch (e) {
      setStartError(e instanceof Error ? e.message : String(e));
      void reload();
    } finally {
      setStarting(null);
    }
  };

  const stop = async () => {
    setActing("stop");
    setActError(null);
    try {
      if (running) await clientApi.stopRun(projectId, running.id);
      else if (standaloneTest) await clientApi.stopTest(projectId, standaloneTest.id);
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
    }
  };

  /** Testi şimdi çalıştır: bekleyen çalıştırma varsa ona bağlı (Kabul et bu sonuca bakar), yoksa bağımsız. */
  const runTests = async () => {
    setActing("test");
    setActError(null);
    setStartError(null);
    try {
      await clientApi.startTest(projectId, pending?.id);
      testStickRef.current = true;
      await reload();
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
    }
  };

  const accept = async (force: boolean) => {
    if (!pending) return;
    setActing(force ? "force" : "accept");
    setActError(null);
    try {
      const res = await clientApi.acceptRun(projectId, pending.id, [...checked], force);
      const parts = [res.mode === "verified" ? "Düğümler \"Doğrulandı\" oldu." : "Düğümler \"Tamamlandı\" olarak işlendi (testler doğrulamadı)."];
      if (res.downgraded.length > 0) parts.push(`${res.downgraded.map((d) => nodeTitle(d.nodeId)).join(", ")}: ${res.downgraded[0].reason}`);
      setNotice(parts.join(" "));
      onAccepted(res.version?.versionNumber ?? null, parts.join(" "));
      setConfirmForce(false);
      await reload();
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
    }
  };

  const revert = async () => {
    if (!pending) return;
    setActing("revert");
    setActError(null);
    try {
      await clientApi.revertRun(projectId, pending.id);
      setConfirmRevert(false);
      await reload();
      onTestsChanged();
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
    }
  };

  const toggleManual = async (c: ManualCheckDto) => {
    try {
      const { check } = await clientApi.setManualChecked(projectId, c.id, !c.checked);
      setManual((m) => m.map((x) => (x.id === check.id ? check : x)));
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    }
  };

  const showDiff = async (p: string) => {
    if (!pending) return;
    if (openFile === p) {
      setOpenFile(null);
      setDiff(null);
      return;
    }
    setOpenFile(p);
    setDiff("loading");
    try {
      const d = await clientApi.runDiff(projectId, pending.id, p);
      setDiff({ text: d.diff, truncated: d.truncated });
    } catch (e) {
      setDiff({ text: e instanceof Error ? e.message : String(e), truncated: false });
    }
  };

  // ---------------- görünümler ----------------
  if (ws === undefined) {
    return loadError ? <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{loadError}</p> : <div className="flex justify-center py-6"><Spinner className="h-5 w-5 text-accent2" /></div>;
  }

  const agentSelect = ws && agents && (
    <div className="space-y-2 rounded-lg border border-edge bg-panel2/50 p-2.5">
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-muted">Kod ajanı (bu proje için)</span>
        <Select
          className="w-full"
          value={ws.agentId ?? ""}
          disabled={phase === "agent" || phase === "test"}
          onChange={(e) => void saveChoice({ agentId: e.target.value || null, ...(ws.modelProfileId ? { modelProfileId: null } : {}) })}
        >
          <option value="">Genel ayar ({agentLabel(agents.config.defaultAgentId)})</option>
          {agents.list.map((a) => (
            <option key={a.id} value={a.id} disabled={!a.detect.installed}>
              {a.label}{a.detect.installed ? "" : " (kurulu değil)"}
            </option>
          ))}
        </Select>
      </label>
      {agent?.supportsCustomModel && (
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-muted">Model bağlantısı (ücretsiz / yerel yol)</span>
          <Select className="w-full" value={ws.modelProfileId ?? ""} disabled={phase === "agent" || phase === "test"} onChange={(e) => void saveChoice({ modelProfileId: e.target.value || null })}>
            <option value="">Yok (ajanın kendi modeli)</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>{p.label} · {p.modelName}</option>
            ))}
          </Select>
          {profiles.length === 0 && (
            <button type="button" onClick={onOpenSettings} className="text-[11px] text-accent2 underline cursor-pointer">Ayarlar'dan model bağlantısı ekleyin</button>
          )}
        </label>
      )}
    </div>
  );

  if (phase === "setup" || !ws) {
    return (
      <div className="space-y-3">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted"><FolderGit2 className="h-3.5 w-3.5 text-accent2" /> Çalışma klasörü</p>
          <p className="text-[11px] leading-relaxed text-muted">Kodun yazılacağı git deposunun mutlak yolu. Klasör bir deponun kökü olmalı ve en az bir commit içermeli.</p>
          <Input value={pathInput} onChange={(e) => setPathInput(e.target.value)} placeholder="/home/kullanici/projeler/uygulamam" onKeyDown={(e) => { if (e.key === "Enter" && pathInput.trim()) void savePath(); }} />
          <TestFields command={cmdInput} resultFile={resultInput} onCommand={setCmdInput} onResultFile={setResultInput} />
          {pathError && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{pathError}</p>}
          <Button variant="primary" className="w-full" onClick={savePath} busy={pathBusy} disabled={!pathInput.trim()}>Kaydet</Button>
        </div>
        {loadError && <p className="text-xs text-removed">{loadError}</p>}
      </div>
    );
  }

  const profileWarn = profile && (
    <div className="space-y-1 rounded-md border border-modified/40 bg-modified/10 p-2 text-[11px] leading-relaxed text-modified">
      <p><b>Zayıf kalite olabilir:</b> yerel ya da küçük modeller çok dosyalı işte bulut modellerinden belirgin zayıftır; küçük ve iyi tanımlı görevler önerilir. Bağlam penceresi küçükse büyük görev kesilir.</p>
      {isLocalUrl(profile.baseUrl) && <p><b>Bellek:</b> yerel model bu bilgisayarın belleğini kullanır; kodlama sürerken başka ağır iş çalıştırmayın.</p>}
    </div>
  );

  const header = (
    <div className="flex items-center gap-1.5 text-[11px] text-muted">
      <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-accent2" />
      <span className="truncate font-mono" title={ws.path}>{ws.path}</span>
    </div>
  );

  const history = runsInfo.runs.length > 0 && (
    <div className="space-y-1.5 border-t border-edge pt-3">
      <p className="text-[11px] font-semibold text-muted">Son çalıştırmalar</p>
      {runsInfo.runs.slice(0, 6).map((r) => (
        <div key={r.id} className="flex items-center gap-2 text-[11px]">
          <span className="text-muted">{formatDate(r.startedAt)}</span>
          <span className="min-w-0 flex-1 truncate">{agentLabel(r.agentId)}{r.round > 1 ? ` · tur ${r.round}` : ""}</span>
          <Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.statusLabel}</Badge>
        </div>
      ))}
    </div>
  );

  /** "Tur 2/4": düzeltme turu zinciri sayacı (yalnız test komutu ve otomatik düzeltme açıkken). */
  const roundLine = shownRun && hasTests && shownRun.maxFixRounds > 0 && (
    <p className="text-[11px] text-muted" data-testid="round-counter">
      Tur <b className="text-fg">{shownRun.round}/{shownRun.maxFixRounds + 1}</b>{shownRun.round > 1 ? ` · ${shownRun.round - 1}. düzeltme turu` : " · ilk çalıştırma"}
    </p>
  );

  const testBadge = (t: TestRunDto | null) => t && <Badge tone={TEST_TONE[t.status] ?? "neutral"}>{t.status === "running" && <Spinner className="h-3 w-3" />} {t.statusLabel}</Badge>;

  const testBlock = (t: TestRunDto | null, live: boolean) => (
    <>
      <p className="font-mono text-[11px] text-muted" data-testid="test-command-line">$ {ws.testCommand}</p>
      {t && (
        <p className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="test-result">
          {testBadge(t)}
          {t.exitCode !== null && <span className="text-muted">çıkış kodu {t.exitCode}</span>}
          {t.durationMs !== null && <span className="text-muted">{elapsedText(t.durationMs)}</span>}
          {t.junit && <span className="text-muted">{t.junit.total} test · <span className="text-added">{t.junit.passed} geçti</span> · <span className="text-removed">{t.junit.failed} kaldı</span>{t.junit.skipped > 0 ? ` · ${t.junit.skipped} atlandı` : ""}</span>}
        </p>
      )}
      {t?.errorMessage && <p className="text-[11px] text-removed">{t.errorMessage}</p>}
      {t?.junitNote && <p className="text-[10px] text-muted">Sonuç dosyası: {t.junitNote}</p>}
      {!t && <p className="text-[11px] text-muted">Henüz test çalıştırılmadı.</p>}
      {t && <OutputBox lines={testLog.lines} trimmed={testLog.trimmed} boxRef={testOutRef} stickRef={testStickRef} compact={!live} testId="test-output" />}
    </>
  );

  // --- Çalışıyor: ajan ya da test ---
  if (phase === "agent" || phase === "test") {
    const run = running;
    const t = lastTest;
    const startedAt = run ? Date.parse(run.startedAt) : t ? Date.parse(t.startedAt) : Date.now();
    return (
      <div className="space-y-3">
        {header}
        <div className="flex items-center gap-2">
          <Badge tone="accent"><Spinner className="h-3 w-3" /> {phase === "test" ? "test çalışıyor" : "çalışıyor"}</Badge>
          <span className="text-xs text-muted">{run ? agentLabel(run.agentId) : "Test"} · geçen süre {elapsedText(Date.now() - startedAt)}</span>
          <Button variant="danger" size="sm" className="ml-auto" onClick={stop} busy={acting === "stop"}><Square className="h-3 w-3" /> Durdur</Button>
        </div>
        {roundLine}
        {run && (
          <Section title="Ajan çıktısı" open={agentOpen} onToggle={() => toggle("agent", phase === "agent")} badge={<Badge tone={STATUS_TONE[run.status]}>{run.statusLabel}</Badge>} testId="sec-agent">
            <OutputBox lines={agentLog.lines} trimmed={agentLog.trimmed} boxRef={outRef} stickRef={stickRef} />
          </Section>
        )}
        {hasTests && (
          <Section title="Test" open={testOpen} onToggle={() => toggle("test", phase === "test")} badge={testBadge(t)} testId="sec-test">
            {testBlock(t, true)}
          </Section>
        )}
        {actError && <p className="text-xs text-removed">{actError}</p>}
        <p className="text-[11px] text-muted">"Durdur" çalışan süreci ve varsa sonraki düzeltme turlarını durdurur.</p>
        {run && run.taskNodeIds.length > 0 && run.status === "running" && <p className="text-[11px] text-muted">Haritada işlenen {run.taskNodeIds.length} düğüm "Yazılıyor" rozetiyle görünür.</p>}
        {history}
      </div>
    );
  }

  // --- Bitti: karar ---
  if (phase === "decide" && pending) {
    const run = pending;
    const lt = run.latestTest;
    const totalAdd = (files ?? []).reduce((s, f) => s + (f.added ?? 0), 0);
    const totalDel = (files ?? []).reduce((s, f) => s + (f.deleted ?? 0), 0);
    const ids = run.taskNodeIds;
    const testsPassed = lt?.status === "passed";
    const testFailed = lt && (lt.status === "failed" || lt.status === "timeout");
    const exhausted = Boolean(hasTests && testFailed && run.maxFixRounds > 0 && run.round - 1 >= run.maxFixRounds);
    const canAccept = !hasTests || testsPassed;
    const openManualNodes = new Set(manual.filter((c) => !c.checked).map((c) => c.nodeId));
    const manualDone = manual.filter((c) => c.checked).length;
    const manualByNode = new Map<string, ManualCheckDto[]>();
    for (const c of manual) manualByNode.set(c.nodeId, [...(manualByNode.get(c.nodeId) ?? []), c]);
    return (
      <div className="space-y-3">
        {header}
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[run.status] ?? "neutral"}>{run.statusLabel}</Badge>
          <span className="text-xs text-muted">{agentLabel(run.agentId)}{run.endedAt ? ` · ${elapsedText(Date.parse(run.endedAt) - Date.parse(run.startedAt))}` : ""}</span>
          {hasTests && testBadge(lt)}
        </div>
        {roundLine}
        {run.errorMessage && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{run.errorMessage}</p>}
        {run.reportedNotes && <p className="text-[11px] text-muted">Ajan notu: {run.reportedNotes}</p>}
        {hasTests && testsPassed && <p className="rounded-md border border-added/40 bg-added/10 p-2 text-xs text-added" data-testid="banner-passed">Testler geçti. "Kabul et" işaretli düğümleri "Doğrulandı" yapar.</p>}
        {hasTests && testFailed && !exhausted && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed" data-testid="banner-failed">Testler kaldı{run.maxFixRounds === 0 ? " (otomatik düzeltme kapalı)" : ""}. "Kabul et" etkin değil.</p>}
        {exhausted && (
          <div className="space-y-1 rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed" data-testid="banner-exhausted">
            <p className="font-semibold">{run.maxFixRounds} düzeltme denemesinde geçmedi.</p>
            <p>Seçenekleriniz: <b>Yine de kabul et</b> (düğümler yalnız "Tamamlandı" olur), <b>Geri al</b> (tüm turlar geri alınır) ya da <b>elle devam</b>: klasörde kendiniz düzeltin, sonra "Testi yeniden çalıştır".</p>
          </div>
        )}
        {hasTests && !lt && run.status !== "done" && <p className="text-[11px] text-muted">Ajan başarıyla bitmediği için test çalıştırılmadı. İsterseniz testi elle çalıştırabilirsiniz.</p>}

        <Section title="Ajan çıktısı" open={agentOpen} onToggle={() => toggle("agent", false)} badge={<Badge tone={STATUS_TONE[run.status]}>{run.statusLabel}</Badge>} testId="sec-agent">
          <OutputBox lines={agentLog.lines} trimmed={agentLog.trimmed} boxRef={outRef} stickRef={stickRef} compact />
        </Section>
        {hasTests && (
          <Section title="Test" open={testOpen} onToggle={() => toggle("test", false)} badge={testBadge(lt)} testId="sec-test">
            {testBlock(lt, false)}
          </Section>
        )}
        {manual.length > 0 && (
          <Section title={`Elle test listesi (${manualDone}/${manual.length})`} open={isOpen("manual", hasTests && manualDone < manual.length)} onToggle={() => toggle("manual", hasTests && manualDone < manual.length)} testId="sec-manual">
            <p className="text-[11px] text-muted">Otomatik sınanamayan maddeler. Bir düğümün elle maddesi varsa "Doğrulandı" için hepsi işaretli olmalı.</p>
            {[...manualByNode].map(([nodeId, list]) => (
              <div key={nodeId} className="space-y-1">
                <p className="text-[11px] font-semibold">{nodeTitle(nodeId)} <span className="font-mono text-[10px] font-normal text-muted">{nodeId}</span></p>
                {list.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-start gap-2 text-xs">
                    <input type="checkbox" className="mt-0.5 accent-indigo-500" checked={c.checked} onChange={() => void toggleManual(c)} data-testid="manual-check" />
                    <span className={c.checked ? "text-muted line-through" : ""}>{c.text}</span>
                  </label>
                ))}
              </div>
            ))}
          </Section>
        )}
        <Section title="Değişen dosyalar" open={isOpen("files", false)} onToggle={() => toggle("files", false)} badge={files ? <span className="font-normal">{files.length} dosya · <span className="text-added">+{totalAdd}</span> <span className="text-removed">-{totalDel}</span></span> : undefined} testId="sec-files">
          {files === null ? <Spinner className="h-4 w-4 text-accent2" /> : files.length === 0 ? <p className="text-[11px] text-muted">Hiçbir dosya değişmedi.</p> : (
            <ul className="space-y-0.5">
              {files.map((f) => (
                <li key={f.path}>
                  <button type="button" onClick={() => void showDiff(f.path)} className={clsx("flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11px] cursor-pointer hover:bg-panel2", openFile === f.path && "bg-panel2")}>
                    <FileDiff className="h-3 w-3 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate font-mono" title={f.path}>{f.path}</span>
                    {f.binary ? <span className="text-muted">ikili</span> : <><span className="text-added">+{f.added}</span><span className="text-removed">-{f.deleted}</span></>}
                  </button>
                  {openFile === f.path && <DiffView diff={diff} />}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={`Tamamlanan düğümler (${checked.size}/${ids.length})`} open={isOpen("nodes", true)} onToggle={() => toggle("nodes", true)} testId="sec-nodes">
          {ids.length === 0 ? <p className="text-[11px] text-muted">Görevde düğüm yok.</p> : (
            <>
              <p className="text-[11px] text-muted">{run.chainReportedDone.length > 0 ? "Ajanın tamamlandı dedikleri işaretli; değiştirebilirsiniz." : "Ajan tamamlanan düğüm bildirmedi; bitenleri kendiniz işaretleyin."}</p>
              {ids.map((id) => (
                <label key={id} className="flex cursor-pointer items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-indigo-500"
                    checked={checked.has(id)}
                    onChange={() => setChecked((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                  />
                  <span>{nodeTitle(id)} <span className="font-mono text-[10px] text-muted">{id}</span>{canAccept && hasTests && openManualNodes.has(id) && checked.has(id) && <span className="ml-1 text-[10px] text-modified">elle maddeleri açık: "Tamamlandı" olur</span>}</span>
                </label>
              ))}
            </>
          )}
        </Section>

        {actError && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{actError}</p>}
        {confirmRevert ? (
          <div className="space-y-2 rounded-md border border-removed/40 bg-removed/10 p-2.5">
            <p className="text-xs">Çalışma klasörü ilk çalıştırma öncesi commit'e döner; ajanın {run.round > 1 ? `${run.round} turdaki` : "bu çalıştırmadaki"} tüm değişiklikleri silinir. Sürüm yazılmaz.</p>
            <div className="flex gap-2">
              <Button variant="danger" className="flex-1" onClick={revert} busy={acting === "revert"}>Evet, geri al</Button>
              <Button variant="ghost" onClick={() => setConfirmRevert(false)} disabled={acting === "revert"}>Vazgeç</Button>
            </div>
          </div>
        ) : confirmForce ? (
          <div className="space-y-2 rounded-md border border-modified/40 bg-modified/10 p-2.5" data-testid="confirm-force">
            <p className="text-xs">Testler geçmedi. Düğümler yalnız "Tamamlandı" olur, "Doğrulandı" olmaz. Devam edilsin mi?</p>
            <div className="flex gap-2">
              <Button variant="primary" className="flex-1" onClick={() => void accept(true)} busy={acting === "force"}>Evet, yine de kabul et</Button>
              <Button variant="ghost" onClick={() => setConfirmForce(false)} disabled={acting === "force"}>Vazgeç</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Button variant="success" className="flex-1" onClick={() => void accept(false)} busy={acting === "accept"} disabled={!!acting || !canAccept} data-testid="accept-btn">
                <Check className="h-4 w-4" /> Kabul et{checked.size > 0 ? ` (${checked.size})` : ""}
              </Button>
              <Button variant="danger" onClick={() => setConfirmRevert(true)} disabled={!!acting}><Undo2 className="h-4 w-4" /> Geri al</Button>
            </div>
            {hasTests && (
              <div className="flex gap-2">
                {!canAccept && <Button variant="subtle" className="flex-1" onClick={() => setConfirmForce(true)} disabled={!!acting} data-testid="force-btn">Yine de kabul et</Button>}
                <Button variant="subtle" className="flex-1" onClick={runTests} busy={acting === "test"} disabled={!!acting} data-testid="rerun-btn"><RotateCw className="h-3.5 w-3.5" /> {lt ? "Testi yeniden çalıştır" : "Testi çalıştır"}</Button>
              </div>
            )}
          </div>
        )}
        <p className="text-[10px] text-muted">
          {hasTests ? "Kabul et: testler geçtiyse işaretli düğümler LLM kullanmadan tek yeni sürümde \"Doğrulandı\" olur." : "Kabul et: işaretli düğümler LLM kullanmadan tek yeni sürümde \"yapıldı\" olur."}
        </p>
        {history}
      </div>
    );
  }

  // --- Hazır ---
  const plan = ws.plan;
  const sandboxOpt = agent?.permissionOptions.find((o) => o.id === agents?.config.permission);
  let blocked: string | null = null;
  if (plan.toVersionNumber === null) blocked = "Projede henüz sürüm yok; önce plana bir ekleme yapın.";
  else if (plan.empty) blocked = "Son kodlanan sürümden bu yana planda değişiklik yok; kodlanacak iş yok.";
  else if (!agents) blocked = "Ajan bilgisi yükleniyor…";
  else if (agent && !agent.detect.installed) blocked = `${agent.label} bu bilgisayarda bulunamadı. ${agent.detect.hint ?? ""}`.trim();
  else if (runsInfo.busyElsewhere) blocked = "Başka bir projede kodlama sürüyor; bitmesini bekleyin.";
  const health = testsInfo.health;
  const shown = draft ?? { command: ws.testCommand, resultFile: ws.testResultFile };
  const draftDirty = draft !== null && (draft.command !== ws.testCommand || draft.resultFile !== ws.testResultFile);
  return (
    <div className="space-y-3">
      {header}
      {notice && <p className="rounded-md border border-added/40 bg-added/10 p-2 text-xs text-added" data-testid="accept-notice">{notice}</p>}
      {agentSelect}
      {agent && (
        <div className="space-y-1.5 text-xs">
          <p className="flex flex-wrap items-center gap-1.5">
            <b>{agent.label}</b>
            {agent.detect.installed ? <Badge tone="added">kurulu</Badge> : <Badge tone="removed">kurulu değil</Badge>}
            {agent.detect.version && <span className="text-[11px] text-muted">{agent.detect.version}</span>}
            {!agent.verification.realRunTested && <Badge>gerçek çalıştırma denenmedi</Badge>}
          </p>
          {agent.sandbox === "yok" && (
            <p className="flex items-start gap-1.5 rounded-md border border-removed/40 bg-removed/10 p-2 text-[11px] leading-relaxed text-removed">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span><b>Sandbox yok:</b> bu ajan çalışma klasörü dışına yazabilir. {agent.sandboxNote}</span>
            </p>
          )}
          {sandboxOpt?.warning && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-[11px] leading-relaxed text-removed">{sandboxOpt.warning}</p>}
          {sandboxOpt?.note && <p className="rounded-md border border-modified/40 bg-modified/10 p-2 text-[11px] leading-relaxed text-modified">{sandboxOpt.note}</p>}
        </div>
      )}
      {profileWarn}
      <div className="space-y-1 rounded-lg border border-edge bg-panel2/50 p-2.5 text-xs">
        <p className="font-semibold text-muted">Kodlanacak iş</p>
        {plan.toVersionNumber === null ? <p className="text-muted">Sürüm yok.</p> : (
          <>
            <p>{plan.fromVersionNumber === null ? "İlk kodlama" : `v${plan.fromVersionNumber}`} → <b>v{plan.toVersionNumber}</b></p>
            <p className="flex flex-wrap gap-1.5">
              <Badge tone="added">{plan.added} eklendi</Badge>
              <Badge tone="modified">{plan.modified} değişti</Badge>
              {plan.removed > 0 && <Badge tone="removed">{plan.removed} kaldırıldı</Badge>}
            </p>
          </>
        )}
      </div>

      <Section title="Test ayarları" open={isOpen("testset", false)} onToggle={() => toggle("testset", false)} badge={hasTests ? <Badge tone="added">tanımlı</Badge> : <Badge>yok</Badge>} testId="sec-testset">
        <TestFields command={shown.command} resultFile={shown.resultFile} onCommand={(v) => setDraft({ ...shown, command: v })} onResultFile={(v) => setDraft({ ...shown, resultFile: v })} />
        <Button size="sm" variant="primary" disabled={!draftDirty} onClick={async () => { if (draft && (await saveChoice({ testCommand: draft.command, testResultFile: draft.resultFile }))) setDraft(null); }} data-testid="save-test-settings">Kaydet</Button>
      </Section>

      {hasTests && health?.failing && health.lastRun && (
        <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-[11px] text-removed" data-testid="tests-failing">
          Testler kalıyor (son çalıştırma {formatDate(health.lastRun.createdAt)}).{" "}
          {health.nodeLevel
            ? health.brokenNodeIds.length > 0
              ? `Daha önce doğrulanıp bozulan düğümler: ${health.brokenNodeIds.map(nodeTitle).join(", ")}.`
              : "Kalan testler daha önce doğrulanmış bir düğümle eşleşmiyor."
            : "Düğüm düzeyinde bilgi için JUnit sonuç dosyasını tanımlayın."}
        </p>
      )}
      {hasTests && health?.lastRun && (
        <Section title="Son test çalıştırması" open={testOpen} onToggle={() => toggle("test", false)} badge={testBadge(lastTest)} testId="sec-test">
          {testBlock(lastTest, false)}
        </Section>
      )}
      {hasTests && (
        <Button variant="subtle" className="w-full" onClick={runTests} busy={acting === "test"} disabled={!!acting || runsInfo.busyElsewhere} data-testid="run-tests-btn">
          <FlaskConical className="h-4 w-4" /> Testleri şimdi çalıştır
        </Button>
      )}
      {startError && <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{startError}</p>}
      {actError && <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{actError}</p>}
      <Button variant="primary" className="w-full" onClick={start} busy={starting !== null} disabled={!!blocked}>
        <Play className="h-4 w-4" /> Kodla
      </Button>
      {blocked && <p className="text-[11px] text-muted">{blocked}</p>}
      {starting !== null && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted">
          <Spinner className="h-3 w-3 shrink-0" />
          <span><BusyText message={profile ? "Model bağlantısı denetleniyor, ardından ajan başlatılıyor…" : "Ajan başlatılıyor…"} startedAt={starting} /></span>
        </p>
      )}
      {history}
    </div>
  );
}

function OutputBox({ lines, trimmed, boxRef, stickRef, compact, testId = "run-output" }: { lines: OutLine[]; trimmed: boolean; boxRef: React.RefObject<HTMLDivElement | null>; stickRef: React.RefObject<boolean>; compact?: boolean; testId?: string }) {
  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className={clsx("overflow-auto rounded-md border border-edge bg-bg p-2 font-mono text-[11px] leading-snug", compact ? "max-h-32" : "h-64")}
      data-testid={testId}
    >
      {trimmed && <p className="mb-1 text-muted">… önceki çıktı kısaltıldı (son {MAX_LINES} satır)</p>}
      {lines.length === 0 && <p className="text-muted">Çıktı bekleniyor…</p>}
      {lines.map((l) => (
        <div key={l.id} className={clsx("whitespace-pre-wrap break-all", l.kind === "error" && "text-removed", l.kind === "tool" && "text-accent2", l.kind === "info" && "text-muted")}>{l.text || " "}</div>
      ))}
    </div>
  );
}

function DiffView({ diff }: { diff: { text: string; truncated: boolean } | "loading" | null }) {
  const rows = useMemo(() => (diff && diff !== "loading" ? diff.text.split("\n").slice(0, 2000) : []), [diff]);
  if (diff === "loading" || diff === null) return <div className="p-2"><Spinner className="h-4 w-4 text-accent2" /></div>;
  return (
    <div className="mt-1 max-h-72 overflow-auto rounded-md border border-edge bg-bg py-1 font-mono text-[11px] leading-snug" data-testid="diff-view">
      {rows.map((l, i) => {
        const header = /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity)/.test(l);
        return (
          <div
            key={i}
            className={clsx(
              "whitespace-pre-wrap break-all px-2",
              header && "text-muted",
              !header && l.startsWith("+") && "bg-added/15 text-added",
              !header && l.startsWith("-") && "bg-removed/15 text-removed",
              l.startsWith("@@") && "text-accent2"
            )}
          >
            {l || " "}
          </div>
        );
      })}
      {diff.truncated && <p className="px-2 text-muted">… fark çok uzun, kısaltıldı.</p>}
    </div>
  );
}
