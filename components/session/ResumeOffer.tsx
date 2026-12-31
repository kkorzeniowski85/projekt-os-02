"use client";

/** „Wróć do przerwanego” na ekranie startu ćwiczenia (lib/session/resume.ts). */

import { BigButton } from "@/components/ui";
import type { Resume } from "@/lib/session/resume";

export function ResumeOffer({
  saved,
  onResume,
  unit = "Zadanie",
}: {
  saved: Resume<unknown> | null;
  onResume: () => void;
  /** Co liczymy: „Zadanie”, „Pytanie”, „Strona”, „Słowo”. */
  unit?: string;
}) {
  if (!saved) return null;
  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-2">
      <BigButton tone="yes" onClick={onResume} full>
        ▶ Wróć do przerwanego
      </BigButton>
      <p className="text-paper/75">
        {unit} {saved.step + 1} z {saved.total}. Od nowa zaczniesz przyciskiem niżej.
      </p>
    </div>
  );
}
