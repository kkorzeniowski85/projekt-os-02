"use client";

/**
 * Pilnuje, żeby ekran nie gasł na ekranach dziecka (lib/keepAwake.ts). Niczego
 * nie rysuje. W panelu rodzica obowiązuje zwykłe wygaszanie.
 */

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { startKeepAwake } from "@/lib/keepAwake";

export function KeepAwake() {
  const parentPanel = usePathname()?.startsWith("/rodzic") ?? false;
  useEffect(() => (parentPanel ? undefined : startKeepAwake()), [parentPanel]);
  return null;
}
