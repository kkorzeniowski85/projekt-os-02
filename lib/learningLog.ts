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

export type LogDay = {
  /** RRRR-MM-DD (czas lokalny). */
  key: string;
  label: string;
  entries: LogEntry[];
  ms: number;
  mistakes: number;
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

// --- Całość ----------------------------------------------------------------------

/** Dni z ostatnich `days` dni (od dziś wstecz), najnowsze na górze. */
export function buildLearningLog(
  liga: ProgressState,
  akademia: AkademiaState,
  days: number,
  now = Date.now(),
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
      day = { key, label: dayLabel(entry.startedTs, now), entries: [], ms: 0, mistakes: 0 };
      byDay.set(key, day);
    }
    day.entries.push(entry);
    day.ms += entry.ms;
    day.mistakes += entry.mistakes.reduce((sum, mistake) => sum + mistake.count, 0);
  }
  return [...byDay.values()];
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
  return {
    sessions: entries.length,
    ms: entries.reduce((sum, entry) => sum + entry.ms, 0),
    days: log.length,
    devices: [...devices].map(([device, value]) => ({ device, ...value })),
  };
}

const mistakeText = (mistakes: LogMistake[]) =>
  mistakes.map((mistake) => (mistake.count > 1 ? `${mistake.text} ×${mistake.count}` : mistake.text)).join("; ");

/** Zwykły tekst — do skopiowania (np. do wiadomości albo do Claude). */
export function learningLogText(log: LogDay[], childName: string): string {
  const summary = logSummary(log);
  const lines = [
    `Dziennik nauki — ${childName}`,
    `Sesje: ${summary.sessions}, czas: ${formatDuration(summary.ms)}, dni nauki: ${summary.days}. ` +
      summary.devices.map((d) => `${DEVICE_LABEL[d.device]}: ${d.sessions} (${formatDuration(d.ms)})`).join(", "),
  ];
  for (const day of log) {
    lines.push("", `${day.label} — sesje: ${day.entries.length}, ${formatDuration(day.ms)}`);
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
        entry.label.replace(/^\p{Extended_Pictographic}️?\s*/u, ""),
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
  return "﻿" + [header.join(";"), ...rows].join("\r\n");
}
