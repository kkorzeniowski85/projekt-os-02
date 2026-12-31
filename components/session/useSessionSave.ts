"use client";

/**
 * Zapis sesji działu Dźwięki — wspólny dla lekcji dźwięku, słownictwa,
 * dyktanda, rozmowy i książeczek. Akademia ma to samo w useSessionFlow.
 *
 *  - Wyjście w połowie nic nie gubi: systemowe „wstecz”, link, zamknięcie karty
 *    i zejście aplikacji z ekranu zapisują zrobione zadania. Sesja ma stałe id,
 *    więc kolejne zapisy uzupełniają tę samą sesję (lib/progress/store.tsx).
 *  - Przebieg zostaje do dokończenia (lib/session/resume.ts). Dokończona zaraz
 *    to dalej ta sama sesja; po dłuższej przerwie reszta zadań to nowa sesja,
 *    a ekran nagrody i tak pokazuje wynik całego ćwiczenia.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { accuracyOf } from "@/lib/progress/rules";
import { newId, useProgress, type PendingAttempt, type SessionOutcome } from "@/lib/progress/store";
import type { SessionMode, TrackId } from "@/lib/progress/types";
import { clearResume, sameSitting, writeResume, type Resume } from "@/lib/session/resume";
import { useDeviceRole } from "@/lib/useDeviceRole";

/** Stan ćwiczenia w tej chwili. Odpowiedzi w kolejności ekranów; zapisanych już nie wolno cofać. */
type Snapshot<S> = {
  mode: SessionMode;
  screens: S[];
  frontier: number;
  answers: [screen: number, attempt: PendingAttempt][];
};

export type SavedSession<S> = Snapshot<S> & {
  id: string;
  startedTs: number;
  /** Ile pierwszych odpowiedzi należy do wcześniejszej sesji (po dłuższej przerwie). */
  carried: number;
  /** Ile odpowiedzi jest już w postępie. */
  committed: number;
  outcome: SessionOutcome | null;
};

export function useSessionSave<S>(options: {
  /** Bez klucza: sam zapis wyniku, bez dokańczania (zamiana ról). */
  resumeKey?: string;
  soundId: string;
  track?: TrackId;
  /** Trwa część punktowana (nie ekran startu, runda bonusowa ani nagroda). */
  active: () => boolean;
  snapshot: () => Snapshot<S>;
}) {
  const { commitSession } = useProgress();
  const { role } = useDeviceRole();
  const live = useRef({ ...options, commitSession, role });
  live.current = { ...options, commitSession, role };

  const session = useRef({ id: "", startedTs: 0, carried: 0, committed: 0 });
  const outcome = useRef<SessionOutcome | null>(null);
  const [committed, setCommitted] = useState(0);

  /** Zapis do postępu. Bez nowych odpowiedzi zwraca ostatni wynik. */
  const commit = useCallback((flush = false): SessionOutcome => {
    const { mode, answers } = live.current.snapshot();
    const current = session.current;
    if (outcome.current && answers.length === current.committed) return outcome.current;
    const result = live.current.commitSession(
      {
        id: current.id,
        soundId: live.current.soundId,
        track: live.current.track,
        mode,
        device: live.current.role,
        startedTs: current.startedTs,
        endedTs: Date.now(),
        attempts: answers.slice(current.carried).map(([, attempt]) => attempt),
      },
      { flush },
    );
    current.committed = answers.length;
    setCommitted(answers.length);
    // Dla dziecka to jedno ćwiczenie: wynik i nowe postacie z obu części.
    const scored = answers.filter(([, attempt]) => attempt.correct !== null);
    const whole = {
      ...result.session,
      correct: scored.filter(([, attempt]) => attempt.correct).length,
      scored: scored.length,
    };
    outcome.current = {
      session: whole,
      accuracy: accuracyOf(whole),
      newHeroes: [...new Set([...(outcome.current?.newHeroes ?? []), ...result.newHeroes])],
    };
    return outcome.current;
  }, []);

  /** Przebieg do dokończenia — po każdej odpowiedzi i po każdym ekranie. */
  const keep = useCallback(() => {
    const { resumeKey } = live.current;
    if (!resumeKey || !live.current.active()) return;
    const { mode, screens, frontier, answers } = live.current.snapshot();
    if (frontier >= screens.length) return clearResume(resumeKey);
    if (frontier === 0 && answers.length === 0) return;
    const data: SavedSession<S> = { mode, screens, frontier, answers, ...session.current, outcome: outcome.current };
    writeResume(resumeKey, frontier, screens.length, data);
  }, []);

  /** „Wyjdź bez zapisu” albo koniec części punktowanej: nie ma czego dokańczać. */
  const forget = useCallback(() => {
    if (live.current.resumeKey) clearResume(live.current.resumeKey);
  }, []);

  const begin = useCallback(() => {
    forget();
    setCommitted(0);
    session.current = { id: newId(), startedTs: Date.now(), carried: 0, committed: 0 };
    outcome.current = null;
  }, [forget]);

  const resume = useCallback((saved: Resume<SavedSession<S>>) => {
    const { id, startedTs, carried, committed } = saved.data;
    session.current = sameSitting(saved)
      ? { id, startedTs, carried, committed }
      : { id: newId(), startedTs: Date.now(), carried: committed, committed };
    outcome.current = saved.data.outcome;
    setCommitted(committed);
  }, []);

  useEffect(() => {
    const leave = () => {
      if (!live.current.active()) return;
      if (live.current.snapshot().answers.length > session.current.committed) commit(true);
      keep();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onVisibility);
      leave();
    };
  }, [commit, keep]);

  /** `committed` — ile odpowiedzi jest już w postępie (tych nie da się cofnąć). */
  return { begin, resume, commit, keep, forget, committed };
}
