"use client";

/**
 * Przerwane ćwiczenie do dokończenia (prośba rodzica 2026-12-31): dziecko
 * wychodzi w połowie, a po powrocie ekran startu proponuje „Wróć do
 * przerwanego” obok zaczynania od nowa. Wspólne dla obu działów.
 *
 * Zapisujemy cały przebieg (wylosowane zadania, miejsce, odpowiedzi), po jednym
 * na ćwiczenie i tylko na tym urządzeniu. To NIE jest zapis wyniku: odpowiedzi
 * idą do postępu osobno, przy wyjściu (silniki sesji), żeby rodzic widział je w
 * dzienniku także wtedy, gdy nikt do ćwiczenia nie wróci.
 *
 * Krótka przerwa a długa (`sameSitting`): po chwili to dalej TA SAMA sesja —
 * wynik liczy się raz, z całości. Po dłuższej przerwie reszta zadań to nowa
 * sesja: odpowiedzi łączą się z sesją po czasie (dziennik, książeczki, misja),
 * więc jedna sesja od 10:00 do 16:00 udawałaby sześć godzin nauki.
 */

import { useEffect, useState } from "react";

const PREFIX = "phonics.resume.v1.";
/** Po dwóch tygodniach lepiej zacząć od nowa: zadania są już nie na ten poziom. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const SAME_SITTING_MS = 15 * 60 * 1000;

export type Resume<T> = {
  /** Ile kroków zrobione i ile jest razem — do napisu „zadanie 5 z 12”. */
  step: number;
  total: number;
  /** Chwila ostatniego zapisu (≈ przerwania). */
  ts: number;
  data: T;
};

/** Zapis przebiegu. Wołane po każdym kroku — ostatni wygrywa. */
export function writeResume<T>(key: string, step: number, total: number, data: T): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify({ step, total, ts: Date.now(), data }));
  } catch {
    // Brak miejsca / tryb prywatny — ćwiczenie po prostu zacznie się od nowa.
  }
}

export function clearResume(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    // brak dostępu do localStorage — nie było też zapisu
  }
}

export function readResume<T>(key: string): Resume<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Resume<T>;
    const usable =
      typeof saved?.step === "number" &&
      typeof saved.total === "number" &&
      saved.step < saved.total &&
      typeof saved.ts === "number" &&
      Date.now() - saved.ts < MAX_AGE_MS &&
      typeof saved.data === "object" &&
      saved.data !== null;
    if (usable) return saved;
  } catch {
    // uszkodzony zapis — niżej sprzątamy
  }
  clearResume(key);
  return null;
}

/** Klucze przerwanych ćwiczeń o danym początku, od ostatnio przerwanego. */
export function resumeKeys(start = ""): string[] {
  const found: { key: string; ts: number }[] = [];
  try {
    // Przez key(), nie Object.keys: tylko to omija dane prawdziwej aplikacji w
    // wersji testowej (lib/testModeScript.ts). Najpierw lista, bo odczyt kasuje stare.
    const storage = window.localStorage;
    const all = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
    for (const full of all.filter((key) => key.startsWith(PREFIX + start))) {
      const key = full.slice(PREFIX.length);
      const saved = readResume(key);
      if (saved) found.push({ key, ts: saved.ts });
    }
  } catch {
    return [];
  }
  return found.sort((a, b) => b.ts - a.ts).map(({ key }) => key);
}

/** „Wyczyść postęp”: przerwane ćwiczenia należą do skasowanego postępu. */
export function clearAllResumes(): void {
  for (const key of resumeKeys()) clearResume(key);
}

/** Przerwa tak krótka, że to dalej ta sama sesja. */
export function sameSitting(saved: Resume<unknown>): boolean {
  return Date.now() - saved.ts <= SAME_SITTING_MS;
}

/** Przerwane ćwiczenie dla ekranu startu; null, dopóki nie wiadomo (prerender). */
export function useResume<T>(key: string): Resume<T> | null {
  const [saved, setSaved] = useState<Resume<T> | null>(null);
  useEffect(() => setSaved(readResume<T>(key)), [key]);
  return saved;
}
