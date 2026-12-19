"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StructureNode } from "@/lib/types";
import {
  clientApi,
  type AgentConfig,
  type AgentInfoDto,
  type ManualCheckDto,
  type ProfileDto,
  type RunDto,
  type RunsInfoDto,
  type StepPlanDto,
  type TestHealthDto,
  type TestRunDto,
  type WorkspaceDto,
  type ChangedFile,
} from "@/lib/client-api";

/**
 * Kodla bölümünün ortak durum ve eylem mantığı: klasik CodePanel ve yeni tasarımın Kodla sayfası aynı kancayı kullanır.
 * Çalışma klasörü, usta (ajan) ve model bağlantısı seçimi, SSE canlı çıktı (kopunca Last-Event-ID ile yeniden bağlanma),
 * dosya farkı, kabul / yine de kabul / geri al, test çalıştırma, düzeltme turları ve elle test listesi burada yaşar.
 */

/** DOM'da tutulan en çok çıktı satırı (uzun çıktıda eskiler atılır). */
export const MAX_LINES = 400;
/** Yeniden bağlanırken log'un yalnız son bu kadar baytı okunur. */
const TAIL_BYTES = 200_000;
export const FINISHED = ["done", "failed", "stopped", "timeout", "interrupted"];

export interface OutLine {
  id: number;
  text: string;
  kind?: string;
}
export interface CodePanelArgs {
  projectId: string;
  /** Son sürümün düğümleri (başlık göstermek için). */
  nodes: StructureNode[];
  /** Bölüm görünür mü (görünür olunca ajan listesi tazelenir). */
  visible: boolean;
  /** O an işlenen düğüm kimlikleri (haritadaki "yazılıyor" rozeti için). */
  onCodingNodes: (ids: string[]) => void;
  /** "Kabul et" sonrası: yeni sürüm yazıldıysa numarası; message: kullanıcıya gösterilecek ek bilgi (ör. doğrulanamayan düğümler). */
  onAccepted: (versionNumber: number | null, message?: string) => void;
  /** Test çalıştırması bitti ya da kabul edildi: harita/dashboard "testler kalıyor" ve "bozuldu" bilgisini tazeler. */
  onTestsChanged: () => void;
  /** "Kabul et" sonrası bildirimdeki durum adları (klasik: "Doğrulandı" / "Tamamlandı"; yeni tasarım kendi durum adlarını verir). */
  words?: { verified: string; done: string };
}

export const isLocalUrl = (u: string) => {
  try {
    const h = new URL(u).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".local") || /^(10|192\.168)\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  } catch {
    return false;
  }
};

export function elapsedText(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${String(sec % 60).padStart(2, "0")} sn`;
}

export type Tone = "neutral" | "added" | "modified" | "removed" | "accent";
export const STATUS_TONE: Record<string, Tone> = {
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
export const TEST_TONE: Record<string, Tone> = { running: "accent", passed: "added", failed: "removed", timeout: "removed", error: "removed", stopped: "modified", interrupted: "removed" };

/** Canlı çıktı (SSE). EventSource koparsa Last-Event-ID ile kaldığı yerden bağlanır. `key` null ise bağlanmaz. */
export function useLogStream(key: string | null, makeUrl: (offset: number) => string, logSize: () => number, onEnd: () => void) {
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

export function useCodePanel({ projectId, nodes, visible, onCodingNodes, onAccepted, onTestsChanged, words = { verified: "Doğrulandı", done: "Tamamlandı" } }: CodePanelArgs) {
  const [agents, setAgents] = useState<{ list: AgentInfoDto[]; config: AgentConfig } | null>(null);
  const [profiles, setProfiles] = useState<ProfileDto[]>([]);
  const [ws, setWs] = useState<WorkspaceDto | null | undefined>(undefined);
  /** Etkin adım adım kodlama planı (yoksa null). */
  const [stepPlan, setStepPlan] = useState<StepPlanDto | null>(null);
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
  const [acting, setActing] = useState<"accept" | "force" | "revert" | "stop" | "test" | "plan" | null>(null);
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
      const [w, r, t, sp] = await Promise.all([clientApi.getWorkspace(projectId), clientApi.listRuns(projectId), clientApi.listTests(projectId), clientApi.getStepPlan(projectId)]);
      if (currentProject.current !== projectId) return null;
      setWs(w.workspace);
      setRunsInfo(r);
      setTestsInfo({ tests: t.tests, health: t.health });
      setStepPlan(sp.stepPlan);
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
    setStepPlan(null);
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
  const agentLabel = (id: string) => agents?.list.find((a) => a.id === id)?.label ?? `${id} (artık desteklenmiyor)`;
  const nodeTitle = (id: string) => nodes.find((n) => n.id === id)?.title ?? id;

  const savePath = async (override?: string) => {
    const chosen = override ?? pathInput;
    setPathBusy(true);
    setPathError(null);
    try {
      // İlk kayıtta test ayarları da gider; kayıtlı klasörü değiştirirken yalnız yol gider (test ayarı silinmez).
      const { workspace } = await clientApi.saveWorkspace(projectId, ws ? { path: chosen } : { path: chosen, testCommand: cmdInput, testResultFile: resultInput });
      setWs(workspace);
      void reload();
      return true;
    } catch (e) {
      setPathError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setPathBusy(false);
    }
  };

  /** Klasörü otomatik açıp git deposu yapar ve kaydeder; `path` verilirse o klasörü git deposu yapıp kaydeder. */
  const autoPath = async (path?: string) => {
    setPathBusy(true);
    setPathError(null);
    try {
      const { workspace } = await clientApi.autoWorkspace(projectId, path);
      setWs(workspace);
      setPathInput(workspace.path);
      void reload();
      return true;
    } catch (e) {
      setPathError(e instanceof Error ? e.message : String(e));
      return false;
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

  /** `planId` verilirse adım adım kodlamanın sıradaki adımı başlar; verilmezse bütün iş tek seferde. */
  const start = async (planId?: string) => {
    setStartError(null);
    setNotice(null);
    setStarting(Date.now());
    try {
      await clientApi.startRun(projectId, planId);
      stickRef.current = true;
      await reload();
    } catch (e) {
      setStartError(e instanceof Error ? e.message : String(e));
      void reload();
    } finally {
      setStarting(null);
    }
  };

  /** İşi adımlara böler (hiçbir çalıştırma başlatmaz). */
  const createStepPlan = async () => {
    setActing("plan");
    setActError(null);
    setStartError(null);
    setNotice(null);
    try {
      const { stepPlan: p } = await clientApi.createStepPlan(projectId);
      setStepPlan(p);
      await reload();
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
    }
  };

  /** Adım adım kodlamayı bırakır; onaylanmış adımların kodu ve commit'leri kalır. */
  const cancelStepPlan = async () => {
    setActing("plan");
    setActError(null);
    setStartError(null);
    try {
      await clientApi.cancelStepPlan(projectId);
      setStepPlan(null);
      await reload();
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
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
      const parts = res.stepPlan && pending.stepIndex !== null
        ? [res.stepPlan.status === "done" ? "Bütün adımlar tamamlandı." : `Adım ${pending.stepIndex + 1} onaylandı ve commit'lendi. Sıradaki: Adım ${res.stepPlan.currentStep + 1}.`]
        : [res.mode === "verified" ? `Düğümler "${words.verified}" oldu.` : `Düğümler "${words.done}" olarak işlendi (testler doğrulamadı).`];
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

  return {
    ws, setWs, stepPlan, agents, profiles, runsInfo, testsInfo, loadError, reload,
    pathInput, setPathInput, cmdInput, setCmdInput, resultInput, setResultInput, draft, setDraft, pathBusy, pathError,
    starting, startError, files, openFile, diff, checked, setChecked, manual, confirmRevert, setConfirmRevert, confirmForce, setConfirmForce,
    acting, actError, notice, isOpen, toggle, outRef, stickRef, testOutRef, testStickRef, agentLog, testLog, agentOpen, testOpen,
    latest, pending, running, standaloneTest, phase, shownRun, hasTests, lastTest, agentId, agent, profile, agentLabel, nodeTitle,
    savePath, autoPath, saveChoice, start, createStepPlan, cancelStepPlan, stop, runTests, accept, revert, toggleManual, showDiff,
  };
}

export type CodePanelApi = ReturnType<typeof useCodePanel>;
