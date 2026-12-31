/**
 * Śmieszny dźwięk przy błędzie — pierdnięcie zamiast zwykłego „spróbuj jeszcze
 * raz” (prośba rodzica 2026-12-31). Włącza go rodzic: Panel rodzica → Dźwięki
 * → „Dźwięk przy błędzie” (lib/settings.ts → funnyError); domyślnie wyłączony.
 *
 * Nagrania własne rodzica: public/audio/fart/1.mp3 … 4.mp3 (docs/audio.md).
 * Pobierają się do pracy bez internetu razem z resztą nagrań.
 *
 * Wspólne dla Dźwięków i Akademii: oba moduły audio wołają playFart z
 * playFeedbackTone("try-again"), a lektor czeka na koniec (afterErrorSound) —
 * po błędzie dziecko ma usłyszeć poprawne słowo, nie zagłuszone.
 */

import { readSettings } from "./settings";

const CLIP_BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/audio/fart`;
/** Ile jest plików. Nowe nagranie: dołóż kolejny numer i zwiększ. */
const CLIPS = 4;
/** Tyle czekamy na plik; później — zwykły sygnał, żeby błąd nie minął w ciszy. */
const LOAD_TIMEOUT_MS = 600;

const loaded = new Map<number, Promise<AudioBuffer>>();
let playing: AudioBufferSourceNode | null = null;
let last = 0;
let turns = 0;
let busy: Promise<void> | null = null;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function load(clip: number): Promise<AudioBuffer> {
  let buffer = loaded.get(clip);
  if (!buffer) {
    buffer = fetch(`${CLIP_BASE}/${clip}.mp3`).then(async (response) => {
      if (!response.ok) throw new Error(`fart/${clip}.mp3: ${response.status}`);
      // Kontekst „offline” dekoduje od razu, bez czekania na pierwsze stuknięcie.
      return new OfflineAudioContext(1, 1, 48_000).decodeAudioData(await response.arrayBuffer());
    });
    loaded.set(clip, buffer);
    // Nieudane pobranie nie zostaje w pamięci — następnym razem próbujemy znowu.
    buffer.catch(() => loaded.delete(clip));
  }
  return buffer;
}

/**
 * Wczytuje wszystkie nagrania z góry (ok. 85 kB) — inaczej pierwszy błąd czekałby
 * na plik. Przy starcie aplikacji i zaraz po włączeniu przełącznika.
 */
export function prepareFarts(): void {
  for (let clip = 1; clip <= CLIPS; clip++) load(clip).catch(() => {});
}

if (typeof window !== "undefined" && readSettings().funnyError) prepareFarts();

async function play(context: AudioContext, clip: number, fallback: () => void): Promise<void> {
  const turn = ++turns;
  const buffer = await Promise.race([
    load(clip).catch(() => null),
    wait(LOAD_TIMEOUT_MS).then(() => null),
  ]);
  // W czasie wczytywania przyszedł następny błąd — gra już tylko tamten.
  if (turn !== turns) return;
  if (!buffer) {
    fallback();
    return;
  }
  try {
    playing?.stop();
  } catch {
    // już się skończyło
  }
  playing = context.createBufferSource();
  playing.buffer = buffer;
  playing.connect(context.destination);
  playing.start();
  await wait(buffer.duration * 1000 + 100);
}

/**
 * Gra losowe nagranie — nigdy dwa razy z rzędu to samo. Gdy pliku nie da się
 * wczytać, woła `fallback` (zwykły sygnał błędu).
 */
export function playFart(context: AudioContext, fallback: () => void): void {
  let clip = 1 + Math.floor(Math.random() * CLIPS);
  if (clip === last) clip = (clip % CLIPS) + 1;
  last = clip;

  const current = play(context, clip, fallback).finally(() => {
    if (busy === current) busy = null;
  });
  busy = current;
}

/**
 * Czekanie, aż śmieszny dźwięk wybrzmi — albo null, gdy nic nie gra (wtedy
 * lektor rusza od razu, jak zawsze).
 */
export function afterErrorSound(): Promise<void> | null {
  return busy;
}
