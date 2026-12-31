"use client";

/**
 * ⏱️ Ile do pełnej godziny? — prośba rodzica (2026-12-31). Dziecko kręci
 * pionowym kółkiem minut 31–59, a obok od razu widzi, ile zostaje do pełnej
 * godziny (60 − minuty), zegar z zaznaczonym brakującym kawałkiem i jak to
 * powiedzieć po angielsku („eleven minutes to four” — nagranie z ściągi
 * zegara, clockGuide.ts). Pod spodem, dopiero po stuknięciu, podpowiedź:
 * jak doliczyć do 60 przez pełną dziesiątkę (49 → +1 → 50 → +10 → 60).
 *
 * Bez punktów i zapisu wyników — to ćwiczenie do kręcenia i mówienia na głos.
 */

import { useCallback, useState } from "react";
import { ClockFace } from "@/components/akademia/ClockFace";
import { NumberWheel } from "@/components/akademia/NumberWheel";
import { Card, PageHeader, ParentTip } from "@/components/akademia/ui";
import { playText, unlockAudio } from "@/lib/akademia/audio";
import { sayTime, sayTimePl } from "@/lib/akademia/curriculum/clockGuide";
import { MINUTES_FROM, MINUTES_TO, hintSteps, minutesLeft } from "@/lib/akademia/curriculum/minutesTo";
import { numberToWords } from "@/lib/akademia/curriculum/numbers";

/** „minuta / minuty / minut” — po polsku do liczby. */
function minutesPl(count: number): string {
  if (count === 1) return "minuta";
  const last = count % 10;
  const lastTwo = count % 100;
  return last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14) ? "minuty" : "minut";
}

/** Zegar z zaznaczonym kawałkiem, którego brakuje do pełnej godziny (od wskazówki do 12). */
function ClockWithGap({ hour, minute, size }: { hour: number; minute: number; size: number }) {
  const r = 84;
  const angle = (minute * 6 * Math.PI) / 180;
  const x = 100 + r * Math.sin(angle);
  const y = 100 - r * Math.cos(angle);
  const large = 360 - minute * 6 > 180 ? 1 : 0;
  const round = (v: number) => Math.round(v * 100) / 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <ClockFace hour={hour} minute={minute} size={size} />
      <svg viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        <path
          d={`M100,100 L${round(x)},${round(y)} A${r},${r} 0 ${large} 1 100,${100 - r} Z`}
          className="fill-hero-lime/25 stroke-hero-lime"
          strokeWidth={2}
        />
      </svg>
    </div>
  );
}

export default function MinutesToHourPage() {
  const [minute, setMinute] = useState(49);
  const [hour, setHour] = useState(3);
  const [hint, setHint] = useState(false);
  const left = minutesLeft(minute);
  const said = sayTime(hour, minute);
  const steps = hintSteps(minute);
  const onWheel = useCallback((value: number) => setMinute(value), []);

  const say = () => {
    unlockAudio();
    void playText(said);
  };

  const roundStep = left % 5 === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Ile do pełnej godziny?" subtitle="⏱️ Matematyka · minuty „to” na zegarze" back="/matematyka/" />

      <Card className="flex flex-col items-center gap-6 sm:flex-row sm:items-start sm:justify-center">
        <div className="flex flex-col items-center gap-1">
          <p className="text-xs font-bold tracking-wide text-paper/60 uppercase">Minuty</p>
          <NumberWheel min={MINUTES_FROM} max={MINUTES_TO} initial={49} onChange={onWheel} label="Minuty na zegarze" />
        </div>

        <div className="flex w-full max-w-md flex-col items-center gap-4 text-center sm:items-start sm:text-left">
          <div>
            <p className="text-sm text-paper/70">Do pełnej godziny zostaje:</p>
            <p className="font-black tabular-nums" aria-live="polite">
              <span className="text-7xl text-hero-gold">{left}</span>{" "}
              <span className="text-2xl text-paper/80">{minutesPl(left)}</span>
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-paper/85">
              60 − {minute} = <span className="text-hero-gold">{left}</span>
            </p>
            <p className="font-reading text-lg text-hero-cyan">
              {left} = {numberToWords(left)}
            </p>
          </div>

          <div className="flex items-center gap-4">
            <ClockWithGap hour={hour} minute={minute} size={150} />
            <div className="flex flex-col items-center gap-2">
              <p className="text-3xl font-black tabular-nums">
                {hour}:{minute}
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setHour((h) => (h === 1 ? 12 : h - 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-xl font-black active:translate-y-0.5"
                  aria-label="Godzina wcześniej"
                >
                  ◀
                </button>
                <span className="min-w-14 text-center text-xs text-paper/70">godzina</span>
                <button
                  type="button"
                  onClick={() => setHour((h) => (h === 12 ? 1 : h + 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-xl font-black active:translate-y-0.5"
                  aria-label="Godzina później"
                >
                  ▶
                </button>
              </div>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2">
            <p className="text-sm font-bold text-paper/75">🗣️ Powiedz po angielsku:</p>
            <button
              type="button"
              onClick={say}
              className="flex min-h-16 w-full items-center gap-3 rounded-blob bg-hero-gold px-6 py-4 text-left text-2xl font-bold text-night shadow-[0_6px_0_#c99a1f] transition active:translate-y-1 active:shadow-none sm:text-3xl"
            >
              <span aria-hidden>🔊</span>
              <span className="font-reading">{said}</span>
            </button>
            <p className="text-sm text-paper/65">
              🇵🇱 {sayTimePl(hour, minute)} ·{" "}
              {left === 15
                ? "kwadrans: „quarter to”, bez „minutes”."
                : roundStep
                  ? "pełne 5 minut: bez słowa „minutes”."
                  : "inne minuty: ze słowem „minutes”."}
            </p>
          </div>
        </div>
      </Card>

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => setHint((open) => !open)}
          aria-expanded={hint}
          className="min-h-12 rounded-full bg-white/10 px-6 text-lg font-bold transition active:translate-y-0.5"
        >
          {hint ? "Schowaj podpowiedź" : "💡 Podpowiedź: jak doliczyć do 60"}
        </button>
        {hint && (
          <Card className="animate-pop-in flex w-full max-w-2xl flex-col items-center gap-4 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2 text-2xl font-black tabular-nums">
              <span className="rounded-2xl bg-white/15 px-4 py-2">{minute}</span>
              {steps.map((s) => (
                <span key={s.to} className="flex items-center gap-2">
                  <span className="text-lg text-hero-lime">→ +{s.add} →</span>
                  <span className={`rounded-2xl px-4 py-2 ${s.to === 60 ? "bg-hero-gold text-night" : "bg-white/15"}`}>
                    {s.to}
                  </span>
                </span>
              ))}
            </div>
            <ul className="flex flex-col gap-1 text-base text-paper/85">
              {steps.map((s) => (
                <li key={s.to}>
                  {s.to === 60 && s.from % 10 === 0 && steps.length > 1
                    ? `Od ${s.from} do 60 dziesiątkami: +${s.add}.`
                    : s.to === 60
                      ? `Od ${s.from} do 60: +${s.add}.`
                      : `Najpierw do pełnej dziesiątki: ${s.from} → ${s.to}, czyli +${s.add}.`}
                </li>
              ))}
            </ul>
            <p className="text-xl font-black">
              {steps.length > 1 ? `${steps.map((s) => s.add).join(" + ")} = ` : ""}
              <span className="text-hero-gold">{left}</span> → <span className="font-reading">{said}</span>
            </p>
          </Card>
        )}
      </div>

      <ParentTip title="Jak ćwiczyć (dla rodzica)">
        <p>
          Po angielsku po połowie godziny mówi się, ile minut ZOSTAŁO do następnej pełnej godziny: 3:49 to „eleven
          minutes to four”. Przy pełnych pięciu minutach bez słowa „minutes” („twenty to four”), przy kwadransie
          „quarter to four”. Niech dziecko kręci kółkiem i mówi na głos, a potem dopiero słucha nagrania. Liczenie w
          pamięci najłatwiej przez pełną dziesiątkę: 47 → 50 to 3, do 60 jeszcze 10, razem 13.
        </p>
      </ParentTip>
    </div>
  );
}
