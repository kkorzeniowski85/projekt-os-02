/**
 * Lista wszystkich stron aplikacji do pracy bez internetu — uruchamia się sama
 * po buildzie (`postbuild` w package.json, więc `npm run build` w deploy.yml
 * też ją wywołuje).
 *
 * Zapisuje out/offline.json: { build, pages: ["/", "/rozmowa/", …] }. Service
 * worker (public/sw.js, „Wszystko offline”) pobiera na urządzenie każdą z tych
 * stron razem z jej plikami JS/CSS, a nagrania bierze z deploy.json. Dzięki
 * temu każda lekcja otwiera się bez internetu, nie tylko te już odwiedzone.
 *
 * Musi być PO buildzie: dopiero wtedy wiadomo, jakie strony powstały (lekcje,
 * książeczki, tematy — z generateStaticParams).
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = fileURLToPath(new URL("../out/", import.meta.url));
if (!existsSync(outDir)) {
  console.log("offline-pages: brak katalogu out/ — pomijam");
  process.exit(0);
}

function pages(dir, rel = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name.startsWith("_") || entry.name === "audio") return [];
    if (entry.isDirectory()) return pages(path.join(dir, entry.name), `${rel}${entry.name}/`);
    return entry.name === "index.html" ? [`/${rel}`] : [];
  });
}

const list = pages(outDir)
  .filter((page) => page !== "/404/")
  .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));

let build = "";
try {
  build = JSON.parse(readFileSync(path.join(outDir, "deploy.json"), "utf8")).build ?? "";
} catch {
  // bez manifestu — sama lista stron
}
writeFileSync(path.join(outDir, "offline.json"), JSON.stringify({ build, pages: list }));
console.log(`offline-pages: ${list.length} stron w out/offline.json`);
