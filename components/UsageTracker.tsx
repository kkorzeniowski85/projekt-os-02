"use client";

/**
 * Licznik użytkowania (lib/usage.ts) — w layoucie, na każdej stronie. Niczego
 * nie rysuje. Gdy aplikacja znika z ekranu, wysyła użytkowanie do skrzynki
 * rodziny (jeśli synchronizacja jest włączona), żeby rodzic widział je od razu.
 */

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { startUsageTracker } from "@/lib/usage";
import { detectDeviceRole } from "@/lib/useDeviceRole";

export function UsageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    const tracker = startUsageTracker(detectDeviceRole, () => {
      void import("@/lib/usageSync")
        .then(({ syncUsage }) => syncUsage(undefined, true))
        .catch(() => {
          // Bez sieci albo bez synchronizacji — dojdzie przy następnym obiegu.
        });
    });
    tracker.setPath(window.location.pathname);
    return () => tracker.stop();
  }, []);

  // Zmiana ekranu: czas do tej chwili idzie na poprzedni ekran. Licznik już
  // działa (efekt wyżej rusza pierwszy), więc to zwraca ten sam licznik.
  useEffect(() => {
    if (pathname) startUsageTracker(detectDeviceRole).setPath(pathname);
  }, [pathname]);

  return null;
}
