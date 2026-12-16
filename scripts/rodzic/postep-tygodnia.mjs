/**
 * Postęp dziecka do cotygodniowego przeglądu (zadanie zaplanowane Claude,
 * 2026-12-16). TYLKO ODCZYT: pobiera skrzynki rodziny (Dźwięki, Akademia,
 * użytkowanie) i zapisuje je razem z raportem do katalogu poza repozytorium.
 * Nigdy nic nie wysyła do skrzynek.
 *
 *   npx tsx scripts/rodzic/postep-tygodnia.mjs <katalog-wyjściowy>
 *   npx tsx scripts/rodzic/postep-tygodnia.mjs <katalog-wyjściowy> --lokalnie <katalog z liga.json, akademia.json, uzycie.json>
 *
 * Kod rodziny: %USERPROFILE%\.liga\sync-link.txt — link z panelu rodzica
 * („Synchronizacja i kopie” → „Kopiuj link”) albo sam kod. Plik leży poza
 * repozytorium i poza Dyskiem; skrypt kodu NIGDY nie wypisuje.
 *
 * Wynik: liga.json, akademia.json, uzycie.json, raport.md (lib/weeklyReport.ts).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const mod = (rel) => import(new URL(rel, `file:///${root.replace(/\\/g, "/")}`).href);

const args = process.argv.slice(2);
const outDir = args[0];
if (!outDir) {
  console.log("Użycie: npx tsx scripts/rodzic/postep-tygodnia.mjs <katalog-wyjściowy> [--lokalnie <katalog>]");
  process.exit(1);
}
const localIdx = args.indexOf("--lokalnie");
const localDir = localIdx >= 0 ? args[localIdx + 1] : null;

const { parseProgressFile: parseLiga } = await mod("lib/progress/merge.ts");
const { parseProgressFile: parseAkademia } = await mod("lib/akademia/progress/merge.ts");
const { emptyProgress: emptyLiga } = await mod("lib/progress/types.ts");
const { emptyProgress: emptyAkademia } = await mod("lib/akademia/progress/types.ts");
const { parseVisits, mergeVisits } = await mod("lib/usage.ts");
const { buildWeeklyReport } = await mod("lib/weeklyReport.ts");

const ENDPOINT = "https://textdb.dev/api/data";

/** Treść skrzynki (usługa oddaje ją w kopercie {"value": "..."}). Pusty = brak danych. */
async function readMailbox(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = (await response.text()).trim();
    if (!text) return "";
    try {
      const envelope = JSON.parse(text);
      if (typeof envelope?.value === "string") return envelope.value;
    } catch {
      // nie koperta
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

let ligaText = "";
let akademiaText = "";
let usageText = "";
if (localDir) {
  const read = (name) => (existsSync(path.join(localDir, name)) ? readFileSync(path.join(localDir, name), "utf8") : "");
  ligaText = read("liga.json");
  akademiaText = read("akademia.json");
  usageText = read("uzycie.json");
} else {
  const codeFile = path.join(homedir(), ".liga", "sync-link.txt");
  if (!existsSync(codeFile)) {
    console.log(`BRAK KODU: nie ma pliku ${codeFile} — rodzic musi wkleić tam link z panelu rodzica (Kopiuj link).`);
    process.exit(2);
  }
  const raw = readFileSync(codeFile, "utf8");
  const match = raw.match(/sync=([a-zA-Z0-9-]{16,})/) ?? raw.match(/^\s*([a-zA-Z0-9-]{16,})\s*$/m);
  if (!match) {
    console.log(`ZŁY KOD: w ${codeFile} nie ma linku z „#sync=…” ani samego kodu.`);
    process.exit(2);
  }
  const code = match[1];
  const url = (prefix, suffix = "") => `${ENDPOINT}/${prefix}${encodeURIComponent(code + suffix)}`;
  const results = await Promise.allSettled([
    readMailbox(url("liga-dzwiekow-")),
    readMailbox(url("akademia-ligi-")),
    readMailbox(url("liga-dzwiekow-", "-uzycie")),
  ]);
  const names = ["Dźwięki", "Akademia", "użytkowanie"];
  results.forEach((result, i) => {
    if (result.status === "rejected") console.log(`Nie udało się pobrać: ${names[i]} (${result.reason?.message ?? result.reason})`);
  });
  [ligaText, akademiaText, usageText] = results.map((result) => (result.status === "fulfilled" ? result.value : ""));
}

const liga = (ligaText && parseLiga(ligaText)) || emptyLiga();
const akademia = (akademiaText && parseAkademia(akademiaText)) || emptyAkademia();
let visits = [];
try {
  visits = usageText ? mergeVisits(parseVisits(JSON.parse(usageText))) : [];
} catch {
  visits = [];
}

mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "liga.json"), JSON.stringify(liga));
writeFileSync(path.join(outDir, "akademia.json"), JSON.stringify(akademia));
writeFileSync(path.join(outDir, "uzycie.json"), JSON.stringify({ version: 1, visits }));
writeFileSync(path.join(outDir, "raport.md"), buildWeeklyReport(liga, akademia, visits));

const last = Math.max(0, ...liga.sessions.map((s) => s.endedTs), ...akademia.sessions.map((s) => s.endedTs));
console.log(
  `OK: Dźwięki ${liga.sessions.length} sesji, Akademia ${akademia.sessions.length} sesji, użytkowanie ${visits.length} wizyt; ` +
    `ostatnia sesja: ${last ? new Date(last).toLocaleString("pl-PL") : "brak"}. Raport: ${path.join(outDir, "raport.md")}`,
);
