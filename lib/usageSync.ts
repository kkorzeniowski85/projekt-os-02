"use client";

/**
 * Synchronizacja użytkowania aplikacji (lib/usage.ts) — osobna szuflada
 * „-uzycie” pod tym samym kodem rodziny co postęp (lib/progress/sync.ts).
 *
 * Osobno, bo użytkowanie zmienia się co kilka sekund, a postęp tylko po
 * sesji — wspólny dokument przesyłałby wtedy cały postęp przy każdym ruchu.
 *
 * Każde urządzenie: pobierz → scal (suma wizyt po id, lib/usage.ts:
 * mergeVisits) → zapisz u siebie → wyślij, gdy ma coś, czego skrzynka nie ma.
 * Jak przy postępie: źródłem prawdy jest urządzenie, skrzynka to transport;
 * zgubiony zapis wraca przy następnym obiegu.
 *
 * Wersja testowa nic nie wysyła (strażnik w timeoutFetch).
 */

import { loadSyncCode, mailboxUrl, readMailbox, writeMailbox } from "@/lib/progress/sync";
import { USAGE_CHANGED, flushUsage, loadUsage, mergeVisits, parseVisits, saveUsage, type UsageVisit } from "./usage";

const SUFIKS = "-uzycie";
/** Limit usługi to ok. 1 MB — zostawiamy zapas. */
const LIMIT_BAJTOW = 700_000;
/** Drobna zmiana bieżącej wizyty nie wymaga wysyłki — dojdzie przy następnej. */
const WARTO_WYSLAC_MS = 30_000;
/**
 * Bieżąca wizyta zmienia się stale, więc samo jej odświeżenie wysyłamy najwyżej
 * co tyle (tablet poza domem bywa na internecie z telefonu). Nową wizytę —
 * od razu; przy chowaniu aplikacji (force) — najwyżej co minutę.
 */
const ODSTEP_WYSYLKI_MS = 10 * 60_000;
const ODSTEP_WYSYLKI_FORCE_MS = 60_000;
/** Do skrzynki trafia tyle dni — tyle pokazuje najdłuższy okres dziennika. */
const DNI_W_SKRZYNCE = 90;

let wTrakcie: Promise<void> | null = null;
let ostatniaWysylka = 0;

function doWyslania(visits: UsageVisit[]): string {
  const od = Date.now() - DNI_W_SKRZYNCE * 86_400_000;
  let list = visits.filter((visit) => visit.endTs >= od);
  let tresc = JSON.stringify({ version: 1, visits: list });
  // Za dużo — wypadają najstarsze wizyty (u nadawcy zostają).
  while (tresc.length > LIMIT_BAJTOW && list.length > 0) {
    list = list.slice(Math.ceil(list.length * 0.2));
    tresc = JSON.stringify({ version: 1, visits: list });
  }
  return tresc;
}

/** Czy mamy wizytę, której skrzynka nie zna, albo wyraźnie nowszą jej wersję. */
function mamyWiecej(nasze: UsageVisit[], ichne: UsageVisit[]): boolean {
  const tam = new Map(ichne.map((visit) => [visit.id, visit]));
  return nasze.some((visit) => {
    const znana = tam.get(visit.id);
    return !znana || visit.endTs - znana.endTs > WARTO_WYSLAC_MS;
  });
}

/** Czy skrzynka nie zna którejś wizyty (nie tylko starszej wersji bieżącej). */
function nowaWizyta(nasze: UsageVisit[], ichne: UsageVisit[]): boolean {
  const tam = new Set(ichne.map((visit) => visit.id));
  return nasze.some((visit) => !tam.has(visit.id));
}

/**
 * Jeden obieg. Równoległe wywołania czekają na trwający obieg. `force` — przy
 * chowaniu aplikacji: wysyłka bez czekania na ODSTEP_WYSYLKI_MS.
 */
export function syncUsage(code: string | null = loadSyncCode(), force = false): Promise<void> {
  if (!code) return Promise.resolve();
  if (wTrakcie) return wTrakcie;
  wTrakcie = (async () => {
    flushUsage();
    const url = mailboxUrl(code, SUFIKS);
    const odczyt = await readMailbox(url);
    if (!odczyt.ok) return;
    let ichne: UsageVisit[] = [];
    try {
      ichne = odczyt.dane.trim() ? parseVisits(JSON.parse(odczyt.dane)) : [];
    } catch {
      ichne = [];
    }
    const lokalne = loadUsage();
    const scalone = mergeVisits(lokalne, ichne);
    if (mamyWiecej(scalone, lokalne)) {
      saveUsage(scalone);
      window.dispatchEvent(new Event(USAGE_CHANGED));
    }
    // Porównujemy tylko to, co i tak trafia do skrzynki — inaczej starsze wizyty
    // (u nas są, w skrzynce celowo nie) wymuszałyby wysyłkę przy każdym obiegu.
    const od = Date.now() - DNI_W_SKRZYNCE * 86_400_000;
    const okno = scalone.filter((visit) => visit.endTs >= od);
    const odOstatniej = Date.now() - ostatniaWysylka;
    const pora = nowaWizyta(okno, ichne) || odOstatniej > (force ? ODSTEP_WYSYLKI_FORCE_MS : ODSTEP_WYSYLKI_MS);
    if (pora && mamyWiecej(okno, ichne)) {
      const zapis = await writeMailbox(url, doWyslania(okno));
      if (zapis.ok) ostatniaWysylka = Date.now();
    }
  })().finally(() => {
    wTrakcie = null;
  });
  return wTrakcie;
}
