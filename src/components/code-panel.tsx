"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, Play, Square, FolderGit2, Check, Undo2, FileDiff } from "lucide-react";
import type { StructureNode } from "@/lib/types";
import { clientApi, formatDate, type AgentConfig, type AgentInfoDto, type ProfileDto, type RunDto, type RunsInfoDto, type WorkspaceDto, type ChangedFile } from "@/lib/client-api";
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
  /** "Kabul et" sonrası: yeni sürüm yazıldıysa numarası. */
  onAccepted: (versionNumber: number | null) => void;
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

const STATUS_TONE: Record<string, "neutral" | "added" | "modified" | "removed" | "accent"> = {
  running: "accent",
  done: "added",
  accepted: "added",
  failed: "removed",
  timeout: "removed",
  interrupted: "removed",
  stopped: "modified",
  reverted: "neutral",
};

export default function CodePanel({ projectId, nodes, visible, onCodingNodes, onAccepted, onOpenSettings }: Props) {
  const [agents, setAgents] = useState<{ list: AgentInfoDto[]; config: AgentConfig } | null>(null);
  const [profiles, setProfiles] = useState<ProfileDto[]>([]);
  const [ws, setWs] = useState<WorkspaceDto | null | undefined>(undefined);
  const [runsInfo, setRunsInfo] = useState<RunsInfoDto>({ runs: [], activeRunId: null, activeTestRunId: null, busyElsewhere: false });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [pathBusy, setPathBusy] = useState(false);
  const [pathError, setPathError] = useState<string | null>(null);
  const [starting, setStarting] = useState<number | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [streamKey, setStreamKey] = useState<string | null>(null);
  const [lines, setLines] = useState<OutLine[]>([]);
  const [trimmed, setTrimmed] = useState(false);
  const [liveRun, setLiveRun] = useState<RunDto | null>(null);
  const [files, setFiles] = useState<ChangedFile[] | null>(null);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ text: string; truncated: boolean } | "loading" | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmRevert, setConfirmRevert] = useState(false);
  const [acting, setActing] = useState<"accept" | "revert" | "stop" | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const [, tick] = useState(0);
  const bufRef = useRef<OutLine[]>([]);
  const seqRef = useRef(0);
  const outRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const reload = useCallback(async () => {
    try {
      const [w, r] = await Promise.all([clientApi.getWorkspace(projectId), clientApi.listRuns(projectId)]);
      setWs(w.workspace);
      setRunsInfo(r);
      setLoadError(null);
      return r;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [projectId]);

  // Proje değişince her şey sıfırlanır; yenileme sırasında sürmekte olan çalıştırma listeden bulunup yeniden bağlanılır.
  useEffect(() => {
    setWs(undefined);
    setRunsInfo({ runs: [], activeRunId: null, activeTestRunId: null, busyElsewhere: false });
    setStreamKey(null);
    setLines([]);
    setLiveRun(null);
    setFiles(null);
    setOpenFile(null);
    setDiff(null);
    setStartError(null);
    setActError(null);
    setConfirmRevert(false);
    setPathInput("");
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
  const view: "setup" | "running" | "finished" | "ready" = !ws ? "setup" : running ? "running" : pending ? "finished" : "ready";
  const shownRun: RunDto | null = running ?? pending;

  // Çıktısı gösterilecek çalıştırma: sürmekte olan, yoksa karara bağlanmamış son çalıştırma.
  useEffect(() => {
    const id = shownRun?.id ?? null;
    setStreamKey((k) => (k === id ? k : id));
  }, [shownRun?.id]);

  // Haritadaki "yazılıyor" rozeti.
  useEffect(() => {
    onCodingNodes(running ? running.taskNodeIds : []);
  }, [running, onCodingNodes]);
  useEffect(() => () => onCodingNodes([]), [onCodingNodes]);

  // Canlı çıktı (SSE). EventSource koparsa Last-Event-ID ile kaldığı yerden bağlanır.
  useEffect(() => {
    bufRef.current = [];
    setLines([]);
    setTrimmed(false);
    setLiveRun(null);
    if (!streamKey) return;
    const run = runsInfo.runs.find((r) => r.id === streamKey);
    const offset = run ? Math.max(0, run.logSize - TAIL_BYTES) : 0;
    if (offset > 0) setTrimmed(true);
    let skipFirst = offset > 0; // ortadan başlayan ilk satır yarım olabilir
    let total = 0;
    const es = new EventSource(clientApi.streamUrl(projectId, streamKey, offset));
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
    es.addEventListener("status", (e) => setLiveRun(JSON.parse((e as MessageEvent).data) as RunDto));
    es.addEventListener("end", () => {
      flush();
      es.close();
      void reload();
    });
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        flush();
        void reload();
      }
    };
    return () => {
      clearInterval(timer);
      es.close();
    };
    // runsInfo bilerek bağımlılık değil: akış yalnız çalıştırma değişince yeniden açılır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamKey, projectId, reload]);

  // Otomatik alta kaydır (kullanıcı yukarı kaydırdıysa dokunma).
  useEffect(() => {
    const el = outRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  // Geçen süre sayacı
  useEffect(() => {
    if (view !== "running") return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [view]);

  // Bitmiş çalıştırma: dosya listesi ve işaretli düğümler
  const pendingId = view === "finished" ? pending!.id : null;
  useEffect(() => {
    setFiles(null);
    setOpenFile(null);
    setDiff(null);
    setConfirmRevert(false);
    setActError(null);
    if (!pendingId) return;
    clientApi.runFiles(projectId, pendingId).then((r) => setFiles(r.files)).catch((e) => setActError(e instanceof Error ? e.message : String(e)));
    const run = runsInfo.runs.find((r) => r.id === pendingId);
    setChecked(new Set(run?.reportedDone ?? []));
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
      const { workspace } = await clientApi.saveWorkspace(projectId, { path: pathInput });
      setWs(workspace);
      void reload();
    } catch (e) {
      setPathError(e instanceof Error ? e.message : String(e));
    } finally {
      setPathBusy(false);
    }
  };

  const saveChoice = async (b: { agentId?: string | null; modelProfileId?: string | null }) => {
    try {
      const { workspace } = await clientApi.saveWorkspace(projectId, b);
      setWs(workspace);
      setStartError(null);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : String(e));
    }
  };

  const start = async () => {
    setStartError(null);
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
    if (!running) return;
    setActing("stop");
    try {
      await clientApi.stopRun(projectId, running.id);
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
    }
  };

  const accept = async () => {
    if (!pending) return;
    setActing("accept");
    setActError(null);
    try {
      const { version } = await clientApi.acceptRun(projectId, pending.id, [...checked]);
      onAccepted(version?.versionNumber ?? null);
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
    } catch (e) {
      setActError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(null);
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
          disabled={view === "running"}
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
          <Select className="w-full" value={ws.modelProfileId ?? ""} disabled={view === "running"} onChange={(e) => void saveChoice({ modelProfileId: e.target.value || null })}>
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

  if (view === "setup" || !ws) {
    return (
      <div className="space-y-3">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted"><FolderGit2 className="h-3.5 w-3.5 text-accent2" /> Çalışma klasörü</p>
          <p className="text-[11px] leading-relaxed text-muted">Kodun yazılacağı git deposunun mutlak yolu. Klasör bir deponun kökü olmalı ve en az bir commit içermeli.</p>
          <Input value={pathInput} onChange={(e) => setPathInput(e.target.value)} placeholder="/home/kullanici/projeler/uygulamam" onKeyDown={(e) => { if (e.key === "Enter" && pathInput.trim()) void savePath(); }} />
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
          <span className="min-w-0 flex-1 truncate">{agentLabel(r.agentId)}</span>
          <Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.statusLabel}</Badge>
        </div>
      ))}
    </div>
  );

  // --- Çalışıyor ---
  if (view === "running" && running) {
    const run = liveRun && liveRun.id === running.id ? liveRun : running;
    return (
      <div className="space-y-3">
        {header}
        <div className="flex items-center gap-2">
          <Badge tone="accent"><Spinner className="h-3 w-3" /> çalışıyor</Badge>
          <span className="text-xs text-muted">{agentLabel(run.agentId)} · geçen süre {elapsedText(Date.now() - Date.parse(run.startedAt))}</span>
          <Button variant="danger" size="sm" className="ml-auto" onClick={stop} busy={acting === "stop"}><Square className="h-3 w-3" /> Durdur</Button>
        </div>
        <OutputBox lines={lines} trimmed={trimmed} boxRef={outRef} stickRef={stickRef} />
        {actError && <p className="text-xs text-removed">{actError}</p>}
        {running.taskNodeIds.length > 0 && <p className="text-[11px] text-muted">Haritada işlenen {running.taskNodeIds.length} düğüm "Yazılıyor" rozetiyle görünür.</p>}
        {history}
      </div>
    );
  }

  // --- Bitti ---
  if (view === "finished" && pending) {
    const run = pending;
    const totalAdd = (files ?? []).reduce((s, f) => s + (f.added ?? 0), 0);
    const totalDel = (files ?? []).reduce((s, f) => s + (f.deleted ?? 0), 0);
    const ids = run.taskNodeIds;
    return (
      <div className="space-y-3">
        {header}
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[run.status] ?? "neutral"}>{run.statusLabel}</Badge>
          <span className="text-xs text-muted">{agentLabel(run.agentId)}{run.endedAt ? ` · ${elapsedText(Date.parse(run.endedAt) - Date.parse(run.startedAt))}` : ""}</span>
        </div>
        {run.errorMessage && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{run.errorMessage}</p>}
        {run.reportedNotes && <p className="text-[11px] text-muted">Ajan notu: {run.reportedNotes}</p>}
        <OutputBox lines={lines} trimmed={trimmed} boxRef={outRef} stickRef={stickRef} compact />

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-muted">
            Değişen dosyalar {files && <span className="font-normal">({files.length} dosya · <span className="text-added">+{totalAdd}</span> <span className="text-removed">-{totalDel}</span>)</span>}
          </p>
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
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-muted">Tamamlanan düğümler</p>
          {ids.length === 0 ? <p className="text-[11px] text-muted">Görevde düğüm yok.</p> : (
            <>
              <p className="text-[11px] text-muted">{run.reportedDone.length > 0 ? "Ajanın tamamlandı dedikleri işaretli; değiştirebilirsiniz." : "Ajan tamamlanan düğüm bildirmedi; bitenleri kendiniz işaretleyin."}</p>
              {ids.map((id) => (
                <label key={id} className="flex cursor-pointer items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-indigo-500"
                    checked={checked.has(id)}
                    onChange={() => setChecked((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                  />
                  <span>{nodeTitle(id)} <span className="font-mono text-[10px] text-muted">{id}</span></span>
                </label>
              ))}
            </>
          )}
        </div>

        {actError && <p className="rounded-md border border-removed/40 bg-removed/10 p-2 text-xs text-removed">{actError}</p>}
        {confirmRevert ? (
          <div className="space-y-2 rounded-md border border-removed/40 bg-removed/10 p-2.5">
            <p className="text-xs">Çalışma klasörü çalıştırma öncesi commit'e döner; ajanın bu çalıştırmadaki tüm değişiklikleri silinir. Sürüm yazılmaz.</p>
            <div className="flex gap-2">
              <Button variant="danger" className="flex-1" onClick={revert} busy={acting === "revert"}>Evet, geri al</Button>
              <Button variant="ghost" onClick={() => setConfirmRevert(false)} disabled={acting === "revert"}>Vazgeç</Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button variant="success" className="flex-1" onClick={accept} busy={acting === "accept"} disabled={!!acting}><Check className="h-4 w-4" /> Kabul et{checked.size > 0 ? ` (${checked.size})` : ""}</Button>
            <Button variant="danger" onClick={() => setConfirmRevert(true)} disabled={!!acting}><Undo2 className="h-4 w-4" /> Geri al</Button>
          </div>
        )}
        <p className="text-[10px] text-muted">Kabul et: işaretli düğümler LLM kullanmadan tek yeni sürümde "yapıldı" olur.</p>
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
  return (
    <div className="space-y-3">
      {header}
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
      {startError && <p className="rounded-md border border-removed/40 bg-removed/10 p-2.5 text-xs text-removed">{startError}</p>}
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

function OutputBox({ lines, trimmed, boxRef, stickRef, compact }: { lines: OutLine[]; trimmed: boolean; boxRef: React.RefObject<HTMLDivElement | null>; stickRef: React.RefObject<boolean>; compact?: boolean }) {
  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className={clsx("overflow-auto rounded-md border border-edge bg-bg p-2 font-mono text-[11px] leading-snug", compact ? "max-h-32" : "h-64")}
      data-testid="run-output"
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
