"use client";

/**
 * Pionowe kółko z liczbami (jak licznik / wybór godziny w telefonie): kręci się
 * palcem, liczba na środku jest wybrana, a wynik obok zmienia się od razu,
 * już w trakcie kręcenia. Obok strzałki ▲▼ i obsługa klawiatury.
 *
 * Technika: zwykłe przewijanie z przyciąganiem (scroll-snap) — na tablecie
 * działa płynnie, z bezwładnością, bez własnej fizyki.
 */

import { useCallback, useEffect, useRef, useState } from "react";

const ITEM = 64;
/** Trzy liczby naraz: wybrana i sąsiednie — kółko mieści się na tablecie bez przewijania strony. */
const VISIBLE = 3;
const PAD = ((VISIBLE - 1) / 2) * ITEM;

export function NumberWheel({
  min,
  max,
  initial,
  onChange,
  label,
}: {
  min: number;
  max: number;
  initial: number;
  onChange: (value: number) => void;
  /** Opis dla czytnika ekranu, np. „Minuty”. */
  label: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(initial - min);
  const indexRef = useRef(index);
  /** Cel przewijania z przycisku — w jego trakcie przewijanie nie zmienia wartości. */
  const targetRef = useRef<number | null>(null);
  const targetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const count = max - min + 1;

  const choose = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(count - 1, next));
      if (clamped === indexRef.current) return;
      indexRef.current = clamped;
      setIndex(clamped);
      onChange(min + clamped);
    },
    [count, min, onChange],
  );

  /** Przewija tak, żeby wskazana liczba stanęła na środku. */
  const scrollToIndex = useCallback((next: number, smooth = true) => {
    const el = scroller.current;
    if (!el) return;
    targetRef.current = next;
    clearTimeout(targetTimer.current);
    // Zapas: na wolnym urządzeniu płynne przewijanie może nie zdążyć — wtedy
    // przeskakujemy do celu (dawniej liczba wracała do poprzedniej). Gdy dziecko
    // w tym czasie samo zakręciło (takeOver), bierzemy liczbę ze środka.
    targetTimer.current = setTimeout(() => {
      if (targetRef.current !== null) el.scrollTo({ top: targetRef.current * ITEM, behavior: "auto" });
      targetRef.current = null;
      choose(Math.round(el.scrollTop / ITEM));
    }, 700);
    el.scrollTo({ top: next * ITEM, behavior: smooth ? "smooth" : "auto" });
  }, [choose]);

  // Start: liczba początkowa od razu na środku.
  useEffect(() => {
    scrollToIndex(initial - min, false);
    return () => clearTimeout(targetTimer.current);
    // Tylko raz — dalej wartość zmienia kółko.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const at = Math.round(el.scrollTop / ITEM);
    // Przewijanie z przycisku: wartość jest już ustawiona — liczby „po drodze” pomijamy.
    if (targetRef.current !== null) {
      if (at === targetRef.current) targetRef.current = null;
      return;
    }
    choose(at);
  };

  /** Palec albo kółko myszy na liczniku: od teraz liczy się to, co stoi na środku. */
  const takeOver = () => {
    targetRef.current = null;
  };

  const step = (delta: number) => {
    const next = Math.max(0, Math.min(count - 1, indexRef.current + delta));
    choose(next);
    scrollToIndex(next);
  };

  const arrow =
    "flex h-12 w-full items-center justify-center rounded-2xl bg-white/10 text-2xl font-black transition active:translate-y-0.5 disabled:opacity-30";

  return (
    <div className="flex w-32 flex-col items-center gap-2">
      <button type="button" onClick={() => step(-1)} disabled={index === 0} className={arrow} aria-label="O jeden mniej">
        ▲
      </button>
      <div className="relative w-full" style={{ height: ITEM * VISIBLE }}>
        {/* Pasek wyboru na środku. */}
        <div
          className="pointer-events-none absolute inset-x-0 rounded-2xl border-2 border-hero-gold/70 bg-hero-gold/10"
          style={{ top: PAD, height: ITEM }}
          aria-hidden
        />
        <div
          ref={scroller}
          onScroll={onScroll}
          onPointerDown={takeOver}
          onWheel={takeOver}
          tabIndex={0}
          role="spinbutton"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={min + index}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") step(-1);
            else if (event.key === "ArrowDown") step(1);
            else return;
            event.preventDefault();
          }}
          className="no-scrollbar relative h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-hero-cyan"
          style={{
            paddingTop: PAD,
            paddingBottom: PAD,
            maskImage: "linear-gradient(to bottom, transparent, black 25%, black 75%, transparent)",
            WebkitMaskImage: "linear-gradient(to bottom, transparent, black 25%, black 75%, transparent)",
          }}
        >
          {Array.from({ length: count }, (_, i) => {
            const distance = Math.abs(i - index);
            return (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                onClick={() => {
                  choose(i);
                  scrollToIndex(i);
                }}
                className={`flex w-full snap-center items-center justify-center font-black tabular-nums transition-[font-size,opacity] duration-150 ${
                  distance === 0
                    ? "text-5xl text-hero-gold"
                    : distance === 1
                      ? "text-3xl text-paper/70"
                      : "text-2xl text-paper/35"
                }`}
                style={{ height: ITEM }}
                aria-hidden={distance !== 0}
              >
                {min + i}
              </button>
            );
          })}
        </div>
      </div>
      <button
        type="button"
        onClick={() => step(1)}
        disabled={index === count - 1}
        className={arrow}
        aria-label="O jeden więcej"
      >
        ▼
      </button>
    </div>
  );
}
