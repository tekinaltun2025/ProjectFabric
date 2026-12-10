"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import clsx from "clsx";
import type { ClarifySessionDto } from "@/lib/dto";
import type { BusyState } from "../use-studio";
import { BusyLine, Button, Fold, Input, radioGroupKeyDown } from "./ui";

/**
 * Sorular sayfası (tasarım belgesi 4.2): fikir kutusunun yukarı doğru açılmış hali. Üstte kullanıcının metni, altında sorular;
 * şıklar büyük seçilebilir satırlar, altında serbest yanıt alanı. Escape sayfayı küçültür (oturum durur, geri açılabilir).
 */
export default function ClarifyPage({
  session,
  busy,
  onAnswer,
  onCommit,
  onCancel,
  onMinimize,
}: {
  session: ClarifySessionDto;
  busy: BusyState;
  onAnswer: (answers: { questionId: string; answer: string }[]) => void;
  onCommit: () => void;
  onCancel: () => void;
  onMinimize: () => void;
}) {
  const pending = session.pendingQuestions;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const root = useRef<HTMLDivElement>(null);
  const min = useRef(onMinimize);
  min.current = onMinimize;
  useEffect(() => setAnswers({}), [session.id, session.rounds.length]);

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.('[role="dialog"]:not([data-clarify])')) return;
      e.preventDefault();
      min.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const anyBusy = !!busy;
  const answerBusy = busy?.action === "clarify-answer";
  const commitBusy = busy?.action === "commit";
  const answeredRounds = session.rounds.filter((r) => r.answers.length > 0);
  const submit = () => {
    if (anyBusy) return;
    onAnswer(pending.map((q) => ({ questionId: q.id, answer: answers[q.id] ?? "" })));
  };

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      data-clarify
      aria-label="Netleştirme soruları"
      className="anim-rise flex max-h-full w-full max-w-[720px] flex-col overflow-hidden rounded-[18px] border border-edge-strong bg-panel text-fg shadow-[var(--shadow-float)] outline-none"
    >
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6 max-[899px]:p-4">
        <div>
          <p className="text-sm font-semibold text-muted">Yazdığın fikir</p>
          <p className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap text-base">{session.userInput}</p>
        </div>

        {answeredRounds.length > 0 && (
          <Fold title="Önceki sorular" count={answeredRounds.reduce((n, r) => n + r.questions.length, 0)}>
            <div className="space-y-3">
              {answeredRounds.flatMap((r, ri) =>
                r.questions.map((q) => {
                  const a = r.answers.find((x) => x.questionId === q.id);
                  return (
                    <div key={`${ri}-${q.id}`} className="text-base">
                      <p className="text-muted">{q.text}</p>
                      <p>{a?.answer || "Boş bırakıldı"}</p>
                    </div>
                  );
                })
              )}
            </div>
          </Fold>
        )}

        {pending.length > 0 ? (
          pending.map((q, idx) => (
            <div key={q.id} className="space-y-3" role="group" aria-labelledby={`q-${q.id}`}>
              <h3 id={`q-${q.id}`} className="text-[17px] font-semibold leading-6">
                {idx + 1}. {q.text}
              </h3>
              {q.options.length > 0 && (
                <div role="radiogroup" aria-labelledby={`q-${q.id}`} onKeyDown={radioGroupKeyDown} className="space-y-2">
                  {q.options.map((opt, oi) => {
                    const on = answers[q.id] === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={on || (!q.options.includes(answers[q.id] ?? "") && oi === 0) ? 0 : -1}
                        disabled={anyBusy}
                        onClick={() => setAnswers((a) => ({ ...a, [q.id]: opt }))}
                        className={clsx(
                          "flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border px-4 py-2 text-left text-base transition-colors disabled:cursor-default",
                          on ? "border-accent bg-panel2 font-semibold outline outline-1 outline-accent" : "border-edge-strong hover:bg-panel2"
                        )}
                      >
                        <span>{opt}</span>
                        {on && <Check aria-hidden className="h-5 w-5 shrink-0 text-accent2" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <Input
                aria-label={`${idx + 1}. soru için kendi yanıtın`}
                placeholder={q.options.length > 0 ? "Ya da kendi yanıtını yaz" : "Yanıtını yaz"}
                value={answers[q.id] ?? ""}
                disabled={anyBusy}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
                }}
              />
            </div>
          ))
        ) : (
          <p className="text-base">Modelin başka sorusu yok. Taslağı hazırlamak için Devam et&apos;e bas.</p>
        )}
      </div>

      <div className="space-y-3 border-t border-edge p-4 min-[900px]:px-6">
        {anyBusy && <BusyLine message={busy!.message} startedAt={busy!.startedAt} stage={busy!.stage} />}
        <div className="flex flex-wrap items-center gap-3">
          {pending.length > 0 ? (
            <>
              <Button variant="primary" onClick={submit} busy={answerBusy} disabled={anyBusy && !answerBusy}>Yanıtla</Button>
              <Button variant="secondary" onClick={onCommit} busy={commitBusy} disabled={anyBusy && !commitBusy}>Sormadan devam et</Button>
            </>
          ) : (
            <Button variant="primary" onClick={onCommit} busy={commitBusy} disabled={anyBusy && !commitBusy}>Devam et</Button>
          )}
          <Button variant="text" onClick={onCancel} disabled={anyBusy}>Vazgeç</Button>
        </div>
      </div>
    </div>
  );
}
