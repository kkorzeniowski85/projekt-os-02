"use client";

/**
 * Tryb rodzica — zgodnie z briefem główne miejsce pracy na komputerze.
 *
 * Jedna bramka (przytrzymanie 3 s, klucz dawnej Ligi Dźwięków) i cztery
 * zakładki: panele obu działów (wydzielone bez zmian logiki z paneli dawnych
 * aplikacji), wspólna synchronizacja z kopiami zapasowymi i jeden raport dla
 * Claude z obu działów.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { ParentGate } from "@/components/ParentGate";
import { AkademiaPanel } from "@/components/rodzic/AkademiaPanel";
import { LearningLogPanel } from "@/components/rodzic/LearningLogPanel";
import { LigaPanel } from "@/components/rodzic/LigaPanel";
import { ReportPanel } from "@/components/rodzic/ReportPanel";
import { SyncPanel } from "@/components/rodzic/SyncPanel";
import { useProgress as useAkademiaProgress } from "@/lib/akademia/progress/store";
import { useProgress } from "@/lib/progress/store";
import { TEST_MODE } from "@/lib/testMode";

const TABS = [
  { id: "dziennik", label: "📒 Dziennik" },
  { id: "dzwieki", label: "🔤 Dźwięki" },
  { id: "akademia", label: "🎓 Akademia" },
  { id: "synchronizacja", label: "🔄 Synchronizacja i kopie" },
  { id: "raport", label: "📋 Raport dla Claude" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/**
 * Wersja testowa Ligi (lib/testMode.ts) — ten sam kod, osobne dane „beta.*",
 * bez synchronizacji. Rodzic klika tam do woli, a statystyki dziecka zostają
 * nietknięte. Zwykły <a>, nie <Link>: to inna aplikacja (inny basePath).
 */
const TEST_VERSION_URL = "/projekt-os-05/";

/** Ostatnia zakładka do zamknięcia karty — powrót z „Otwórz sesję" nie gubi miejsca. */
const TAB_KEY = "phonics.parent-tab.v1";

export default function ParentPage() {
  return (
    <ParentGate>
      <ParentPanel />
    </ParentGate>
  );
}

function ParentPanel() {
  const { ready: ligaReady } = useProgress();
  const { ready: akademiaReady } = useAkademiaProgress();
  // Dziennik na start — rodzic najczęściej zagląda, „co dziś było robione”.
  const [tab, setTab] = useState<TabId>("dziennik");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(TAB_KEY);
      if (TABS.some((candidate) => candidate.id === saved)) setTab(saved as TabId);
    } catch {
      // Brak sessionStorage — zawsze pierwsza zakładka.
    }
  }, []);

  function choose(next: TabId) {
    setTab(next);
    try {
      sessionStorage.setItem(TAB_KEY, next);
    } catch {
      // jw.
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-black">Tryb rodzica</h1>
        <div className="flex flex-wrap gap-2">
          {!TEST_MODE && (
            <a
              href={TEST_VERSION_URL}
              target="_blank"
              rel="noopener"
              title="Otwiera wersję testową: te same ćwiczenia, ale nic nie liczy się do statystyk dziecka"
              className="flex min-h-11 items-center rounded-full bg-hero-cyan/20 px-4 text-sm font-bold text-hero-cyan"
            >
              🧪 Wypróbuj bez liczenia
            </a>
          )}
          <Link href="/" className="flex min-h-11 items-center rounded-full bg-white/10 px-4 text-sm">
            ← Do aplikacji
          </Link>
        </div>
      </header>

      {!(ligaReady && akademiaReady) && <p className="text-paper/60">Wczytywanie danych…</p>}

      <nav role="tablist" aria-label="Działy panelu rodzica" className="flex flex-wrap gap-2">
        {TABS.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            role="tab"
            aria-selected={tab === candidate.id}
            onClick={() => choose(candidate.id)}
            className={`min-h-12 rounded-full px-5 text-sm font-bold transition ${
              tab === candidate.id ? "bg-hero-gold text-night" : "bg-white/10 text-paper hover:bg-white/15"
            }`}
          >
            {candidate.label}
          </button>
        ))}
      </nav>

      <div role="tabpanel">
        {tab === "dziennik" && <LearningLogPanel />}
        {tab === "dzwieki" && <LigaPanel />}
        {tab === "akademia" && <AkademiaPanel />}
        {tab === "synchronizacja" && <SyncPanel />}
        {tab === "raport" && <ReportPanel />}
      </div>
    </div>
  );
}
