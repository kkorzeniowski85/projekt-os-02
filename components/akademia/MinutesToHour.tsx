"use client";

/**
 * ⏱️ Minutes to the hour — zakładka ściągi zegara (app/matematyka/zegar).
 * Prośby rodzica (2026-12-31):
 *  - dziecko kręci pionowym kółkiem minut 31–59, a obok od razu widzi, ile
 *    zostaje do pełnej godziny (60 − minuty) i jak to powiedzieć po angielsku
 *    („eleven minutes to four” — nagranie ze ściągi zegara, clockGuide.ts);
 *  - podpowiedź dopiero po stuknięciu: doliczanie przez pełną dziesiątkę
 *    (49 → +1 → 50 → +10 → 60);
 *  - kółko minut jest CZĘŚCIĄ godziny: w jednej ramce, jak na wyświetlaczu,
 *    stoi „3 : 49”, a minuty w niej to kółko;
 *  - kółko minut stoi przy PRAWEJ krawędzi — dziecko trzyma tablet i kręci
 *    prawym kciukiem, a ręka niczego nie zasłania. W pionie: zegar | godzina,
 *    wynik pod spodem; w poziomie: wynik | zegar | godzina;
 *  - ekran PO ANGIELSKU i z jak najmniejszą liczbą elementów — „żeby mniej się
 *    działo”;
 *  - zielone = ile zostaje: wycinek na tarczy i duża liczba;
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
function ClockWithGap({ hour, minute }: { hour: number; minute: number }) {
  const r = 84;
  const angle = (minute * 6 * Math.PI) / 180;
  const round = (v: number) => Math.round(v * 100) / 100;
  const x = round(100 + r * Math.sin(angle));
  const y = round(100 - r * Math.cos(angle));
  const large = 360 - minute * 6 > 180 ? 1 : 0;
  return (
    <div className="relative aspect-square w-[min(28rem,calc(100%-11.5rem),max(16rem,calc(100svh-36rem)))] shrink-0 sm:w-[min(28rem,calc(100%-17rem),max(16rem,calc(100svh-36rem)))] landscape:w-[min(26rem,27vw,calc(100svh-11rem))] [&>svg]:h-full [&>svg]:w-full">
      <ClockFace hour={hour} minute={minute} />
      <svg viewBox="0 0 200 200" className="pointer-events-none absolute inset-0" aria-hidden>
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
        <span className="text-hero-lime">{minutesLeft(minute)}</span>
      </span>
    </>
  );
}

/** Minuta na start — przykład z prośby rodzica: 49, zostaje 11. */
const START_MINUTE = 49;

/** Te same strzałki co przy kółku minut (NumberWheel). */
const hourArrow =
  "flex h-12 w-full items-center justify-center rounded-2xl bg-white/10 text-2xl font-black transition active:translate-y-0.5";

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
    <Card className="flex flex-col items-center gap-5 p-4! [@media(max-height:900px)]:gap-3 landscape:flex-row-reverse landscape:justify-between landscape:gap-4">
      <div className="flex w-full items-center justify-between gap-2 landscape:w-auto landscape:shrink-0 landscape:gap-6">
        <ClockWithGap hour={hour} minute={minute} />

        {/* Godzina jak na wyświetlaczu: „3 : 49” w jednej ramce, minuty to kółko. */}
        <div className="relative flex items-center px-2">
          <div
            className="pointer-events-none absolute inset-x-0 top-1/2 h-20 -translate-y-1/2 rounded-2xl border-2 border-hero-gold/70 bg-hero-gold/10"
            aria-hidden
          />
          <div className="relative flex w-14 flex-col items-center gap-2 sm:w-20">
            <button
              type="button"
              onClick={() => setHour((h) => (h === 1 ? 12 : h - 1))}
              className={hourArrow}
              aria-label="One hour back"
            >
              ▲
            </button>
            <span className="flex h-48 items-center text-5xl font-black tabular-nums text-hero-gold sm:text-6xl">{hour}</span>
            <button
              type="button"
              onClick={() => setHour((h) => (h === 12 ? 1 : h + 1))}
              className={hourArrow}
              aria-label="One hour on"
            >
              ▼
            </button>
          </div>
          <span className="relative w-4 pb-2 text-center text-5xl font-black text-hero-gold sm:w-6" aria-hidden>
            :
          </span>
          <NumberWheel
            min={MINUTES_FROM}
            max={MINUTES_TO}
            initial={START_MINUTE}
            onChange={setMinute}
            label="Minutes"
          />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col items-center gap-3 text-center">
        <p className="font-black tabular-nums" aria-live="polite">
          <span className="block text-8xl leading-none text-hero-lime [@media(max-height:900px)]:text-7xl">{left}</span>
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
    </Card>
  );
}
