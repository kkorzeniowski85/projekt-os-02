/**
 * 📱 Użytkowanie aplikacji (prośba rodzica 2026-11-29): ile czasu Liga była
 * otwarta, ile z tego dziecko faktycznie coś robiło, ile było stuknięć i
 * klawiszy, kiedy aplikację otwierano i na jakich ekranach siedziało.
 *
 * CO LICZYMY — tylko liczby, bez treści: czas z aplikacją na ekranie, czas
 * aktywny (stuknięcie, klawisz albo przewinięcie w ostatniej minucie), liczbę
 * stuknięć i klawiszy oraz ekrany. Nie zapisujemy, CO dziecko pisze ani gdzie
 * stuka. Panel rodzica (/rodzic) się nie liczy — to czas rodzica, nie dziecka.
 *
 * WIZYTA = jedno korzystanie z aplikacji na jednym urządzeniu: od otwarcia do
 * zamknięcia. Krótkie wyjście (inna aplikacja, wygaszony ekran) poniżej
 * NEW_VISIT_GAP_MS nie zaczyna nowej wizyty, ale czas poza aplikacją się nie
 * liczy.
 *
 * ZAPIS (localStorage, przedrostek „phonics.” — wersja testowa przenosi go pod
 * „beta.”): lista wizyt w STORAGE_KEY i bieżąca, otwarta wizyta w OPEN_KEY.
 * Bieżąca jest mała i zapisuje się często; listę ruszamy rzadko (koniec
 * wizyty, ukrycie aplikacji, synchronizacja). Synchronizacja: lib/usageSync.ts.
 *
 * Wszystko tu działa po stronie przeglądarki; poza nią funkcje nic nie robią.
 */

import type { DeviceRole } from "@/lib/progress/types";

export type UsagePage = {
  /** Ścieżka bez basePath i końcowego ukośnika, np. „/sesja/sh”, „/”. */
  path: string;
  ms: number;
  activeMs: number;
  /** Stuknięcia i klawisze na tym ekranie. */
  taps: number;
};

export type UsageVisit = {
  /** `${device}-${startTs w base36}` — unikalny między urządzeniami. */
  id: string;
  /** Losowy, stały identyfikator tej przeglądarki (nie sprzętu). */
  device: string;
  role: DeviceRole;
  startTs: number;
  /** Ostatnia chwila z aplikacją na ekranie. */
  endTs: number;
  /** Czas z aplikacją na ekranie. */
  ms: number;
  /** Z tego: z ruchem dziecka w ostatniej minucie. */
  activeMs: number;
  taps: number;
  keys: number;
  /** Ekrany w kolejności pierwszego wejścia (ten sam ekran — jeden wpis). */
  pages: UsagePage[];
};

const STORAGE_KEY = "phonics.usage.v1";
const OPEN_KEY = "phonics.usage.open.v1";
const DEVICE_KEY = "phonics.device-id.v1";

/** Dłuższa przerwa niż ta zaczyna nową wizytę. */
export const NEW_VISIT_GAP_MS = 10 * 60_000;
/** Tyle po ostatnim ruchu dziecka czas liczy się jako aktywny. */
export const ACTIVE_WINDOW_MS = 60_000;
/** Najdłuższy odcinek doliczany jednym krokiem — uśpione urządzenie nie dopisze godzin. */
const MAX_STEP_MS = 15_000;
const KEEP_DAYS = 120;
const MAX_VISITS = 1500;
/** Ekrany, których nie liczymy (rodzic). */
const EXCLUDED = [/^\/rodzic(\/|$)/];

/** Zdarzenie dla panelu rodzica: lista wizyt się zmieniła (np. po synchronizacji). */
export const USAGE_CHANGED = "phonics:uzycie-zmienione";

const browser = () => typeof window !== "undefined" && typeof localStorage !== "undefined";

// --- zapis ---------------------------------------------------------------------

function isVisit(value: unknown): value is UsageVisit {
  const v = value as Partial<UsageVisit> | null;
  return Boolean(
    v &&
      typeof v.id === "string" &&
      typeof v.device === "string" &&
      typeof v.startTs === "number" &&
      typeof v.endTs === "number" &&
      typeof v.ms === "number" &&
      Array.isArray(v.pages),
  );
}

/** Wizyty z dowolnego źródła (zapis, skrzynka) — złe wpisy pomijamy. */
export function parseVisits(raw: unknown): UsageVisit[] {
  const list = Array.isArray(raw) ? raw : (raw as { visits?: unknown })?.visits;
  if (!Array.isArray(list)) return [];
  return list.filter(isVisit).map((v) => ({
    ...v,
    role: v.role === "phone" || v.role === "desktop" ? v.role : "tablet",
    activeMs: typeof v.activeMs === "number" ? v.activeMs : 0,
    taps: typeof v.taps === "number" ? v.taps : 0,
    keys: typeof v.keys === "number" ? v.keys : 0,
    pages: v.pages.filter((p) => p && typeof p.path === "string" && typeof p.ms === "number"),
  }));
}

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Scalanie wizyt z kilku źródeł: suma po `id`; przy tej samej wizycie wygrywa
 * dłużej zapisana (większy endTs, przy remisie więcej czasu). Najstarsze
 * ponad limit odpadają.
 */
export function mergeVisits(...lists: UsageVisit[][]): UsageVisit[] {
  const byId = new Map<string, UsageVisit>();
  for (const list of lists) {
    for (const visit of list) {
      const known = byId.get(visit.id);
      if (!known || visit.endTs > known.endTs || (visit.endTs === known.endTs && visit.ms > known.ms)) {
        byId.set(visit.id, visit);
      }
    }
  }
  const newest = [...byId.values()].sort((a, b) => a.startTs - b.startTs);
  const since = newest.length ? newest[newest.length - 1].endTs - KEEP_DAYS * 86_400_000 : 0;
  return newest.filter((visit) => visit.endTs >= since).slice(-MAX_VISITS);
}

/** Wszystkie znane wizyty (zapisane i bieżąca), od najstarszej. */
export function loadUsage(): UsageVisit[] {
  if (!browser()) return [];
  const open = parseVisits([readJson(OPEN_KEY)].filter(Boolean));
  return mergeVisits(parseVisits(readJson(STORAGE_KEY)), open);
}

/** Zapisuje listę wizyt (bez bieżącej — ta ma własny klucz). */
export function saveUsage(visits: UsageVisit[]): void {
  if (!browser()) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, visits }));
  } catch {
    // Pełna pamięć — trudno; licznik to dodatek, nauka działa dalej.
  }
}

function saveOpen(visit: UsageVisit | null): void {
  try {
    if (visit) localStorage.setItem(OPEN_KEY, JSON.stringify(visit));
    else localStorage.removeItem(OPEN_KEY);
  } catch {
    // jak wyżej
  }
}

function deviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved) return saved;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return "x";
  }
}

/** „/projekt-os-02/sesja/sh/” → „/sesja/sh”. */
export function normalizePath(pathname: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  let path = base && pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  path = path.split(/[?#]/)[0] || "/";
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return path || "/";
}

const excluded = (path: string) => EXCLUDED.some((pattern) => pattern.test(path));

/** Wizyta bez czasu i bez ruchu (np. samo wejście do panelu rodzica) — nie zapisujemy. */
const empty = (visit: UsageVisit) => visit.ms === 0 && visit.taps === 0 && visit.keys === 0;

// --- licznik ---------------------------------------------------------------------

type Tracker = {
  setPath: (pathname: string) => void;
  /** Zapisuje bieżącą wizytę do listy (przed synchronizacją, przy ukryciu). */
  flush: () => void;
  stop: () => void;
};

let tracker: Tracker | null = null;

/**
 * Uruchamia licznik (raz na kartę). `role` — rola urządzenia przy starcie
 * wizyty; `onHidden` — np. wysyłka do skrzynki, gdy aplikacja znika z ekranu.
 */
export function startUsageTracker(role: () => DeviceRole, onHidden?: () => void): Tracker {
  if (tracker) return tracker;
  const device = deviceId();
  // Od razu właściwy ekran — inaczej wejście prosto do /rodzic zaczynałoby wizytę na „/”.
  let path = normalizePath(window.location.pathname);
  let current: UsageVisit | null = parseVisits([readJson(OPEN_KEY)].filter(Boolean))[0] ?? null;
  let lastTick = Date.now();
  let lastMove = 0;
  let lastSave = 0;

  const visible = () => document.visibilityState === "visible";

  /** Zamknięta wizyta trafia do listy, a miejsce bieżącej się zwalnia. */
  function close(): void {
    if (!current) return;
    if (!empty(current)) saveUsage(mergeVisits(parseVisits(readJson(STORAGE_KEY)), [current]));
    current = null;
    saveOpen(null);
  }

  function visit(now: number): UsageVisit {
    if (current && now - current.endTs > NEW_VISIT_GAP_MS) close();
    if (!current) {
      current = {
        id: `${device}-${now.toString(36)}`,
        device,
        role: role(),
        startTs: now,
        endTs: now,
        ms: 0,
        activeMs: 0,
        taps: 0,
        keys: 0,
        pages: [],
      };
    }
    return current;
  }

  function page(v: UsageVisit): UsagePage {
    let p = v.pages.find((candidate) => candidate.path === path);
    if (!p) {
      p = { path, ms: 0, activeMs: 0, taps: 0 };
      v.pages.push(p);
    }
    return p;
  }

  /** Dolicza czas od ostatniego kroku bieżącemu ekranowi. */
  function tick(force = false): void {
    const now = Date.now();
    const step = Math.min(Math.max(0, now - lastTick), MAX_STEP_MS);
    lastTick = now;
    if (!visible() || excluded(path)) return;
    const v = visit(now);
    const p = page(v);
    const active = now - lastMove <= ACTIVE_WINDOW_MS;
    // Pierwszy krok wizyty nie ma „przed”: zaczynamy liczyć od teraz.
    if (v.endTs !== now || v.ms > 0) {
      v.ms += step;
      p.ms += step;
      if (active) {
        v.activeMs += step;
        p.activeMs += step;
      }
    }
    v.endTs = now;
    if ((force || now - lastSave > 10_000) && !empty(v)) {
      lastSave = now;
      saveOpen(v);
    }
  }

  function move(): void {
    const now = Date.now();
    // Ruch po dłuższej bezczynności: czas od ostatniego kroku był bierny.
    if (now - lastMove > ACTIVE_WINDOW_MS) tick();
    lastMove = now;
  }

  function onPointer(): void {
    if (!visible() || excluded(path)) return;
    move();
    const v = visit(Date.now());
    v.taps += 1;
    page(v).taps += 1;
  }

  function onKey(event: KeyboardEvent): void {
    if (event.repeat || ["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"].includes(event.key)) return;
    if (!visible() || excluded(path)) return;
    move();
    const v = visit(Date.now());
    v.keys += 1;
    page(v).taps += 1;
  }

  let lastScroll = 0;
  function onScroll(): void {
    const now = Date.now();
    if (now - lastScroll < 2000) return;
    lastScroll = now;
    if (visible() && !excluded(path)) move();
  }

  function onVisibility(): void {
    if (visible()) {
      // Czas poza aplikacją się nie liczy.
      lastTick = Date.now();
      return;
    }
    leave();
  }

  /** Aplikacja znika z ekranu albo karta się zamyka: dopisz i zapisz. */
  function leave(): void {
    tick(true);
    flush();
    onHidden?.();
  }

  function flush(): void {
    if (!current || empty(current)) return;
    saveOpen(current);
    saveUsage(mergeVisits(parseVisits(readJson(STORAGE_KEY)), [current]));
  }

  const timer = window.setInterval(() => tick(), 5000);
  window.addEventListener("pointerdown", onPointer, { capture: true, passive: true });
  window.addEventListener("keydown", onKey, { capture: true });
  window.addEventListener("wheel", onScroll, { capture: true, passive: true });
  window.addEventListener("touchmove", onScroll, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  // Przy zamykaniu karty stan widoczności bywa jeszcze „visible” — osobna obsługa.
  window.addEventListener("pagehide", leave);

  tracker = {
    setPath(pathname: string) {
      const next = normalizePath(pathname);
      if (next === path) return;
      tick();
      path = next;
      if (!excluded(path) && visible()) page(visit(Date.now()));
    },
    flush() {
      tick(true);
      flush();
    },
    stop() {
      tick(true);
      flush();
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", onPointer, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("wheel", onScroll, { capture: true });
      window.removeEventListener("touchmove", onScroll, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      tracker = null;
    },
  };
  return tracker;
}

/** Zapis bieżącej wizyty przed odczytem listy (synchronizacja, panel rodzica). */
export function flushUsage(): void {
  tracker?.flush();
}
