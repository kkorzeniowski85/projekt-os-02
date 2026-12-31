/**
 * ⏱️ Minutes to the hour (zakładka w app/matematyka/zegar, components/akademia/MinutesToHour.tsx) — prośba rodzica
 * 2026-12-31: dziecko kręci kółkiem minut 31–59 i od razu widzi, ile zostaje
 * do 60, czyli ile minut „to” po angielsku („eleven minutes to four”).
 *
 * Podpowiedź liczy jak w głowie: najpierw do pełnej dziesiątki, potem
 * dziesiątkami do 60 (49 → +1 → 50 → +10 → 60, razem 11).
 * Wymowa: sayTime z clockGuide.ts — nagrania są już dla każdej minuty.
 */

export const MINUTES_FROM = 31;
export const MINUTES_TO = 59;

/** Ile minut zostaje do pełnej godziny. */
export const minutesLeft = (minute: number) => 60 - minute;

export type HintStep = { from: number; to: number; add: number };

/**
 * Kroki doliczania: do najbliższej pełnej dziesiątki (jeśli trzeba), potem do 60.
 * 49 → [49→50 +1, 50→60 +10]; 50 → [50→60 +10]; 31 → [31→40 +9, 40→60 +20].
 */
export function hintSteps(minute: number): HintStep[] {
  const steps: HintStep[] = [];
  const nextTen = Math.ceil(minute / 10) * 10;
  if (nextTen !== minute) steps.push({ from: minute, to: nextTen, add: nextTen - minute });
  if (nextTen < 60) steps.push({ from: nextTen, to: 60, add: 60 - nextTen });
  return steps;
}
