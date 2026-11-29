"use client";

/**
 * 📒 Dziennik nauki — zakładka panelu rodzica (prośba rodzica 2026-11-29:
 * „ile był używany, ile robił i co zrobił”, także na tablecie poza domem).
 *
 * Dzień po dniu: godzina, czas, urządzenie, tryb, wynik i konkretne błędy
 * każdej sesji — z Dźwięków i z Akademii. Dane z innych urządzeń przychodzą
 * synchronizacją (zakładka „Synchronizacja i kopie”); bez niej widać tylko to
 * urządzenie. Logika: lib/learningLog.ts.
 *
 * Plus użytkowanie aplikacji (lib/usage.ts): czas z aplikacją na ekranie, czas
 * aktywny, stuknięcia, klawisze, otwarcia i ekrany — z przebiegiem każdego
 * korzystania. Dochodzi własną szufladą synchronizacji (lib/usageSync.ts).
 */

import { useEffect, useMemo, useState } from "react";
import { BigButton, Card } from "@/components/ui";
import { useProgress as useAkademiaProgress } from "@/lib/akademia/progress/store";
import {
  DEVICE_LABEL,
  MODE_LABEL,
  buildLearningLog,
  formatDuration,
  keysText,
  learningLogCsv,
  learningLogText,
  logSummary,
  tapsText,
  timeOf,
  usageCsv,
  usageLine,
  type LogEntry,
  type UsageDay,
} from "@/lib/learningLog";
import { downloadFile } from "@/lib/progress/report";
import { useProgress } from "@/lib/progress/store";
import { subscribeSync, type SyncStatus } from "@/lib/progress/sync";
import { USAGE_CHANGED, flushUsage, loadUsage, type UsageVisit } from "@/lib/usage";
import { plural } from "./plural";

const PERIODS = [7, 14, 30, 90] as const;

export function LearningLogPanel() {
  const { state } = useProgress();
  const { state: akademia } = useAkademiaProgress();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [visits, setVisits] = useState<UsageVisit[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => subscribeSync(setSync), []);

  // Użytkowanie: z pamięci od razu, potem świeże ze skrzynki (inne urządzenia).
  useEffect(() => {
    const reload = () => setVisits(loadUsage());
    flushUsage();
    reload();
    void import("@/lib/usageSync")
      .then(({ syncUsage }) => syncUsage())
      .catch(() => undefined)
      .then(reload);
    window.addEventListener(USAGE_CHANGED, reload);
    window.addEventListener("storage", reload);
    return () => {
      window.removeEventListener(USAGE_CHANGED, reload);
      window.removeEventListener("storage", reload);
    };
  }, []);

  async function refresh() {
    setRefreshing(true);
    try {
      const { syncUsage } = await import("@/lib/usageSync");
      await syncUsage();
    } catch {
      setMessage("Nie udało się pobrać świeżych danych — spróbuj za chwilę.");
    } finally {
      setVisits(loadUsage());
      setRefreshing(false);
    }
  }

  const log = useMemo(() => buildLearningLog(state, akademia, days, Date.now(), visits), [state, akademia, days, visits]);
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

        <p className="mb-2 text-sm font-bold text-paper/80">Nauka</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Sesje ćwiczeń" value={String(summary.sessions)} />
          <Stat label="Czas ćwiczeń" value={formatDuration(summary.ms)} />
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

        <p className="mt-5 mb-2 text-sm font-bold text-paper/80">📱 Użytkowanie aplikacji</p>
        {summary.usage.opens > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Czas w aplikacji" value={formatDuration(summary.usage.ms)} />
              <Stat label="Z tego aktywnie" value={formatDuration(summary.usage.activeMs)} />
              <Stat label="Otwarcia" value={String(summary.usage.opens)} />
              <Stat
                label="Stuknięcia"
                value={String(summary.usage.taps)}
                note={summary.usage.keys > 0 ? `+ ${keysText(summary.usage.keys)}` : undefined}
              />
            </div>
            <p className="mt-3 flex flex-wrap gap-2 text-sm">
              {summary.usage.devices.map((d) => (
                <span key={d.device} className="rounded-full bg-white/10 px-3 py-1">
                  {DEVICE_LABEL[d.device]}: {formatDuration(d.ms)}, otwarta {d.opens}×
                </span>
              ))}
            </p>
          </>
        ) : (
          <p className="text-sm text-paper/60">Brak danych w tym okresie — licznik działa od 29 listopada 2026.</p>
        )}
        <p className="mt-2 text-xs text-paper/55">
          „Aktywnie” = z ruchem dziecka (stuknięcie, klawisz, przewinięcie) w ostatniej minucie; słuchanie bez
          stukania dłużej niż minutę liczy się tylko do czasu w aplikacji. Liczymy wyłącznie czas i liczbę stuknięć —
          bez tego, co dziecko pisze czy mówi. Panel rodzica się nie liczy.
        </p>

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
            Ćwiczenia do Excela
          </BigButton>
          <BigButton
            tone="quiet"
            onClick={() =>
              downloadFile(`uzytkowanie-${new Date().toISOString().slice(0, 10)}.csv`, usageCsv(log), "text/csv")
            }
          >
            Użytkowanie do Excela
          </BigButton>
          {sync?.enabled && (
            <BigButton tone="quiet" onClick={() => void refresh()}>
              {refreshing ? "Odświeżam…" : "🔄 Odśwież"}
            </BigButton>
          )}
        </div>
        {message && <p className="mt-2 text-sm text-hero-cyan">{message}</p>}
      </Card>

      {log.length === 0 ? (
        <Card>
          <p className="text-paper/60">W tym okresie aplikacja nie była używana.</p>
        </Card>
      ) : (
        log.map((day) => (
          <Card key={day.key}>
            <h3 className="mb-1 text-lg font-bold">{day.label}</h3>
            <p className="text-sm text-paper/60">
              {day.entries.length > 0 ? (
                <>
                  📒 {day.entries.length} {plural(day.entries.length, "sesja", "sesje", "sesji")} ćwiczeń ·{" "}
                  {formatDuration(day.ms)} ·{" "}
                  {day.mistakes === 0 ? "bez błędów" : `${day.mistakes} ${plural(day.mistakes, "błąd", "błędy", "błędów")}`}
                </>
              ) : (
                "📒 bez ćwiczeń"
              )}
            </p>
            {day.usage && <UsageBlock usage={day.usage} />}
            {day.entries.length > 0 && (
              <ul className="mt-3 flex flex-col gap-3">
                {[...day.entries].reverse().map((entry) => (
                  <EntryRow key={entry.id} entry={entry} />
                ))}
              </ul>
            )}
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

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-white/5 p-3">
      <p className="text-xs text-paper/60">{label}</p>
      <p className="text-2xl font-black">{value}</p>
      {note && <p className="text-xs text-hero-cyan">{note}</p>}
    </div>
  );
}

/** Użytkowanie jednego dnia: podsumowanie i (po rozwinięciu) przebieg każdego korzystania. */
function UsageBlock({ usage }: { usage: UsageDay }) {
  return (
    <details className="mt-1 text-sm">
      <summary className="cursor-pointer text-paper/60">📱 W aplikacji: {usageLine(usage)}</summary>
      <ul className="mt-2 flex flex-col gap-2">
        {usage.visits.map((visit) => (
          <li key={visit.id} className="rounded-2xl bg-white/5 p-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-paper/70 tabular-nums">
                {timeOf(visit.startTs)}–{timeOf(visit.endTs)}
              </span>
              <span className="font-bold">{DEVICE_LABEL[visit.role]}</span>
              <span>
                {formatDuration(visit.ms)} (aktywnie {formatDuration(visit.activeMs)}) · {tapsText(visit.taps)}
                {visit.keys > 0 ? ` · ${keysText(visit.keys)}` : ""}
              </span>
            </div>
            {visit.pages.length > 0 && (
              <p className="mt-1 text-paper/75">
                {visit.pages.map((page, i) => (
                  <span key={`${page.label}-${i}`}>
                    {i > 0 && <span className="text-paper/40"> → </span>}
                    {page.label} <span className="text-paper/50">{formatDuration(page.ms)}</span>
                    {page.taps > 0 && <span className="text-paper/50"> ({page.taps} stuk.)</span>}
                  </span>
                ))}
              </p>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
