/**
 * Raport tygodniowy dla cotygodniowej sesji Claude (zadanie zaplanowane
 * „Liga — tygodniowy przegląd”, 2026-12-16): jeden tekst z tego, co aplikacja
 * już liczy — tydzień w skrócie, dziennik nauki z błędami i użytkowaniem,
 * słowa uciekające, mówienie, raporty obu działów.
 *
 * Wejście: stany pobrane ze skrzynek rodziny (scripts/rodzic/postep-tygodnia.mjs).
 * Niczego nie zapisuje i nie łączy się z siecią.
 */

import { buildMarkdownReport as akademiaReport } from "@/lib/akademia/progress/report";
import type { ProgressState as AkademiaState } from "@/lib/akademia/progress/types";
import { buildLearningLog, learningLogText, logSummary, usageLine } from "@/lib/learningLog";
import { buildMarkdownReport as ligaReport } from "@/lib/progress/report";
import { reviewKeyParts, slippingItems } from "@/lib/progress/review";
import { speakingStats } from "@/lib/progress/rules";
import type { ProgressState } from "@/lib/progress/types";
import type { UsageVisit } from "@/lib/usage";
import { weekReport } from "@/lib/week";

export function buildWeeklyReport(
  liga: ProgressState,
  akademia: AkademiaState,
  visits: UsageVisit[],
  now = Date.now(),
): string {
  const week = weekReport(liga, akademia, now);
  const log7 = buildLearningLog(liga, akademia, 7, now, visits);
  const log30 = buildLearningLog(liga, akademia, 30, now, visits);
  const s7 = logSummary(log7);
  const s30 = logSummary(log30);
  const slipping = slippingItems(liga, now);
  const speaking = speakingStats(liga, now);

  const lines: string[] = [
    `# Liga — tygodniowy przegląd (${new Date(now).toLocaleDateString("pl-PL")})`,
    "",
    "## W skrócie",
    week.text,
    "",
    `Ostatnie 7 dni: ${s7.sessions} sesji ćwiczeń, dni nauki ${s7.days}/7` +
      (s7.usage.opens ? `; aplikacja: ${usageLine(s7.usage)}` : "; brak danych o użytkowaniu"),
    `Ostatnie 30 dni: ${s30.sessions} sesji ćwiczeń, dni nauki ${s30.days}/30` +
      (s30.usage.opens ? `; aplikacja: ${usageLine(s30.usage)}` : ""),
    "",
    "## Słowa, które uciekają (Dźwięki, FSRS)",
    slipping.length === 0
      ? "Brak."
      : slipping
          .slice(0, 25)
          .map((plan) => {
            const { kind, item } = reviewKeyParts(plan.key);
            return `- ${item} (${kind}) — pomyłek po zapamiętaniu: ${plan.lapses}, dni: ${plan.days}`;
          })
          .join("\n"),
    "",
    "## Mówienie (ocena rodzica)",
    `Ostatnie 4 tygodnie: sam ${speaking.recent.own} z ${speaking.recent.total}; 4 tygodnie wcześniej: ${speaking.previous.own} z ${speaking.previous.total}.`,
    `Zwroty wg poziomu (0 → 2): ${speaking.byLevel.map((list) => list.length).join(" / ")}.`,
    "",
    "## Dziennik ostatnich 7 dni",
    learningLogText(log7, liga.childName || "dziecko"),
    "",
    "---",
    "",
    ligaReport(liga, now),
    "",
    "---",
    "",
    akademiaReport(akademia, now),
  ];
  return lines.join("\n");
}
