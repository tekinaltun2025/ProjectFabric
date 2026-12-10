import { and, desc, eq, ne } from "drizzle-orm";
import { getDb, schema } from "../db";
import { ApiError, now } from "../api-utils";
import { logSize } from "./log";
import type { JUnitResult } from "./junit";
import type { Structure } from "../types";

/** T-03 test çalıştırması kayıtları ve T-06 türetilmiş "bozuldu" bilgisi. */

export type TestStatus = "running" | "passed" | "failed" | "timeout" | "stopped" | "error" | "interrupted";

export const TEST_STATUS_LABEL: Record<TestStatus, string> = {
  running: "test çalışıyor",
  passed: "geçti",
  failed: "kaldı",
  timeout: "zaman aşımı",
  stopped: "durduruldu",
  error: "çalıştırılamadı",
  interrupted: "yarıda kesildi",
};

type Row = typeof schema.testRuns.$inferSelect;
const iso = (ms: number) => new Date(ms).toISOString();

export interface StoredResult {
  junit: JUnitResult | null;
  /** Sonuç dosyası tanımlıysa ama okunamadıysa nedeni. */
  note: string | null;
}

export interface TestRunDto {
  id: string;
  agentRunId: string | null;
  projectId: string;
  status: TestStatus;
  statusLabel: string;
  exitCode: number | null;
  durationMs: number | null;
  startedAt: string;
  endedAt: string | null;
  command: string;
  errorMessage: string | null;
  logSize: number;
  /** JUnit özeti (sonuç dosyası tanımlı ve okunduysa). */
  junit: { total: number; passed: number; failed: number; skipped: number } | null;
  junitNote: string | null;
}

export function parseStored(r: Row): StoredResult | null {
  if (!r.resultJson) return null;
  try {
    return JSON.parse(r.resultJson) as StoredResult;
  } catch {
    return null;
  }
}

export function testRunDto(r: Row): TestRunDto {
  const status = r.status as TestStatus;
  const sr = parseStored(r);
  const j = sr?.junit ?? null;
  return {
    id: r.id,
    agentRunId: r.agentRunId,
    projectId: r.projectId,
    status,
    statusLabel: TEST_STATUS_LABEL[status] ?? r.status,
    exitCode: r.exitCode,
    durationMs: r.durationMs,
    startedAt: iso(r.startedAt),
    endedAt: r.endedAt ? iso(r.endedAt) : null,
    command: r.command,
    errorMessage: r.errorMessage,
    logSize: logSize(r.logPath),
    junit: j ? { total: j.total, passed: j.passed.length, failed: j.failed.length, skipped: j.skipped } : null,
    junitNote: sr?.note ?? null,
  };
}

export function getTestRunRow(projectId: string, id: string): Row {
  const r = getDb().select().from(schema.testRuns).where(and(eq(schema.testRuns.id, id), eq(schema.testRuns.projectId, projectId))).get();
  if (!r) throw new ApiError("Test çalıştırması bulunamadı.", 404);
  return r;
}

export function updateTestRun(id: string, set: Partial<Row>): void {
  getDb().update(schema.testRuns).set(set).where(eq(schema.testRuns.id, id)).run();
}

export function listTestRuns(projectId: string, limit = 30): TestRunDto[] {
  return getDb().select().from(schema.testRuns).where(eq(schema.testRuns.projectId, projectId)).orderBy(desc(schema.testRuns.createdAt)).limit(limit).all().map(testRunDto);
}

/** Bir ajan çalıştırmasına bağlı en son test çalıştırması. */
export function latestTestForRun(agentRunId: string): Row | undefined {
  return getDb().select().from(schema.testRuns).where(eq(schema.testRuns.agentRunId, agentRunId)).orderBy(desc(schema.testRuns.createdAt)).get();
}

export function latestTestForProject(projectId: string): Row | undefined {
  return getDb().select().from(schema.testRuns).where(eq(schema.testRuns.projectId, projectId)).orderBy(desc(schema.testRuns.createdAt)).get();
}

/** Sunucu yeniden başlayınca "çalışıyor" görünen test kayıtları "yarıda kesildi" olur. */
export function markTestsInterrupted(exceptId: string | null, shutdown = false): number {
  const rows = getDb().select().from(schema.testRuns).where(eq(schema.testRuns.status, "running")).all();
  let n = 0;
  for (const r of rows) {
    if (r.id === exceptId) continue;
    updateTestRun(r.id, { status: "interrupted", endedAt: now(), errorMessage: shutdown ? "Sunucu kapandı; test yarıda kesildi." : "Sunucu yeniden başladı; test yarıda kesildi." });
    n++;
  }
  return n;
}

/* ---------------- T-06: eskiler bozuldu mu ---------------- */

export interface TestHealthDto {
  /** Projenin son (bitmiş) test çalıştırması; yoksa null. */
  lastRun: { id: string; status: TestStatus; statusLabel: string; createdAt: string; agentRunId: string | null } | null;
  /** Son test çalıştırması kaldı (kalan test var): haritada ve dashboard'da uyarı. */
  failing: boolean;
  /** Düğüm düzeyinde sonuç var mı (JUnit sonuç dosyası okunabildi). */
  nodeLevel: boolean;
  /** Daha önce "doğrulandı" olup testi şimdi kalan düğümler (yalnız nodeLevel iken dolu). */
  brokenNodeIds: string[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Test adında düğüm kimliği ayrı bir sözcük olarak geçiyor mu ("ozl-a" "ozl-ab" içinde sayılmaz). */
export function nameMentionsNode(name: string, nodeId: string): boolean {
  const esc = nodeId.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9_-])${esc}($|[^a-z0-9_-])`).test(name.toLowerCase());
}

/**
 * Hangi düğümlerin testi kaldı: yalnız MAKİNECE OKUNUR sonuçtan (JUnit). Bir düğümün testi kalmış sayılır, eğer kalan bir testcase
 * (a) T-02 eşlemesindeki (node_tests) adlardan biriyle birebir eşleşiyorsa (ad ya da "sınıf ad"/"sınıf.ad") ya da (b) adında düğüm
 * kimliği ayrı sözcük olarak geçiyorsa. Çıktı metninde arama YAPILMAZ.
 */
export function failedNodeIds(junit: JUnitResult, mapped: Map<string, string[]>, nodeIds: string[]): string[] {
  const failedNames = junit.failed.flatMap((f) => [norm(f.n), ...(f.c ? [norm(`${f.c} ${f.n}`), norm(`${f.c}.${f.n}`)] : [])]);
  const failedSet = new Set(failedNames);
  return nodeIds.filter((id) => {
    const names = (mapped.get(id) ?? []).map(norm);
    if (names.some((n) => failedSet.has(n))) return true;
    return junit.failed.some((f) => nameMentionsNode(f.n, id) || (f.c !== "" && nameMentionsNode(`${f.c} ${f.n}`, id)));
  });
}

export function nodeTestMap(projectId: string): Map<string, string[]> {
  const rows = getDb().select().from(schema.nodeTests).where(eq(schema.nodeTests.projectId, projectId)).all();
  const m = new Map<string, string[]>();
  for (const r of rows) m.set(r.nodeId, [...(m.get(r.nodeId) ?? []), r.testName]);
  return m;
}

export function testHealth(projectId: string, latest: Structure | null): TestHealthDto {
  const last = getDb()
    .select()
    .from(schema.testRuns)
    .where(eq(schema.testRuns.projectId, projectId))
    .orderBy(desc(schema.testRuns.createdAt))
    .all()
    .find((r) => r.status !== "running");
  if (!last) return { lastRun: null, failing: false, nodeLevel: false, brokenNodeIds: [] };
  const failing = last.status === "failed" || last.status === "timeout";
  const junit = parseStored(last)?.junit ?? null;
  let broken: string[] = [];
  if (failing && junit && latest) {
    const verified = latest.nodes.filter((n) => n.status === "verified").map((n) => n.id);
    broken = failedNodeIds(junit, nodeTestMap(projectId), verified);
  }
  return {
    lastRun: { id: last.id, status: last.status as TestStatus, statusLabel: TEST_STATUS_LABEL[last.status as TestStatus] ?? last.status, createdAt: iso(last.createdAt), agentRunId: last.agentRunId },
    failing,
    nodeLevel: junit !== null,
    brokenNodeIds: broken,
  };
}

/** Dashboard için: son (bitmiş) test çalıştırması kalan projelerin kimlikleri. */
export function projectsWithFailingTests(projectIds: string[]): Set<string> {
  const out = new Set<string>();
  for (const id of projectIds) {
    const last = getDb().select().from(schema.testRuns).where(and(eq(schema.testRuns.projectId, id), ne(schema.testRuns.status, "running"))).orderBy(desc(schema.testRuns.createdAt)).get();
    if (last && (last.status === "failed" || last.status === "timeout")) out.add(id);
  }
  return out;
}
