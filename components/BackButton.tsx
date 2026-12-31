"use client";

/** Systemowe „wstecz” prowadzi do ekranu nadrzędnego — opis w lib/backNavigation.ts. */

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { screenChanged, watchBack } from "@/lib/backNavigation";

export function BackButton() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => watchBack(router.replace), [router]);
  useEffect(() => screenChanged(), [pathname]);
  return null;
}
