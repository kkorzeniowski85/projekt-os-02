"use client";

/**
 * Przyciski poruszania się: wyjście z ekranu, krok wstecz i do przodu. Jeden
 * wygląd w całej aplikacji (prośba rodzica 2026-12-31): gruba czcionka i duże
 * pole dotyku, ale w kolorze tła — mają być widoczne, a nie przyciągać uwagę.
 */

import Link from "next/link";
import type { ReactNode } from "react";

const LOOK =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border-2 border-white/15 bg-night-soft px-4 text-base font-black text-paper/90 transition active:translate-y-0.5";

export function NavButton({
  children,
  href,
  onClick,
  className = "",
  label,
}: {
  children: ReactNode;
  /** Z adresem to link, bez — zwykły przycisk. */
  href?: string;
  onClick?: () => void;
  className?: string;
  /** Dla czytnika ekranu, gdy sam napis nie wystarcza. */
  label?: string;
}) {
  if (href) {
    return (
      <Link href={href} onClick={onClick} aria-label={label} className={`${LOOK} ${className}`}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} className={`${LOOK} ${className}`}>
      {children}
    </button>
  );
}

/**
 * „Cofnij” i „Dalej” w pasku ćwiczenia. Kroku, którego nie da się zrobić, nie
 * widać, ale miejsce zostaje — pasek nie skacze. Na telefonie same strzałki.
 */
export function StepButtons({ onBack, onForward }: { onBack?: () => void; onForward?: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <NavButton onClick={onBack} label="Cofnij do poprzedniego ekranu" className={onBack ? "" : "invisible"}>
        <span aria-hidden>‹</span>
        <span className="hidden sm:inline">Cofnij</span>
      </NavButton>
      <NavButton onClick={onForward} label="Dalej, do następnego ekranu" className={onForward ? "" : "invisible"}>
        <span className="hidden sm:inline">Dalej</span>
        <span aria-hidden>›</span>
      </NavButton>
    </div>
  );
}
