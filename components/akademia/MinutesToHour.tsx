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
  const steps = hintSteps(minute);

  const say = () => {
    unlockAudio();
    void playText(said);
  };

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:justify-around">
        <NumberWheel min={MINUTES_FROM} max={MINUTES_TO} initial={START_MINUTE} onChange={setMinute} label="Minutes" />

        <div className="flex flex-col items-center gap-4 text-center">
          <p className="font-black tabular-nums" aria-live="polite">
            <span className="block text-8xl leading-none text-hero-gold">{left}</span>
            <span className="text-xl text-paper/80">{left === 1 ? "minute" : "minutes"} to go</span>
          </p>
          <button
            type="button"
            onClick={say}
            className="flex min-h-16 items-center gap-3 rounded-blob bg-hero-gold px-6 py-4 text-2xl font-bold text-night shadow-[0_6px_0_#c99a1f] transition active:translate-y-1 active:shadow-none sm:text-3xl"
          >
            <span aria-hidden>🔊</span>
            <span className="font-reading">{said}</span>
          </button>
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

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => setHint((open) => !open)}
          aria-expanded={hint}
          className="min-h-12 rounded-full bg-white/10 px-6 text-lg font-bold transition active:translate-y-0.5"
        >
          {hint ? "Hide hint" : "💡 Hint"}
        </button>
        {hint && (
          <Card className="animate-pop-in flex flex-col items-center gap-3 text-center">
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
            <p className="text-2xl font-black tabular-nums">
              {steps.length > 1 ? `${steps.map((s) => s.add).join(" + ")} = ` : ""}
              <span className="text-hero-gold">{left}</span>
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
