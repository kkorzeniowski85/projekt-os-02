"use client";

import { CalcRangePicker } from "@/components/akademia/CalcRangePicker";
import { SessionRunner } from "@/components/akademia/session/SessionRunner";
import { CLOCK_TOPIC_ID, getMathsTopic } from "@/lib/akademia/curriculum/maths";
import { useProgress } from "@/lib/akademia/progress/store";
import { recentlyCorrect } from "@/lib/akademia/session/exercise";
import { readSettings } from "@/lib/settings";

/** Temat szukany po id po stronie klienta — funkcji `build` nie da się przekazać z serwera. */
export function MathsSession({ topicId }: { topicId: string }) {
  const topic = getMathsTopic(topicId)!;
  const { state } = useProgress();
  return (
    <SessionRunner
      module="maths"
      unitId={topic.id}
      kind="lesson"
      title={topic.titlePl}
      emoji={topic.emoji}
      goalPl={topic.goalPl}
      parentIntroPl={topic.parentIntroPl}
      startNotePl="Każde zdanie da się odsłuchać — czytanie po angielsku nie jest tu warunkiem."
      exitHref={topic.id === CLOCK_TOPIC_ID ? "/matematyka/zegar/" : "/matematyka/"}
      exitLabel={topic.id === CLOCK_TOPIC_ID ? "Zegar" : "Inne tematy"}
      introExtra={topic.rangePicker ? <CalcRangePicker /> : undefined}
      // Zakres i ostatnie odpowiedzi czytane przy KAŻDYM starcie (także
      // „Jeszcze raz”): zmiana zakresu działa od razu, a zadania dobrze
      // zrobione przed chwilą ustępują innym (prośba rodzica 2026-12-31).
      build={() =>
        topic.build({
          calcRange: readSettings().calcRange,
          recent: recentlyCorrect(state.attempts.filter((attempt) => attempt.module === "maths"), topic.id),
        })
      }
    />
  );
}
