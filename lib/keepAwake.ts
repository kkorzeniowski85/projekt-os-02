/**
 * Ekran nie przygasa i nie gaśnie, gdy dziecko korzysta z aplikacji (Screen
 * Wake Lock). Prośby rodzica: 2026-09-27 (w trakcie ćwiczenia) i 2026-12-31
 * (także bez dotykania — dziecko słucha albo myśli, na każdym ekranie).
 *
 * Bezpiecznik: po IDLE_MS bez dotknięcia blokada się zwalnia i działa zwykłe
 * wygaszanie — zapomniany tablet nie świeci do rozładowania. Dotknięcie włącza
 * ją znowu.
 *
 * System sam zwalnia blokadę, gdy strona schodzi z ekranu (a bywa, że i bez
 * tego), dlatego poza zdarzeniami sprawdzamy ją co CHECK_MS i prosimy ponownie.
 */

const IDLE_MS = 15 * 60_000;
const CHECK_MS = 20_000;

/** Włącza pilnowanie ekranu; zwraca wyłącznik. Bez wsparcia przeglądarki nic nie robi. */
export function startKeepAwake(): () => void {
  if (!("wakeLock" in navigator)) return () => undefined;

  let lock: WakeLockSentinel | null = null;
  let requesting = false;
  let stopped = false;
  let lastTouch = Date.now();

  const wanted = () =>
    !stopped && document.visibilityState === "visible" && Date.now() - lastTouch < IDLE_MS;

  const release = () => {
    const current = lock;
    lock = null;
    if (current && !current.released) void current.release().catch(() => undefined);
  };

  const update = async () => {
    if (!wanted()) {
      release();
      return;
    }
    if (requesting || (lock && !lock.released)) return;
    requesting = true;
    try {
      lock = await navigator.wakeLock.request("screen");
      // Zanim system odpowiedział, mogło przestać być potrzebne.
      if (!wanted()) release();
    } catch {
      // Oszczędzanie energii albo brak zgody — ekran gaśnie jak zwykle, spróbujemy za chwilę.
    } finally {
      requesting = false;
    }
  };

  const onTouch = () => {
    lastTouch = Date.now();
    void update();
  };
  const onVisibility = () => {
    // Powrót na ekran (odblokowany tablet) to też znak, że ktoś przy nim jest.
    if (document.visibilityState === "visible") lastTouch = Date.now();
    void update();
  };

  window.addEventListener("pointerdown", onTouch, { capture: true, passive: true });
  window.addEventListener("keydown", onTouch, { capture: true });
  document.addEventListener("visibilitychange", onVisibility);
  const timer = setInterval(() => void update(), CHECK_MS);
  void update();

  return () => {
    stopped = true;
    window.removeEventListener("pointerdown", onTouch, { capture: true });
    window.removeEventListener("keydown", onTouch, { capture: true });
    document.removeEventListener("visibilitychange", onVisibility);
    clearInterval(timer);
    release();
  };
}
