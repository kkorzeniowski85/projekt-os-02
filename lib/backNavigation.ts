"use client";

/**
 * Systemowe „wstecz” (przycisk Androida, gest) prowadzi W GÓRĘ aplikacji, a nie
 * po kolei przez wszystko, co się wcześniej otwierało (prośba rodzica
 * 2026-12-31): ćwiczenie → dział → ekran główny → wyjście z aplikacji.
 *
 * Jak: pilnujemy, żeby pod bieżącym ekranem było w historii dokładnie tyle
 * wpisów, ile ekran ma pięter nad sobą (ekran główny 0, dział 1, ćwiczenie 2…).
 * Każdy wpis niesie swój numer (`ligaIndex`). Po każdym przejściu `settle`
 * wyrównuje: za dużo wpisów → cofa, za mało (wejście z misji prosto do lekcji)
 * → dokłada brakujące piętra. Wtedy na ekranie głównym nie ma już nic pod
 * spodem i system sam zamyka aplikację, jak w zwykłych aplikacjach.
 *
 * Zdarzenie `popstate` zatrzymujemy, zanim zobaczy je Next: on odtworzyłby
 * dawny ekran z wpisu, a my chcemy ekran nadrzędny. Montuje: components/BackButton.tsx.
 */

import { useEffect, useRef } from "react";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Ekran nadrzędny; null dla ekranu głównego. `path` bez BASE. */
export function parentOf(path: string, search = ""): string | null {
  const [section, ...rest] = path.split("/").filter(Boolean);
  if (!section) return null;
  // Lekcja dźwięku nie ma swojej listy pod adresem /sesja: z mapy wraca się na
  // mapę, z misji i ekranu głównego — do bazy (tak samo „← Wróć” w lekcji).
  if (section === "sesja") return new URLSearchParams(search).get("z") === "mapa" ? "/dzwieki/" : "/";
  // Zegar jest osobnym działem, choć jego strony leżą pod /matematyka.
  if (section === "matematyka" && rest[0] === "zegar") return "/";
  if (section === "matematyka" && rest[0] === "time") return "/matematyka/zegar/";
  if (rest.length === 0) return "/";
  if (section === "slownictwo" && rest.length > 1) return `/slownictwo/${rest[0]}/`;
  return `/${section}/`;
}

/** Droga od ekranu głównego do tego ekranu, razem z nim. */
export function trailOf(path: string, search = ""): string[] {
  const parent = parentOf(path, search);
  return parent === null ? [path + search] : [...trailOf(parent), path + search];
}

type Navigate = (href: string, options?: { scroll?: boolean }) => void;

/** Wpisy historii pod bieżącym. */
let index = 0;
/** Adres pokazywanego ekranu (location po cofnięciu wskazuje już inny wpis). */
let screen = { path: "/", search: "" };
/** Ekrany bez własnego adresu (rozmowa, scenka, test) — ostatni jest na wierzchu. */
const inner: (() => void)[] = [];
/** Trwa nasze własne cofanie: wpis, który trzeba potem odtworzyć. */
let moving: { state: unknown; url: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Miejsce przewinięcia ekranów, żeby „wstecz” wracało tam, gdzie się było. */
const scrolls = new Map<string, number>();
let restore: number | null = null;

const stamp = (state: unknown, at: number) => ({ ...(state as object | null), ligaIndex: at });
const readPath = () => ({ path: location.pathname.slice(BASE.length) || "/", search: location.search });
const samePath = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

function settle(): void {
  if (moving) return;
  screen = readPath();
  const trail = trailOf(screen.path, screen.search);
  const want = trail.length - 1 + inner.length;
  const url = location.href;
  const state: unknown = history.state;
  if (index > want) {
    moving = { state, url };
    history.go(want - index);
  } else if (index < want) {
    // Pierwotne metody: Next nie ma się dowiedzieć o wpisach-piętrach.
    const write = History.prototype;
    write.replaceState.call(history, stamp(state, index), "", BASE + (trail[index] ?? trail[trail.length - 1]));
    while (index < want) {
      index += 1;
      write.pushState.call(history, stamp(state, index), "", index < want && trail[index] ? BASE + trail[index] : url);
    }
  }
}

/** Po bieżącym renderze: zmiana adresu i zniknięcie ekranu liczą się razem. */
export function settleSoon(): void {
  clearTimeout(timer);
  timer = setTimeout(settle, 0);
}

/** Nowy ekran na wierzchu (wołane po zmianie adresu). */
export function screenChanged(): void {
  if (restore !== null) {
    window.scrollTo(0, restore);
    restore = null;
  }
  settleSoon();
}

/** Podpina się pod historię przeglądarki; zwraca odpięcie. */
export function watchBack(navigate: Navigate): () => void {
  index = Number(history.state?.ligaIndex) || 0;
  const { pushState, replaceState } = history;
  history.pushState = function (state, unused, url) {
    index += 1;
    pushState.call(history, stamp(state, index), unused, url);
  };
  history.replaceState = function (state, unused, url) {
    replaceState.call(history, stamp(state, index), unused, url);
  };
  history.scrollRestoration = "manual";

  const onPop = (event: PopStateEvent) => {
    event.stopImmediatePropagation();
    const before = index;
    index = Number(event.state?.ligaIndex) || 0;
    if (moving) {
      History.prototype.replaceState.call(history, stamp(moving.state, index), "", moving.url);
      moving = null;
      settleSoon();
      return;
    }
    const landed = readPath();
    let target = landed.path + landed.search + location.hash;
    if (index === before - 1) {
      const step = inner[inner.length - 1];
      if (step) {
        step();
        settleSoon();
        return;
      }
      // Wpis pod spodem to zwykle właśnie ekran nadrzędny, z pełnym adresem
      // (np. otwartą zakładką). Gdy nie jest — idziemy do nadrzędnego i tak.
      const parent = parentOf(screen.path, screen.search);
      if (parent !== null && !samePath(parent, landed.path)) target = parent;
    }
    const [path] = target.split(/[?#]/);
    if (samePath(path, screen.path)) {
      settleSoon();
      return;
    }
    restore = scrolls.get(path.replace(/\/+$/, "")) ?? 0;
    navigate(target, { scroll: false });
  };
  const onClick = () => {
    scrolls.set(screen.path.replace(/\/+$/, ""), window.scrollY);
    // Chrome pomija przy „wstecz” wpisy dołożone bez udziału użytkownika
    // (wejście od razu do lekcji) — dokładamy je przy pierwszym stuknięciu.
    settleSoon();
  };
  // Faza przechwytywania: przed nasłuchem Nexta i przed obsługą stuknięcia.
  window.addEventListener("popstate", onPop, true);
  document.addEventListener("click", onClick, true);
  return () => {
    window.removeEventListener("popstate", onPop, true);
    document.removeEventListener("click", onClick, true);
    history.pushState = pushState;
    history.replaceState = replaceState;
    clearTimeout(timer);
  };
}

/**
 * Ekran bez własnego adresu: „wstecz” woła `onBack`, zamiast opuszczać stronę.
 * null — teraz „wstecz” działa zwyczajnie (np. okno „Przerwać test?” już jest).
 */
export function useBackStep(onBack: (() => void) | null): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  const active = onBack !== null;
  useEffect(() => {
    if (!active) return;
    const step = () => latest.current?.();
    inner.push(step);
    settleSoon();
    return () => {
      inner.splice(inner.indexOf(step), 1);
      settleSoon();
    };
  }, [active]);
}
