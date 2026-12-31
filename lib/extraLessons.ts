"use client";

/**
 * „Chcę kolejną lekcję” (prośba rodzica 2026-12-31): po wykonanej misji na dziś
 * dziecko może poprosić o następną lekcję, i jeszcze jedną. Każda kolejna jest
 * krótsza niż misja: trzy kroki zamiast czterech, ok. 10 minut.
 *
 *  1. czytanie albo pisanie — na zmianę: książeczka (lub dźwięk) i dyktando;
 *  2. mówienie — Rozmowa z bohaterem, w KAŻDEJ lekcji (zasada misji dnia);
 *  3. szkoła po angielsku — trening tabliczki albo dział Akademii, który
 *     najdłużej czekał.
 *
 * Plan lekcji jest zapisany w chwili prośby i już się nie zmienia (inaczej po
 * każdym kroku rekomendacje podmieniałyby resztę listy). „Zrobione” liczymy z
 * prawdziwych sesji od tej chwili. Zapis jest na tym urządzeniu i tylko na
 * dziś; wyniki sesji synchronizują się jak zawsze.
 */

import { useSyncExternalStore } from "react";
import { countedSessions, moreReading, speakingStep, type MissionStepView } from "@/lib/dailyMission";
import { departmentStep, sessionCounts, trainingStep } from "@/lib/akademia/mission";
import type { ModuleId, ProgressState as AkademiaState } from "@/lib/akademia/progress/types";
import { SPELL_COUNT, SPELL_SESSION_ID, spellPoolSize } from "@/lib/progress/spell";
import { isTalkSession, SPOKEN_FOR_STEP, spokenSince } from "@/lib/progress/talk";
import { trackOf, type ProgressState as LigaState } from "@/lib/progress/types";

/** Co zalicza krok: dźwięk lub książeczka, dyktando, mówienie, dział Akademii. */
type Goal = "read" | "spell" | "talk" | ModuleId;
type PlannedStep = Omit<MissionStepView, "done"> & { goal: Goal };
export type ExtraLesson = { startTs: number; steps: PlannedStep[] };

/** `number` — numer lekcji dnia: misja to 1, pierwsza dodatkowa to 2. */
export function planExtraLesson(liga: LigaState, akademia: AkademiaState, number: number, now = Date.now()): ExtraLesson {
  const planned = ({ done: _done, ...step }: MissionStepView, goal: Goal): PlannedStep => ({ ...step, goal });
  const steps: PlannedStep[] = [];

  const reading = moreReading(liga, now);
  const canSpell = spellPoolSize(liga) >= SPELL_COUNT;
  if (canSpell && (number % 2 === 1 || !reading)) {
    steps.push({ goal: "spell", emoji: "✍️", title: "Dyktando", subtitle: "Dźwięki · piszesz ze słuchu", href: "/dyktando" });
  } else if (reading) {
    steps.push(planned(reading, "read"));
  }

  // Podpis z wersji „do zrobienia” — dzisiejsza rozmowa z misji już jest odhaczona.
  steps.push({ ...planned(speakingStep(liga, now), "talk"), subtitle: "Mówienie · odpowiadasz na głos" });

  // Trening, gdy dziś jeszcze go nie było (misja miała lekcję „Liczymy co N”)
  // i co trzecią lekcję; poza tym działy Akademii na zmianę.
  const training = trainingStep(akademia, now);
  const department = departmentStep(akademia, now, { next: true });
  const school = !training.done || number % 3 === 1 || !department ? training : department;
  steps.push(planned(school, school.module));

  return { startTs: now, steps };
}

/** Kroki lekcji z policzonym „zrobione” — z sesji od chwili jej rozpoczęcia. */
export function extraLessonSteps(lesson: ExtraLesson, liga: LigaState, akademia: AkademiaState): MissionStepView[] {
  const sessions = countedSessions(liga, lesson.startTs);
  const isDone = (goal: Goal): boolean => {
    if (goal === "talk") return spokenSince(liga, lesson.startTs) >= SPOKEN_FOR_STEP;
    if (goal === "spell") return sessions.some((session) => session.soundId === SPELL_SESSION_ID);
    if (goal === "read") {
      return sessions.some(
        (session) => trackOf(session) === "phonics" && !isTalkSession(session) && session.soundId !== SPELL_SESSION_ID,
      );
    }
    return akademia.sessions.some(
      (session) => session.module === goal && session.endedTs > lesson.startTs && sessionCounts(session),
    );
  };
  return lesson.steps.map(({ goal, ...step }) => ({ ...step, done: isDone(goal) }));
}

// --- zapis na tym urządzeniu ---------------------------------------------------

const KEY = "phonics.extra-lessons.v1";
const CHANGE_EVENT = "phonics-extra-lessons-change";
const NONE: ExtraLesson[] = [];

const dayOf = (now: number) => new Date(now).toDateString();
let cached: { raw: string | null; day: string; value: ExtraLesson[] } | null = null;

/** Dzisiejsze dodatkowe lekcje, od pierwszej. Wczorajsze same znikają. */
export function readExtraLessons(now = Date.now()): ExtraLesson[] {
  const day = dayOf(now);
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return NONE;
  }
  // Ten sam obiekt dla tego samego zapisu — wymaga tego useSyncExternalStore.
  if (cached && cached.raw === raw && cached.day === day) return cached.value;
  let value = NONE;
  try {
    const parsed = raw ? (JSON.parse(raw) as { day?: string; lessons?: ExtraLesson[] }) : null;
    if (parsed?.day === day && Array.isArray(parsed.lessons)) {
      value = parsed.lessons.filter((lesson) => Number.isFinite(lesson?.startTs) && Array.isArray(lesson.steps));
    }
  } catch {
    // Uszkodzony zapis — jakby dodatkowych lekcji nie było.
  }
  cached = { raw, day, value };
  return value;
}

/** Dokłada lekcję do dzisiejszych. */
export function addExtraLesson(lesson: ExtraLesson): void {
  const lessons = [...readExtraLessons(lesson.startTs), lesson];
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ day: dayOf(lesson.startTs), lessons }));
  } catch {
    // Brak miejsca / tryb prywatny — przycisk nic nie zmieni, reszta działa.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useExtraLessons(): ExtraLesson[] {
  return useSyncExternalStore(subscribe, readExtraLessons, () => NONE);
}
