"use client";

/**
 * 📒 Dziennik nauki — zakładka panelu rodzica (prośba rodzica 2026-11-29:
 * „ile był używany, ile robił i co zrobił”, także na tablecie poza domem).
 *
 * Dzień po dniu: godzina, czas, urządzenie, tryb, wynik i konkretne błędy
 * każdej sesji — z Dźwięków i z Akademii. Dane z innych urządzeń przychodzą
 * synchronizacją (zakładka „Synchronizacja i kopie”); bez niej widać tylko to
 * urządzenie. Logika: lib/learningLog.ts.
 */

import { useEffect, useMemo, useState } from "react";
import { BigButton, Card } from "@/components/ui";
import { useProgress as useAkademiaProgress } from "@/lib/akademia/progress/store";
import {
  DEVICE_LABEL,
  MODE_LABEL,
  buildLearningLog,
  formatDuration,
  learningLogCsv,
  learningLogText,
  logSummary,
  timeOf,
  type LogEntry,
} from "@/lib/learningLog";
import { downloadFile } from "@/lib/progress/report";
import { useProgress } from "@/lib/progress/store";
import { subscribeSync, type SyncStatus } from "@/lib/progress/sync";
import { plural } from "./plural";

const PERIODS = [7, 14, 30, 90] as const;

export function LearningLogPanel() {
  const { state } = useProgress();
  const { state: akademia } = useAkademiaProgress();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => subscribeSync(setSync), []);

  const log = useMemo(() => buildLearningLog(state, akademia, days), [state, akademia, days]);
  const summary = useMemo(() => logSummary(log), [log]);
  const name = state.childName && state.childName !== "Bohater" ? state.childName : "dziecko";

  async function copy() {
    try {
      await navigator.clipboard.writeText(learningLogText(log, name));
      setMessage("Dziennik skopiowany — można go wkleić do wiadomości albo do Claude.");
    } catch {
      setMessage("Nie udało się skopiować — pobierz plik do Excela.");
    }
  }

  return (
    <div className="flex flex-col gap-6 select-text">
      <Card>
        <h2 className="mb-1 text-lg font-bold">📒 Dziennik nauki</h2>
        <p className="mb-3 text-sm text-paper/70">
          Dzień po dniu: kiedy i jak długo, na jakim urządzeniu, co było ćwiczone i gdzie były błędy — Dźwięki i
          Akademia razem. Czas to od otwarcia do zamknięcia ćwiczenia.
        </p>

        {sync && !sync.enabled ? (
          <p className="mb-3 rounded-xl bg-hero-pink/15 px-3 py-2 text-sm text-paper/90">
            ⚠️ Synchronizacja jest wyłączona — widać tylko to, co było robione na tym urządzeniu. Włącz ją w zakładce
            „🔄 Synchronizacja i kopie” i podłącz tablet kodem QR, a dziennik pokaże wszystkie urządzenia.
          </p>
        ) : sync?.enabled ? (
          <p className="mb-3 text-xs text-paper/60">
            🔄 Dane ze wszystkich podłączonych urządzeń
            {sync.lastOkTs ? ` · ostatnia synchronizacja ${new Date(sync.lastOkTs).toLocaleString("pl-PL")}` : ""}.
            Ćwiczenia bez internetu dojdą, gdy tamto urządzenie znów otworzy aplikację w sieci.
          </p>
        ) : null}

        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Okres">
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              onClick={() => setDays(period)}
              aria-pressed={days === period}
              className={`min-h-11 rounded-full px-4 text-sm font-bold ${
                days === period ? "bg-hero-gold text-night" : "bg-white/10 text-paper"
              }`}
            >
              {period} dni
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Sesje" value={String(summary.sessions)} />
          <Stat label="Czas" value={formatDuration(summary.ms)} />
          <Stat label="Dni nauki" value={`${summary.days} z ${days}`} />
        </div>
        {summary.devices.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-2 text-sm">
            {summary.devices.map((d) => (
              <span key={d.device} className="rounded-full bg-white/10 px-3 py-1">
                {DEVICE_LABEL[d.device]}: {d.sessions} {plural(d.sessions, "sesja", "sesje", "sesji")}, {formatDuration(d.ms)}
              </span>
            ))}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-3">
          <BigButton tone="quiet" onClick={() => void copy()}>
            Kopiuj dziennik
          </BigButton>
          <BigButton
            tone="quiet"
            onClick={() =>
              downloadFile(`dziennik-nauki-${new Date().toISOString().slice(0, 10)}.csv`, learningLogCsv(log), "text/csv")
            }
          >
            Pobierz do Excela
          </BigButton>
        </div>
        {message && <p className="mt-2 text-sm text-hero-cyan">{message}</p>}
      </Card>

      {log.length === 0 ? (
        <Card>
          <p className="text-paper/60">W tym okresie nie było jeszcze żadnej sesji.</p>
        </Card>
      ) : (
        log.map((day) => (
          <Card key={day.key}>
            <h3 className="mb-1 text-lg font-bold">{day.label}</h3>
            <p className="mb-3 text-sm text-paper/60">
              {day.entries.length} {plural(day.entries.length, "sesja", "sesje", "sesji")} · {formatDuration(day.ms)} ·{" "}
              {day.mistakes === 0 ? "bez błędów" : `${day.mistakes} ${plural(day.mistakes, "błąd", "błędy", "błędów")}`}
            </p>
            <ul className="flex flex-col gap-3">
              {[...day.entries].reverse().map((entry) => (
                <EntryRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}

function EntryRow({ entry }: { entry: LogEntry }) {
  return (
    <li className="rounded-2xl bg-white/5 p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-mono text-sm text-paper/70 tabular-nums">
          {timeOf(entry.startedTs)}–{timeOf(entry.endedTs)}
        </span>
        <span className="font-bold">{entry.label}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-2 text-xs">
        <Chip>{formatDuration(entry.ms)}</Chip>
        <Chip>{DEVICE_LABEL[entry.device]}</Chip>
        <Chip>{MODE_LABEL[entry.mode]}</Chip>
        <Chip strong>{entry.result}</Chip>
      </div>
      {entry.mistakes.length > 0 ? (
        <p className="mt-2 text-sm">
          <span className="font-bold text-hero-pink">Błędy: </span>
          {entry.mistakes.map((mistake, i) => (
            <span key={mistake.text}>
              {i > 0 && " · "}
              {mistake.text}
              {mistake.count > 1 && <span className="text-paper/60"> ×{mistake.count}</span>}
            </span>
          ))}
        </p>
      ) : entry.detailed > 0 ? (
        <p className="mt-2 text-sm text-hero-lime">Bez błędów ✓</p>
      ) : null}
    </li>
  );
}

function Chip({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <span className={`rounded-full px-2.5 py-1 ${strong ? "bg-hero-cyan/15 font-bold text-hero-cyan" : "bg-white/10"}`}>
      {children}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/5 p-3">
      <p className="text-xs text-paper/60">{label}</p>
      <p className="text-2xl font-black">{value}</p>
    </div>
  );
}
