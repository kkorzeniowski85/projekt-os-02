/**
 * „Wszystko offline” — strona napędza pobieranie całej aplikacji przez service
 * workera (public/sw.js: fillStep). Bez przycisku (decyzja rodzica 2026-11-29):
 * gdy jest internet i aplikacja jest na ekranie, prosimy SW o kolejne kroki,
 * aż wszystko (strony i nagrania) będzie w pamięci urządzenia. Potem
 * sprawdzamy co godzinę i przy każdym uruchomieniu — po aktualizacji dochodzą
 * tylko zmienione pliki.
 *
 * Postęp zapisujemy w localStorage (OFFLINE_STATUS_KEY) — pokazuje go panel
 * rodzica (Synchronizacja i kopie → Wersja aplikacji).
 */

export const OFFLINE_STATUS_KEY = "phonics.offline.v1";
export const OFFLINE_CHANGED = "phonics:offline-postep";

export type OfflineStatus = {
  ts: number;
  pages?: number;
  pagesLeft?: number;
  clips?: number;
  clipsLeft?: number;
  done?: boolean;
  /** test — wersja testowa nie pobiera; metered — internet komórkowy / oszczędzanie danych. */
  skipped?: "test" | "metered";
  /** full — brak miejsca na urządzeniu. */
  stopped?: "full" | "error" | null;
};

export function readOfflineStatus(): OfflineStatus | null {
  try {
    const raw = localStorage.getItem(OFFLINE_STATUS_KEY);
    return raw ? (JSON.parse(raw) as OfflineStatus) : null;
  } catch {
    return null;
  }
}

/** Uruchamia pobieranie w tle; zwraca sprzątanie. Wymaga zarejestrowanego SW. */
export function startOfflineFill(): () => void {
  const sw = navigator.serviceWorker;
  let waiting = false;
  /** Do tej chwili nie prosimy (komplet, brak sieci, internet komórkowy). */
  let pauseUntil = 0;
  let lost: ReturnType<typeof setTimeout> | undefined;
  let soon: ReturnType<typeof setTimeout> | undefined;

  const kick = () => {
    if (waiting || Date.now() < pauseUntil) return;
    if (!navigator.onLine || document.visibilityState !== "visible") return;
    const controller = sw.controller;
    if (!controller) return;
    waiting = true;
    controller.postMessage({ type: "offline-fill" });
    // Odpowiedź zginęła (SW uśpiony w trakcie) — po minucie wolno prosić znowu.
    clearTimeout(lost);
    lost = setTimeout(() => {
      waiting = false;
    }, 60_000);
  };

  const onMessage = (event: MessageEvent) => {
    const data = event.data as (OfflineStatus & { type?: string; progressed?: boolean }) | null;
    if (!data || data.type !== "offline-progress") return;
    waiting = false;
    clearTimeout(lost);
    const { type: _type, progressed, ...status } = data;
    try {
      localStorage.setItem(OFFLINE_STATUS_KEY, JSON.stringify({ ...status, ts: Date.now() }));
    } catch {
      // pełna pamięć — postęp to tylko informacja
    }
    window.dispatchEvent(new Event(OFFLINE_CHANGED));
    if (data.done) pauseUntil = Date.now() + 60 * 60_000;
    else if (data.skipped || data.stopped) pauseUntil = Date.now() + 10 * 60_000;
    else if (progressed) {
      // Idzie — od razu następny krok.
      clearTimeout(soon);
      soon = setTimeout(kick, 500);
    } else pauseUntil = Date.now() + 2 * 60_000; // nic nie zeszło (słaba sieć) — za chwilę
  };

  const onOnline = () => {
    pauseUntil = 0;
    kick();
  };

  sw.addEventListener("message", onMessage);
  sw.addEventListener("controllerchange", kick);
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", kick);
  const heartbeat = setInterval(kick, 30_000);
  // Po starcie daj stronie i nagraniom pierwszeństwo.
  const start = setTimeout(kick, 5000);

  return () => {
    sw.removeEventListener("message", onMessage);
    sw.removeEventListener("controllerchange", kick);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", kick);
    clearInterval(heartbeat);
    clearTimeout(start);
    clearTimeout(lost);
    clearTimeout(soon);
  };
}
