"use client";

/**
 * Automatyczna synchronizacja postępu między urządzeniami.
 *
 * ZASADA DZIAŁANIA: wspólna "skrzynka" — jeden dokument JSON pod losowym,
 * niezgadywalnym adresem. Każde urządzenie po zmianie wysyła tam SCALONY stan
 * (pobierz → scal → wyślij), a przy każdym otwarciu i co kilka minut pobiera
 * i scala u siebie. Scalanie to unia sesji po `id` (lib/progress/merge.ts),
 * z pominięciem sesji sprzed wyczyszczenia postępu — jest idempotentne, więc
 * kolejność i powtórzenia nie szkodzą, a stany zbiegają się same.
 *
 * ADRES SKRZYNKI WYMYŚLAMY SAMI — to najważniejsza decyzja w tym pliku i
 * wynik bolesnej lekcji z poprzedniej wersji, która kazała usłudze utworzyć
 * skrzynkę i oddać jej adres w nagłówku odpowiedzi. Tamto podejście miało trzy
 * wady, których tu już nie ma:
 *
 *  1. Włączenie synchronizacji było zapytaniem sieciowym, więc mogło się nie
 *     udać — a wtedy rodzic zostawał z komunikatem o błędzie i bez linku.
 *     Teraz włączenie to wylosowanie kodu lokalnie: nie ma czego zepsuć.
 *  2. Adres przychodził w nagłówku `Location`, który potrafią wyciąć antywirusy
 *     i firmowe proxy podsłuchujące HTTPS. Skrzynka powstawała, ale aplikacja
 *     nigdy nie poznawała jej adresu.
 *  3. Skasowanie skrzynki po stronie usługi (poprzednia usługa robiła to po
 *     24 godzinach!) na zawsze unieważniało adres i wymuszało parowanie od
 *     nowa. Teraz adres jest nasz: kolejny zapis po prostu odtwarza skrzynkę
 *     w tym samym miejscu, a urządzenia dalej się rozumieją.
 *
 * ŹRÓDŁEM PRAWDY pozostaje urządzenie (localStorage). Skrzynka to wyłącznie
 * transport — jej utrata nie gubi ani jednej sesji.
 *
 * PAROWANIE: link z kodem w części #sync=... — kliknięcie go na drugim
 * urządzeniu podłącza je na stałe.
 *
 * PRYWATNOŚĆ: w skrzynce lądują statystyki nauki i imię wpisane w ustawieniach.
 * Adres jest losowy (120 bitów), ale to usługa zewnętrzna i kto zna adres, ten
 * czyta i pisze — więc nie trzymamy tam niczego wrażliwego.
 */

import { mergeProgress, parseProgressFile } from "./merge";
import type { ProgressState } from "./types";
import { TEST_MODE } from "@/lib/testMode";

const ENDPOINT = "https://textdb.dev/api/data";
const KEY_PREFIX = "liga-dzwiekow-";
const STORAGE_KEY = "phonics.sync.v2";
/** Klucz poprzedniej wersji (inna usługa) — tamte kody są bezużyteczne. */
const STORAGE_KEY_STARY = "phonics.sync.v1";
/** Usługa odrzuca ładunki powyżej ~1 MB; zostawiamy zapas na koperty. */
const LIMIT_BAJTOW = 800_000;

export type SyncError = "brak-sieci" | "usluga-odmowila" | "za-duzo-danych";

export type SyncStatus = {
  enabled: boolean;
  code: string | null;
  lastOkTs: number | null;
  lastError: SyncError | null;
  /** Szczegół techniczny do panelu rodzica — bez niego diagnoza to zgadywanie. */
  lastErrorDetail: string | null;
  syncing: boolean;
  /**
   * Ile sesji tego urządzenia zachowano przy dołączeniu do rodziny, która
   * wcześniej wyczyściła postęp (patrz pendingJoin) — do informacji w panelu.
   */
  keptOnJoin: { sessions: number; resetTs: number } | null;
};

let status: SyncStatus = {
  enabled: false,
  code: null,
  lastOkTs: null,
  lastError: null,
  lastErrorDetail: null,
  syncing: false,
  keptOnJoin: null,
};

const listeners = new Set<(s: SyncStatus) => void>();

function emit(zmiany: Partial<SyncStatus>) {
  status = { ...status, ...zmiany };
  listeners.forEach((cb) => cb(status));
}

export function subscribeSync(cb: (s: SyncStatus) => void): () => void {
  listeners.add(cb);
  cb(status);
  return () => listeners.delete(cb);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

// --- kod rodziny -----------------------------------------------------------

/**
 * 24 znaki z 32-elementowego alfabetu = 120 bitów losowości. Alfabet jest
 * potęgą dwójki (maska &31), więc znaki są równie prawdopodobne — bez tego
 * reszta z dzielenia faworyzowałaby początek alfabetu. Nie ma "l", "o", "0"
 * ani "1", bo kod bywa przepisywany ręcznie z ekranu na ekran.
 */
const ALFABET = "abcdefghijkmnpqrstuvwxyz23456789";

function newCode(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALFABET[b & 31]).join("");
}

export function loadSyncCode(): string | null {
  // Wersja testowa (lib/testMode.ts): bez synchronizacji — patrz TEST_MODE.
  if (TEST_MODE) return null;
  try {
    // Kody poprzedniej usługi nie działają w tej — sprzątamy, żeby nie udawały
    // działającej synchronizacji.
    localStorage.removeItem(STORAGE_KEY_STARY);
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const code = (JSON.parse(raw) as { code?: string }).code ?? null;
    emit({ enabled: Boolean(code), code });
    return code;
  } catch {
    return null;
  }
}

function saveSyncCode(code: string | null): void {
  try {
    if (code) localStorage.setItem(STORAGE_KEY, JSON.stringify({ code }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // brak localStorage — synchronizacja i tak nie ma sensu
  }
  emit({ enabled: Boolean(code), code, lastError: null, lastErrorDetail: null, keptOnJoin: null });
}

/**
 * Włączenie synchronizacji: losujemy kod i od razu go zapisujemy. Celowo NIE
 * czekamy na sieć — link parowania ma się pojawić natychmiast, a pierwsza
 * wysyłka pojedzie w tle (i tak powtarza się co kilka minut).
 */
export function enableSync(): string {
  // Wersja testowa (lib/testMode.ts): bez synchronizacji — patrz TEST_MODE.
  if (TEST_MODE) return "";
  const code = newCode();
  saveSyncCode(code);
  noteJoin(code);
  return code;
}

export function disableSync(): void {
  saveSyncCode(null);
  noteJoin(null);
}

/**
 * Przejęcie kodu z linku parowania (#sync=...). Wywoływane raz przy starcie.
 * Zwraca true, gdy urządzenie właśnie zostało sparowane.
 */
export function adoptFromHash(): boolean {
  // Wersja testowa (lib/testMode.ts): bez synchronizacji — patrz TEST_MODE.
  if (TEST_MODE) return false;
  if (typeof window === "undefined") return false;
  const match = window.location.hash.match(/[#&]sync=([a-zA-Z0-9-]{16,})/);
  if (!match) return false;
  saveSyncCode(match[1]);
  noteJoin(match[1]);
  // Sprzątamy adres, żeby kod nie wisiał w pasku i historii.
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return true;
}

export function pairingLink(): string | null {
  if (!status.code || typeof window === "undefined") return null;
  const base = window.location.pathname.replace(/rodzic\/?$/, "");
  return `${window.location.origin}${base}#sync=${status.code}`;
}

// --- do której rodziny należy reset ----------------------------------------

/**
 * Kod rodziny, w której zapadły znaczniki resetu i przywrócenia zapisane w
 * postępie tego urządzenia (null = zapadły bez synchronizacji).
 *
 * Bez tego „Wyczyść postęp" na nowym tablecie (np. po próbnych sesjach, przy
 * wyłączonej synchronizacji) po sparowaniu stawał się resetem CAŁEJ rodziny:
 * scalanie bierze najnowszy reset z obu stron, więc skasowałoby historię z
 * pozostałych urządzeń i ze skrzynki. Store przed obiegiem porównuje ten kod
 * z bieżącym i przy różnicy zdejmuje znaczniki (patrz runSync) — sesje sprzed
 * lokalnego resetu i tak już tu nie istnieją, więc nic nie wraca.
 *
 * Osobny klucz, a nie pole postępu: postęp trafia do plików kopii, a kod
 * rodziny to klucz do skrzynki i nie powinien leżeć na Dysku.
 */
const MARKERS_KEY = "phonics.sync.markers.v1";

export function markersFamily(): string | null {
  try {
    const raw = localStorage.getItem(MARKERS_KEY);
    return raw ? ((JSON.parse(raw) as { code?: string | null }).code ?? null) : null;
  } catch {
    return null;
  }
}

export function setMarkersFamily(code: string | null): void {
  try {
    localStorage.setItem(MARKERS_KEY, JSON.stringify({ code }));
  } catch {
    // brak localStorage — synchronizacja i tak nie działa
  }
}

// --- dołączenie do rodziny ---------------------------------------------------

/**
 * Kod rodziny, do której to urządzenie właśnie dołączyło (QR, krótki kod,
 * włączenie synchronizacji), a jeszcze nie scaliło się z jej skrzynką.
 *
 * Odwrotność markersFamily: reset zrobiony w rodzinie, ZANIM urządzenie do
 * niej dołączyło, nie dotyczy jego historii. Bez tego telefon z historią,
 * podłączony do tabletu, na którym ktoś wcześniej wyczyścił próbne sesje,
 * po cichu tracił wszystkie sesje sprzed tamtego resetu. Store przy pierwszym
 * scaleniu zachowuje je przywróceniem (patrz runSync).
 *
 * Zapisujemy to W CHWILI zmiany kodu, a nie wnioskujemy z braku
 * markersFamily: urządzenie tuż po aktualizacji aplikacji też nie ma tego
 * klucza, a reset jego własnej rodziny ma je objąć. Z tego samego powodu
 * ponowne podłączenie do rodziny, w której urządzenie już było, to nie
 * dołączenie.
 */
const JOIN_KEY = "phonics.sync.joining.v1";

function noteJoin(code: string | null): void {
  try {
    if (code && markersFamily() !== code) localStorage.setItem(JOIN_KEY, JSON.stringify({ code }));
    else localStorage.removeItem(JOIN_KEY);
  } catch {
    // brak localStorage — synchronizacja i tak nie działa
  }
}

export function pendingJoin(): string | null {
  try {
    const raw = localStorage.getItem(JOIN_KEY);
    return raw ? ((JSON.parse(raw) as { code?: string | null }).code ?? null) : null;
  } catch {
    return null;
  }
}

/** Dołączenie do `code` załatwione — pierwsze scalenie ze skrzynką się odbyło. */
export function finishJoin(code: string, kept: SyncStatus["keptOnJoin"]): void {
  try {
    if (pendingJoin() === code) localStorage.removeItem(JOIN_KEY);
  } catch {
    // brak localStorage — synchronizacja i tak nie działa
  }
  if (kept) emit({ keptOnJoin: kept });
}

// --- krótki kod do przepisania ---------------------------------------------

/**
 * Kod QR nie pomoże urządzeniu bez aparatu (typowy pecet), a długiego kodu
 * rodziny nikt nie przepisze z ekranu. Dlatego obok QR generujemy 6-znakowy
 * kod, który jest tylko PRZEKAZKĄ: leży w osobnej szufladzie skrzynki i
 * zawiera właściwy kod rodziny. Wpisuje się go raz, na drugim urządzeniu.
 *
 * Alfabet bez I, O, 0 i 1 — te znaki mylą się przy przepisywaniu z ekranu.
 */
const KOD_ALFABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function szufladaKodu(short: string): string {
  return mailboxUrl(`para-${short}`);
}

export function normalizeShortCode(wpisane: string): string {
  return wpisane.trim().toUpperCase().replace(/[^A-Z2-9]/g, "");
}

/** Zwraca 6-znakowy kod do przepisania albo null, gdy nie udało się go zapisać. */
export async function createShortCode(): Promise<string | null> {
  // Wersja testowa (lib/testMode.ts): bez synchronizacji — patrz TEST_MODE.
  if (TEST_MODE) return null;
  if (!status.code) return null;

  for (let proba = 0; proba < 3; proba++) {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const short = Array.from(bytes, (b) => KOD_ALFABET[b & 31]).join("");

    // Trafienie w kod używany właśnie przez kogoś innego jest skrajnie mało
    // prawdopodobne (ponad miliard kombinacji), ale nadpisanie cudzej przekazki
    // odcięłoby komuś parowanie — więc sprawdzamy, czy szuflada jest wolna.
    const zajete = await readMailbox(szufladaKodu(short));
    if (!zajete.ok) return null;
    if (zajete.dane.trim()) continue;

    const zapis = await writeMailbox(
      szufladaKodu(short),
      JSON.stringify({ code: status.code, ts: Date.now() }),
    );
    if (zapis.ok) return short;
  }
  return null;
}

/** Podłączenie tego urządzenia kodem przepisanym z drugiego ekranu. */
export async function adoptShortCode(wpisane: string): Promise<boolean> {
  // Wersja testowa (lib/testMode.ts): bez synchronizacji — patrz TEST_MODE.
  if (TEST_MODE) return false;
  const short = normalizeShortCode(wpisane);
  if (short.length !== 6) return false;

  const odczyt = await readMailbox(szufladaKodu(short));
  if (!odczyt.ok || !odczyt.dane.trim()) return false;

  try {
    const dane = JSON.parse(odczyt.dane) as { code?: string };
    if (!dane?.code) return false;
    saveSyncCode(dane.code);
    noteJoin(dane.code);
    return true;
  } catch {
    return false;
  }
}

// --- rozmowa ze skrzynką ---------------------------------------------------

export async function timeoutFetch(
  url: string,
  init: RequestInit = {},
  ms = 20000,
): Promise<Response> {
  // Wersja testowa (lib/testMode.ts): bez synchronizacji — patrz TEST_MODE.
  if (TEST_MODE) throw new TypeError("Wersja testowa: synchronizacja jest wyłączona");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Adres skrzynki rodziny. `sufiks` pozwala trzymać obok siebie kilka szuflad
 * pod jednym kodem — postęp leży w gołym adresie, a nagrania w osobnych
 * (każde nagranie we własnym, bo razem nie zmieściłyby się w limicie).
 */
export function mailboxUrl(code: string, sufiks = ""): string {
  return `${ENDPOINT}/${KEY_PREFIX}${encodeURIComponent(code + sufiks)}`;
}

function adres(code: string): string {
  return mailboxUrl(code);
}

export type Wynik<T> =
  | { ok: true; dane: T }
  | { ok: false; rodzaj: SyncError; opis: string };

/**
 * Surowa treść ze skrzynki. Pusty łańcuch = skrzynka jeszcze nieużywana —
 * to normalny stan, nie błąd.
 */
export async function readMailbox(url: string): Promise<Wynik<string>> {
  let response: Response;
  try {
    response = await timeoutFetch(url);
  } catch (blad) {
    return { ok: false, rodzaj: "brak-sieci", opis: opisWyjatku(blad) };
  }
  if (!response.ok) {
    return { ok: false, rodzaj: "usluga-odmowila", opis: `odczyt HTTP ${response.status}` };
  }

  const text = (await response.text()).trim();
  if (!text) return { ok: true, dane: "" };

  // Usługa oddaje treść w kopercie {"value":"<nasza treść>"}; gdyby kiedyś
  // zaczęła oddawać samą treść, druga gałąź to obsłuży.
  try {
    const koperta = JSON.parse(text) as { value?: unknown };
    if (typeof koperta?.value === "string") return { ok: true, dane: koperta.value };
  } catch {
    // nie koperta — bierzemy tekst jak leci
  }
  return { ok: true, dane: text };
}

export async function writeMailbox(url: string, tresc: string): Promise<Wynik<true>> {
  try {
    const response = await timeoutFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: tresc }),
    });
    if (!response.ok) {
      return { ok: false, rodzaj: "usluga-odmowila", opis: `zapis HTTP ${response.status}` };
    }
    return { ok: true, dane: true };
  } catch (blad) {
    return { ok: false, rodzaj: "brak-sieci", opis: opisWyjatku(blad) };
  }
}

/** `null` w danych = skrzynka jeszcze pusta (nikt nic nie wysłał). To nie błąd. */
async function pobierz(code: string): Promise<Wynik<ProgressState | null>> {
  const surowy = await readMailbox(adres(code));
  if (!surowy.ok) return surowy;
  if (!surowy.dane.trim()) return { ok: true, dane: null };
  return { ok: true, dane: parseProgressFile(surowy.dane) };
}

/**
 * Ładunek do wysyłki. Gdy stan urośnie ponad limit usługi, przycinamy DZIENNIK
 * PRÓB — to dane diagnostyczne, a nie postęp. Sesje (z których odtwarza się
 * cały stan) zostają nietknięte, więc przycięcie niczego nie kosztuje: każde
 * urządzenie ma swoje próby u siebie, a scalanie i tak bierze ich unię.
 */
function doWyslania(state: ProgressState): Wynik<string> {
  let tresc = JSON.stringify(state);
  if (tresc.length > LIMIT_BAJTOW) {
    tresc = JSON.stringify({ ...state, attempts: state.attempts.slice(-200) });
  }
  if (tresc.length > LIMIT_BAJTOW) {
    return {
      ok: false,
      rodzaj: "za-duzo-danych",
      opis: `${Math.round(tresc.length / 1024)} kB po przycięciu`,
    };
  }
  return { ok: true, dane: tresc };
}

async function wyslij(code: string, state: ProgressState): Promise<Wynik<true>> {
  const ladunek = doWyslania(state);
  if (!ladunek.ok) return ladunek;

  try {
    const response = await timeoutFetch(adres(code), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: ladunek.dane }),
    });
    if (!response.ok) {
      return { ok: false, rodzaj: "usluga-odmowila", opis: `zapis HTTP ${response.status}` };
    }
    return { ok: true, dane: true };
  } catch (blad) {
    return { ok: false, rodzaj: "brak-sieci", opis: opisWyjatku(blad) };
  }
}

function opisWyjatku(blad: unknown): string {
  if (blad instanceof DOMException && blad.name === "AbortError") return "przekroczony czas (20 s)";
  if (blad instanceof Error) return blad.message;
  return String(blad);
}

// --- silnik ----------------------------------------------------------------

/**
 * Czy mamy coś, czego skrzynka jeszcze nie widziała?
 *
 * Celowo patrzymy tylko na sesje, imię, decyzje rodzica i znaczniki
 * resetu/przywrócenia, a NIE na dziennik prób. Próby i tak zawsze przyjeżdżają razem z sesją (zapisuje je
 * ten sam commit), więc nic nam nie umyka — a gdybyśmy je tu liczyli,
 * przycięcie dziennika przy limicie rozmiaru zapętliłoby wysyłkę: skrzynka
 * miałaby na stałe mniej prób niż my, więc każdy obieg uznawałby, że trzeba
 * wysłać jeszcze raz.
 */
function mamyWiecej(merged: ProgressState, zdalny: ProgressState): boolean {
  // Id to za mało: sesja przerwana i dokończona ma to samo id, a więcej zadań.
  const znane = new Map(zdalny.sessions.map((s) => [s.id, s]));
  return (
    merged.sessions.some((s) => {
      const tam = znane.get(s.id);
      return !tam || tam.endedTs !== s.endedTs || tam.scored !== s.scored;
    }) ||
    merged.childName !== zdalny.childName ||
    // Imię porównujemy razem ze znacznikiem: sam tekst mógłby się zgadzać,
    // a znacznik nie, i wtedy inne urządzenie przy remisie wybrałoby inaczej.
    (merged.childNameTs ?? 0) !== (zdalny.childNameTs ?? 0) ||
    // „Słowa, które uciekają”: decyzja z telefonu rodzica ma dojść na tablet od
    // razu, nie dopiero z następną sesją zrobioną na telefonie (czyli nigdy).
    Object.entries(merged.itemDecisions ?? {}).some(
      ([klucz, decyzja]) => decyzja.ts > (zdalny.itemDecisions?.[klucz]?.ts ?? 0),
    ) ||
    // Po resecie mamy MNIEJ sesji niż skrzynka, a i tak trzeba wysłać — inaczej
    // skrzynka dalej rozdawałaby skasowany postęp. To samo przy przywróceniu.
    (merged.resetTs ?? 0) > (zdalny.resetTs ?? 0) ||
    (merged.restoreTs ?? 0) > (zdalny.restoreTs ?? 0)
  );
}

/**
 * Pełny obieg: pobierz → scal → (jeśli mamy coś nowego) wyślij.
 * `applyMerged` oddaje scalony stan do magazynu aplikacji — wołający decyduje,
 * czy faktycznie coś się zmieniło i czy zapisać.
 *
 * `prepareLocal` (opcjonalne) dostaje pobraną skrzynkę PRZED scaleniem i
 * zwraca stan lokalny do scalenia — store korzysta z tego przy dołączaniu do
 * rodziny (patrz pendingJoin).
 *
 * Bez blokad i wersjonowania: gdy dwa urządzenia zapiszą naraz, jedno nadpisze
 * drugie. Nic nie ginie, bo każde ma swój postęp u siebie i przy następnym
 * obiegu (po sesji albo co 3 minuty) zobaczy brak i dośle go ponownie.
 */
export async function syncNow(
  localState: ProgressState,
  applyMerged: (merged: ProgressState) => void,
  prepareLocal?: (remote: ProgressState) => ProgressState,
): Promise<void> {
  const code = status.code ?? loadSyncCode();
  if (!code || status.syncing) return;
  emit({ syncing: true });

  try {
    const zdalne = await pobierz(code);
    if (!zdalne.ok) {
      emit({ lastError: zdalne.rodzaj, lastErrorDetail: zdalne.opis });
      return;
    }

    const local = zdalne.dane && prepareLocal ? prepareLocal(zdalne.dane) : localState;
    const merged = zdalne.dane ? mergeProgress(local, zdalne.dane) : local;
    applyMerged(merged);

    if (zdalne.dane && !mamyWiecej(merged, zdalne.dane)) {
      emit({ lastOkTs: Date.now(), lastError: null, lastErrorDetail: null });
      return;
    }

    const wyslany = await wyslij(code, merged);
    if (wyslany.ok) emit({ lastOkTs: Date.now(), lastError: null, lastErrorDetail: null });
    else emit({ lastError: wyslany.rodzaj, lastErrorDetail: wyslany.opis });
  } finally {
    emit({ syncing: false });
  }
}
