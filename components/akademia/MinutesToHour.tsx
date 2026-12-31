"use client";

/**
 * ⏱️ Minutes to the hour — zakładka ściągi zegara (app/matematyka/zegar).
 * Prośby rodzica (2026-12-31):
 *  - dziecko kręci pionowym kółkiem minut 31–59, a obok od razu widzi, ile
 *    zostaje do pełnej godziny (60 − minuty) i jak to powiedzieć po angielsku
 *    („eleven minutes to four” — nagranie ze ściągi zegara, clockGuide.ts);
 *  - podpowiedź dopiero po stuknięciu: doliczanie przez pełną dziesiątkę
 *    (49 → +1 → 50 → +10 → 60);
 *  - ekran PO ANGIELSKU, w poziomie (kółko | wynik | zegar) i z jak najmniejszą
 *    liczbą elementów — „żeby mniej się działo”;
 *  - całość mieści się na tablecie bez przewijania, także z podpowiedzią:
 *    podpowiedź otwiera się W MIEJSCU przycisku „Hint” (stałe miejsce w środkowej
 *    kolumnie), więc karta nie rośnie i nic nie skacze;
 *  - miejsce: w dziale z zegarem, który można samemu ustawiać (zakładka).
 *
 * Bez punktów i zapisu wyników — do kręcenia i mówienia na głos.
 */

import { useState } from "react";
import { ClockFace } from "@/components/akademia/ClockFace";
import { NumberWheel } from "@/components/akademia/NumberWheel";
import { Card } from "@/components/akademia/ui";
import { playText, unlockAudio } from "@/lib/akademia/audio";
import { sayTime } from "@/lib/akademia/curriculum/clockGuide";
import { numberToWords } from "@/lib/akademia/curriculum/numbers";
import { MINUTES_FROM, MINUTES_TO, hintSteps, minutesLeft } from "@/lib/akademia/curriculum/minutesTo";

/** Zegar z zaznaczonym kawałkiem, którego brakuje do pełnej godziny (od wskazówki do 12). */
function ClockWithGap({ hour, minute, size }: { hour: number; minute: number; size: number }) {
  const r = 84;
  const angle = (minute * 6 * Math.PI) / 180;
  const round = (v: number) => Math.round(v * 100) / 100;
  const x = round(100 + r * Math.sin(angle));
  const y = round(100 - r * Math.cos(angle));
  const large = 360 - minute * 6 > 180 ? 1 : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <ClockFace hour={hour} minute={minute} size={size} />
      <svg viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        <path
          d={`M100,100 L${x},${y} A${r},${r} 0 ${large} 1 100,${100 - r} Z`}
          className="fill-hero-lime/25 stroke-hero-lime"
          strokeWidth={2}
        />
      </svg>
    </div>
  );
}

/** Doliczanie przez pełną dziesiątkę: 49 → +1 → 50 → +10 → 60, czyli 1 + 10 = 11. */
function Hint({ minute }: { minute: number }) {
  const steps = hintSteps(minute);
  const box = "rounded-xl px-3 py-1";
  return (
    <>
      <span className="flex items-center justify-center gap-1.5 text-2xl font-black tabular-nums">
        <span className={`bg-white/15 ${box}`}>{minute}</span>
        {steps.map((step) => (
          <span key={step.to} className="flex items-center gap-1.5">
            <span className="text-base whitespace-nowrap text-hero-lime">+{step.add} →</span>
            <span className={`${box} ${step.to === 60 ? "bg-hero-gold text-night" : "bg-white/15"}`}>{step.to}</span>
          </span>
        ))}
      </span>
      <span className="text-xl font-black tabular-nums">
        {steps.length > 1 ? `${steps.map((step) => step.add).join(" + ")} = ` : ""}
        <span className="text-hero-gold">{minutesLeft(minute)}</span>
      </span>
    </>
  );
}

/** Minuta na start — przykład z prośby rodzica: 49, zostaje 11. */
const START_MINUTE = 49;

const roundButton =
  "flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-xl font-black active:translate-y-0.5";

export function MinutesToHour() {
  const [minute, setMinute] = useState(START_MINUTE);
  const [hour, setHour] = useState(3);
  const [hint, setHint] = useState(false);
  const left = minutesLeft(minute);
  const said = sayTime(hour, minute);

  const say = () => {
    unlockAudio();
    void playText(said);
  };

  return (
    <Card className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:justify-around sm:gap-4 sm:p-4">
      <NumberWheel min={MINUTES_FROM} max={MINUTES_TO} initial={START_MINUTE} onChange={setMinute} label="Minutes" />

      <div className="flex min-w-0 flex-col items-center gap-3 text-center">
        <p className="font-black tabular-nums" aria-live="polite">
          <span className="block text-8xl leading-none text-hero-gold">{left}</span>
          {/* Te same słowa co w zdaniu niżej; „to go” (= zostało) myliło się z „to” przed godziną. */}
          <span className="text-2xl text-paper/80">
            {left === 1 ? "minute" : "minutes"} to {numberToWords((hour % 12) + 1)}
          </span>
        </p>
        <button
          type="button"
          onClick={say}
          className="flex min-h-16 items-center gap-3 rounded-blob bg-hero-gold px-6 py-3 text-2xl font-bold text-night shadow-[0_6px_0_#c99a1f] transition active:translate-y-1 active:shadow-none lg:text-3xl"
        >
          <span aria-hidden>🔊</span>
          <span className="font-reading">{said}</span>
        </button>
        {/* Podpowiedź zamiast przycisku, w tym samym miejscu: stuknięcie ją chowa. */}
        <div className="flex min-h-24 items-center">
          <button
            type="button"
            onClick={() => setHint((open) => !open)}
            aria-expanded={hint}
            className={`transition active:translate-y-0.5 ${
              hint
                ? "animate-pop-in flex flex-col items-center gap-1 rounded-2xl bg-white/5 px-3 py-2"
                : "min-h-12 rounded-full bg-white/10 px-6 text-lg font-bold"
            }`}
          >
            {hint ? <Hint minute={minute} /> : "💡 Hint"}
          </button>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        <ClockWithGap hour={hour} minute={minute} size={170} />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHour((h) => (h === 1 ? 12 : h - 1))}
            className={roundButton}
            aria-label="One hour back"
          >
            ◀
          </button>
          <span className="min-w-20 text-center text-3xl font-black tabular-nums">
            {hour}:{minute}
          </span>
          <button
            type="button"
            onClick={() => setHour((h) => (h === 12 ? 1 : h + 1))}
            className={roundButton}
            aria-label="One hour on"
          >
            ▶
          </button>
        </div>
      </div>
    </Card>
  );
}
