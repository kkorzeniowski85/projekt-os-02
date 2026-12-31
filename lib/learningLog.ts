/**
 * 📒 Dziennik nauki (prośba rodzica 2026-11-29): dzień po dniu — kiedy, jak
 * długo, na jakim urządzeniu, co dziecko robiło i gdzie się pomyliło. Obie
 * części Ligi (Dźwięki i Akademia) w jednym miejscu.
 *
 * Nic tu nie jest zapisywane osobno: dziennik składa się z tego, co aplikacja
 * i tak zapisuje — sesji (początek, koniec, urządzenie, tryb, wynik) i prób
 * (każda odpowiedź z czasem i tym, czy była dobra). Dzięki temu działa też
 * wstecz i przychodzi z innych urządzeń razem z synchronizacją.
 *
 * Do tego użytkowanie aplikacji (lib/usage.ts): czas z aplikacją na ekranie,
 * czas aktywny, stuknięcia, klawisze, otwarcia i ekrany — też dzień po dniu.
 *
 * Granice:
 *  - sesje zostają na zawsze, ale szczegóły odpowiedzi tylko ostatnie ~2000
 *    (Dźwięki) i ~1500 (Akademia) — starsze dni mają czas i wynik, bez listy
 *    błędów;
 *  - czas to od otwarcia do zamknięcia sesji (zostawiony otwarty ekran też się
 *    liczy), więc to „czas w ćwiczeniu”, nie stoper skupienia.
 */

import type { ProgressState as AkademiaState, SessionRecord as AkademiaSession } from "@/lib/akademia/progress/types";
import { CLASSROOM_UNITS } from "@/lib/akademia/curriculum/classroom";
import { MATHS_TOPICS } from "@/lib/akademia/curriculum/maths";
import { READING_TEXTS } from "@/lib/akademia/curriculum/reading";
import { bookOfSession } from "@/lib/books/progress";
import { getBook } from "@/lib/curriculum/books";
import { getSound } from "@/lib/curriculum/sounds";
import { getTalkEntry } from "@/lib/curriculum/talk";
import { getTopic } from "@/lib/curriculum/vocab";
import { trackOf, type DeviceRole, type ProgressState, type SessionMode, type SessionRecord } from "@/lib/progress/types";
import type { UsageVisit } from "@/lib/usage";

export type LogMistake = { text: string; count: number };

export type LogEntry = {
  id: string;
  part: "dzwieki" | "akademia";
  label: string;
  startedTs: number;
  endedTs: number;
  /** Czas sesji w ms (minuty zaokrąglamy dopiero przy wyświetlaniu i sumach). */
  ms: number;
  device: DeviceRole;
  mode: SessionMode;
  /** „7/8 (88%)”, „sam 4 · z pomocą 1”, „bez punktacji”. */
  result: string;
  mistakes: LogMistake[];
  /** Ile odpowiedzi znamy szczegółowo (0 = starsza sesja, bez listy błędów). */
  detailed: number;
};

/** Jedno korzystanie z aplikacji (wizyta z lib/usage.ts) w wersji do wyświetlenia. */
export type UsageVisitView = {
  id: string;
  startTs: number;
  endTs: number;
  role: DeviceRole;
  ms: number;
  activeMs: number;
  taps: number;
  keys: number;
  /** Ekrany w kolejności wejścia, bez przelotnych (poniżej 5 s i bez stuknięć). */
  pages: { label: string; ms: number; taps: number }[];
};

export type UsageDay = {
  ms: number;
  activeMs: number;
  opens: number;
  taps: number;
  keys: number;
  visits: UsageVisitView[];
};

export type LogDay = {
  /** RRRR-MM-DD (czas lokalny). */
  key: string;
  label: string;
  entries: LogEntry[];
  ms: number;
  mistakes: number;
  /** Użytkowanie aplikacji tego dnia (null — brak danych, np. sprzed 2026-11-29). */
  usage: UsageDay | null;
};

export const DEVICE_LABEL: Record<DeviceRole, string> = {
  phone: "📱 telefon",
  tablet: "📲 tablet",
  desktop: "💻 komputer",
};

export const MODE_LABEL: Record<SessionMode, string> = {
  parent: "z rodzicem",
  solo: "sam",
};

const SLACK_MS = 1500;

const durationOf = (session: { startedTs: number; endedTs: number }) => Math.max(0, session.endedTs - session.startedTs);

/** „12 min”, „<1 min” (krótka sesja), „1 h 5 min”. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes === 0) return ms > 0 ? "<1 min" : "0 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const pct = (correct: number, scored: number) => `${correct}/${scored} (${Math.round((correct / scored) * 100)}%)`;

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(ts: number, now: number): string {
  const key = dayKey(ts);
  const text = new Date(ts).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" });
  if (key === dayKey(now)) return `Dziś — ${text}`;
  if (key === dayKey(now - 86_400_000)) return `Wczoraj — ${text}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const timeOf = (ts: number) => new Date(ts).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

function countUp(texts: string[]): LogMistake[] {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  return [...counts].map(([text, count]) => ({ text, count }));
}

// --- Dźwięki (Liga) ------------------------------------------------------------

/** Nazwa sesji w panelu rodzica (też „Ostatnie sesje”). */
export function ligaSessionLabel(state: ProgressState, session: SessionRecord): string {
  if (trackOf(session) === "vocab") {
    if (session.soundId === "review") return "🔁 Powtórka";
    if (session.soundId === "rozmowa") return "🗣️ Rozmowa";
    if (session.soundId === "dyktando") return "✍️ Dyktando";
    return `💬 ${getTopic(session.soundId)?.titlePl ?? session.soundId}`;
  }
  const bookId = bookOfSession(state, session);
  if (bookId) return `📖 ${getBook(bookId)?.titleEn ?? bookId}`;
  return `🔤 Dźwięk „${getSound(session.soundId)?.grapheme ?? session.soundId}”`;
}

function ligaEntry(state: ProgressState, session: SessionRecord): LogEntry {
  const attempts = state.attempts.filter(
    (attempt) =>
      attempt.soundId === session.soundId &&
      trackOf(attempt) === trackOf(session) &&
      attempt.ts >= session.startedTs - SLACK_MS &&
      attempt.ts <= session.endedTs + SLACK_MS,
  );
  const wrong = attempts.filter((attempt) => attempt.correct === false);
  const spoken = attempts.filter((attempt) => attempt.exercise === "talk" || attempt.exercise === "say");
  const pages = attempts.filter((attempt) => attempt.exercise === "book");

  const mistakes = countUp(
    wrong
      .filter((attempt) => attempt.exercise !== "book")
      .map((attempt) => {
        if (attempt.exercise === "talk") return `z pomocą: ${getTalkEntry(attempt.item)?.question.q ?? attempt.item}`;
        if (attempt.exercise === "say") return `z pomocą: ${attempt.item}`;
        if (attempt.exercise === "spell") {
          return attempt.answer && attempt.answer !== attempt.item
            ? `${attempt.item} (napisał: ${attempt.answer})`
            : `${attempt.item} (z podpowiedzią)`;
        }
        return attempt.answer && attempt.answer !== attempt.item
          ? `${attempt.item} (wybrał: ${attempt.answer})`
          : attempt.item;
      }),
  );
  const helpedPages = pages.filter((attempt) => attempt.correct === false).length;
  if (helpedPages > 0) mistakes.push({ text: "strony czytane z pomocą", count: helpedPages });

  let result = session.scored > 0 ? pct(session.correct, session.scored) : "bez punktacji";
  if (spoken.length > 0 && spoken.length === attempts.length) {
    const rated = spoken.filter((attempt) => attempt.correct !== null);
    const own = rated.filter((attempt) => attempt.correct).length;
    result = rated.length > 0 ? `sam ${own} · z pomocą ${rated.length - own}` : `${spoken.length} odpowiedzi na głos`;
  } else if (pages.length > 0 && session.scored === 0) {
    const alone = pages.filter((attempt) => attempt.correct === true).length;
    result = `${pages.length} ${pages.length === 1 ? "strona" : "stron(y)"}${alone ? ` · sam ${alone}` : ""}`;
  }

  return {
    id: `l-${session.id}`,
    part: "dzwieki",
    label: ligaSessionLabel(state, session),
    startedTs: session.startedTs,
    endedTs: session.endedTs,
    ms: durationOf(session),
    device: session.device,
    mode: session.mode,
    result,
    mistakes,
    detailed: attempts.length,
  };
}

// --- Akademia --------------------------------------------------------------------

function akademiaLabel(session: AkademiaSession): string {
  const { module, unitId } = session;
  if (module === "tables") {
    if (unitId === "mock") return "✖️ Próbny test tabliczki (MTC)";
    const count = unitId.match(/^count-(\d+)$/);
    if (count) return `✖️ Liczymy co ${count[1]}`;
    const practice = unitId.match(/^practice-(\d+)$/);
    return practice ? `✖️ Tabliczka — trening ×${practice[1]}` : "✖️ Tabliczka — trening";
  }
  if (module === "maths") return `➗ ${MATHS_TOPICS.find((topic) => topic.id === unitId)?.titlePl ?? unitId}`;
  if (module === "reading") return `📚 Czytanie: ${READING_TEXTS.find((text) => text.id === unitId)?.titleEn ?? unitId}`;
  return `🏫 ${CLASSROOM_UNITS.find((unit) => unit.id === unitId)?.titlePl ?? unitId}`;
}

/** „7x8” → „7×8”; reszta bez zmian. */
const prettyItem = (item: string) => item.replace(/^(\d+)x(\d+)$/, "$1×$2");

function akademiaEntry(state: AkademiaState, session: AkademiaSession): LogEntry {
  const attempts = state.attempts.filter(
    (attempt) =>
      attempt.module === session.module &&
      attempt.unitId === session.unitId &&
      attempt.ts >= session.startedTs - SLACK_MS &&
      attempt.ts <= session.endedTs + SLACK_MS,
  );
  const mistakes = countUp(
    attempts
      .filter((attempt) => attempt.correct === false)
      .map((attempt) => {
        const answer = attempt.answer && !["ok", "error"].includes(attempt.answer) ? attempt.answer : null;
        return answer ? `${prettyItem(attempt.item)} (odp. ${answer})` : prettyItem(attempt.item);
      }),
  );
  return {
    id: `a-${session.id}`,
    part: "akademia",
    label: akademiaLabel(session),
    startedTs: session.startedTs,
    endedTs: session.endedTs,
    ms: durationOf(session),
    device: session.device,
    mode: session.mode,
    result: session.scored > 0 ? pct(session.correct, session.scored) : "bez punktacji",
    mistakes,
    detailed: attempts.length,
  };
}

// --- Użytkowanie ---------------------------------------------------------------------

/** Nazwa ekranu po ścieżce (lib/usage.ts: normalizePath). */
export function pageLabel(path: string): string {
  const [first, rawSecond, third] = path.split("/").filter(Boolean);
  let second = rawSecond;
  try {
    second = rawSecond ? decodeURIComponent(rawSecond) : rawSecond;
  } catch {
    // zostaje surowy
  }
  switch (first) {
    case undefined:
      return "🏠 Ekran główny";
    case "dzwieki":
      return "🔤 Mapa dźwięków";
    case "sesja":
      return `🔤 Dźwięk „${getSound(second)?.grapheme ?? second}”`;
    case "slownictwo": {
      if (!second) return "💬 Słowa i zwroty";
      const title = getTopic(second)?.titlePl ?? second;
      return third === "scenki" ? `🎭 Scenki: ${title}` : `💬 ${title}`;
    }
    case "ksiazeczki":
      return second ? `📖 ${getBook(second)?.titleEn ?? second}` : "📖 Książeczki";
    case "rozmowa":
      return "🗣️ Rozmowa";
    case "dyktando":
      return "✍️ Dyktando";
    case "powtorka":
      return "🔁 Powtórka";
    case "rymowanki":
      return "🎵 Rymowanki";
    case "tabliczka":
      if (second === "trening") return "✖️ Tabliczka — trening";
      if (second === "test") return "✖️ Test tabliczki (MTC)";
      if (second === "liczenie") return third ? `✖️ Liczymy co ${third}` : "✖️ Liczymy co…";
      return "✖️ Tabliczka";
    case "matematyka":
      if (second === "zegar") return "🕐 Zegar";
      if (second === "zeszyt") return "📓 Zeszyt";
      if (second === "do-pelnej") return "⏱️ Ile do pełnej godziny";
      return second ? `➗ ${MATHS_TOPICS.find((topic) => topic.id === second)?.titlePl ?? second}` : "➗ Matematyka";
    case "czytanie":
      return second ? `📚 ${READING_TEXTS.find((text) => text.id === second)?.titleEn ?? second}` : "📚 Czytanie";
    case "polecenia":
      return second ? `🏫 ${CLASSROOM_UNITS.find((unit) => unit.id === second)?.titlePl ?? second}` : "🏫 Język klasy";
    default:
      return path;
  }
}

function visitView(visit: UsageVisit): UsageVisitView {
  return {
    id: visit.id,
    startTs: visit.startTs,
    endTs: visit.endTs,
    role: visit.role,
    ms: visit.ms,
    activeMs: visit.activeMs,
    taps: visit.taps,
    keys: visit.keys,
    pages: visit.pages
      .filter((page) => page.ms >= 5000 || page.taps > 0)
      .map((page) => ({ label: pageLabel(page.path), ms: page.ms, taps: page.taps })),
  };
}

// --- Całość ----------------------------------------------------------------------

/** Dni z ostatnich `days` dni (od dziś wstecz), najnowsze na górze. */
export function buildLearningLog(
  liga: ProgressState,
  akademia: AkademiaState,
  days: number,
  now = Date.now(),
  visits: UsageVisit[] = [],
): LogDay[] {
  const since = new Date(now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));
  const from = since.getTime();

  const entries = [
    ...liga.sessions.filter((session) => session.endedTs >= from).map((session) => ligaEntry(liga, session)),
    ...akademia.sessions.filter((session) => session.endedTs >= from).map((session) => akademiaEntry(akademia, session)),
  ].sort((a, b) => b.startedTs - a.startedTs);

  const byDay = new Map<string, LogDay>();
  for (const entry of entries) {
    const key = dayKey(entry.startedTs);
    let day = byDay.get(key);
    if (!day) {
      day = { key, label: dayLabel(entry.startedTs, now), entries: [], ms: 0, mistakes: 0, usage: null };
      byDay.set(key, day);
    }
    day.entries.push(entry);
    day.ms += entry.ms;
    day.mistakes += entry.mistakes.reduce((sum, mistake) => sum + mistake.count, 0);
  }

  // Użytkowanie: wizyta liczy się w dniu, w którym się zaczęła. Dni z samym
  // otwarciem aplikacji (bez ćwiczeń) też się pokazują.
  for (const visit of visits) {
    if (visit.startTs < from || visit.startTs > now + 60_000 || visit.ms <= 0) continue;
    const key = dayKey(visit.startTs);
    let day = byDay.get(key);
    if (!day) {
      day = { key, label: dayLabel(visit.startTs, now), entries: [], ms: 0, mistakes: 0, usage: null };
      byDay.set(key, day);
    }
    const usage = (day.usage ??= { ms: 0, activeMs: 0, opens: 0, taps: 0, keys: 0, visits: [] });
    usage.ms += visit.ms;
    usage.activeMs += visit.activeMs;
    usage.opens += 1;
    usage.taps += visit.taps;
    usage.keys += visit.keys;
    usage.visits.push(visitView(visit));
  }
  for (const day of byDay.values()) day.usage?.visits.sort((a, b) => a.startTs - b.startTs);
  return [...byDay.values()].sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
}

/** Podsumowanie okresu: sesje, minuty, dni nauki i podział na urządzenia. */
export function logSummary(log: LogDay[]) {
  const entries = log.flatMap((day) => day.entries);
  const devices = new Map<DeviceRole, { sessions: number; ms: number }>();
  for (const entry of entries) {
    const d = devices.get(entry.device) ?? { sessions: 0, ms: 0 };
    d.sessions += 1;
    d.ms += entry.ms;
    devices.set(entry.device, d);
  }
  const visits = log.flatMap((day) => day.usage?.visits ?? []);
  const usageDevices = new Map<DeviceRole, { opens: number; ms: number }>();
  for (const visit of visits) {
    const d = usageDevices.get(visit.role) ?? { opens: 0, ms: 0 };
    d.opens += 1;
    d.ms += visit.ms;
    usageDevices.set(visit.role, d);
  }
  return {
    sessions: entries.length,
    ms: entries.reduce((sum, entry) => sum + entry.ms, 0),
    /** Dni z co najmniej jednym ćwiczeniem. */
    days: log.filter((day) => day.entries.length > 0).length,
    devices: [...devices].map(([device, value]) => ({ device, ...value })),
    usage: {
      ms: visits.reduce((sum, visit) => sum + visit.ms, 0),
      activeMs: visits.reduce((sum, visit) => sum + visit.activeMs, 0),
      opens: visits.length,
      taps: visits.reduce((sum, visit) => sum + visit.taps, 0),
      keys: visits.reduce((sum, visit) => sum + visit.keys, 0),
      days: log.filter((day) => day.usage).length,
      devices: [...usageDevices].map(([device, value]) => ({ device, ...value })),
    },
  };
}

/** Polska odmiana: 1 stuknięcie, 2–4 stuknięcia, 5+ stuknięć. */
function forms(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  const last = count % 10;
  const lastTwo = count % 100;
  return last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14) ? few : many;
}

export const tapsText = (count: number) => `${count} ${forms(count, "stuknięcie", "stuknięcia", "stuknięć")}`;
export const keysText = (count: number) => `${count} ${forms(count, "klawisz", "klawisze", "klawiszy")}`;

/** „Ekran główny 2 min → Dźwięk „sh” 12 min (140 stuk.) → …” */
export const pagesText = (visit: UsageVisitView) =>
  visit.pages
    .map(
      (page) =>
        `${page.label.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "")} ${formatDuration(page.ms)}${
          page.taps ? ` (${page.taps} stuk.)` : ""
        }`,
    )
    .join(" → ");

/** „34 min (aktywnie 25 min) · otwarta 3× · 412 stuknięć · 20 klawiszy” */
export function usageLine(usage: { ms: number; activeMs: number; opens: number; taps: number; keys: number }): string {
  const parts = [
    `${formatDuration(usage.ms)} (aktywnie ${formatDuration(usage.activeMs)})`,
    `otwarta ${usage.opens}×`,
    tapsText(usage.taps),
  ];
  if (usage.keys > 0) parts.push(keysText(usage.keys));
  return parts.join(" · ");
}

const mistakeText = (mistakes: LogMistake[]) =>
  mistakes.map((mistake) => (mistake.count > 1 ? `${mistake.text} ×${mistake.count}` : mistake.text)).join("; ");

/** Zwykły tekst — do skopiowania (np. do wiadomości albo do Claude). */
export function learningLogText(log: LogDay[], childName: string): string {
  const summary = logSummary(log);
  const lines = [
    `Dziennik nauki — ${childName}`,
    `Sesje: ${summary.sessions}, czas ćwiczeń: ${formatDuration(summary.ms)}, dni nauki: ${summary.days}. ` +
      summary.devices.map((d) => `${DEVICE_LABEL[d.device]}: ${d.sessions} (${formatDuration(d.ms)})`).join(", "),
  ];
  if (summary.usage.opens > 0) lines.push(`Aplikacja: ${usageLine(summary.usage)}.`);
  for (const day of log) {
    lines.push("", `${day.label} — sesje: ${day.entries.length}, ${formatDuration(day.ms)}`);
    if (day.usage) {
      lines.push(`  Aplikacja: ${usageLine(day.usage)}`);
      for (const visit of day.usage.visits) {
        lines.push(
          `    ${timeOf(visit.startTs)}–${timeOf(visit.endTs)} ${DEVICE_LABEL[visit.role]}: ${formatDuration(visit.ms)} (aktywnie ${formatDuration(visit.activeMs)}), ${tapsText(visit.taps)}${visit.keys ? `, ${keysText(visit.keys)}` : ""} — ${pagesText(visit)}`,
        );
      }
    }
    for (const entry of [...day.entries].reverse()) {
      lines.push(
        `  ${timeOf(entry.startedTs)}–${timeOf(entry.endedTs)} (${formatDuration(entry.ms)}) ${entry.label} · ${DEVICE_LABEL[entry.device]} · ${MODE_LABEL[entry.mode]} · ${entry.result}`,
      );
      if (entry.mistakes.length > 0) lines.push(`      błędy: ${mistakeText(entry.mistakes)}`);
    }
  }
  return lines.join("\n");
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",;\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Arkusz (Excel, Arkusze Google): jedna sesja w wierszu, średnik jako separator (polski Excel). */
export function learningLogCsv(log: LogDay[]): string {
  const header = ["data", "od", "do", "minuty", "dział", "ćwiczenie", "urządzenie", "tryb", "wynik", "błędy"];
  const rows = log.flatMap((day) =>
    [...day.entries].reverse().map((entry) =>
      [
        day.key,
        timeOf(entry.startedTs),
        timeOf(entry.endedTs),
        Math.round(entry.ms / 60000),
        entry.part === "dzwieki" ? "Dźwięki" : "Akademia",
        entry.label.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""),
        DEVICE_LABEL[entry.device].replace(/^\S+\s/, ""),
        MODE_LABEL[entry.mode],
        entry.result,
        mistakeText(entry.mistakes),
      ]
        .map(csvCell)
        .join(";"),
    ),
  );
  // BOM — inaczej Excel czyta polskie litery jako krzaki.
  return "\uFEFF" + [header.join(";"), ...rows].join("\r\n");
}

/** Arkusz użytkowania: jedno korzystanie z aplikacji w wierszu. */
export function usageCsv(log: LogDay[]): string {
  const header = ["data", "od", "do", "urządzenie", "w aplikacji (min)", "aktywnie (min)", "stuknięcia", "klawisze", "ekrany"];
  const rows = log.flatMap((day) =>
    (day.usage?.visits ?? []).map((visit) =>
      [
        day.key,
        timeOf(visit.startTs),
        timeOf(visit.endTs),
        DEVICE_LABEL[visit.role].replace(/^\S+\s/, ""),
        Math.round(visit.ms / 60000),
        Math.round(visit.activeMs / 60000),
        visit.taps,
        visit.keys,
        pagesText(visit),
      ]
        .map(csvCell)
        .join(";"),
    ),
  );
  return "\uFEFF" + [header.join(";"), ...rows].join("\r\n");
}
