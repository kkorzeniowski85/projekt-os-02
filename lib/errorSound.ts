/**
 * Śmieszny dźwięk przy błędzie — pierdnięcie zamiast zwykłego „spróbuj jeszcze
 * raz” (prośba rodzica 2026-12-31). Włącza go rodzic: Panel rodzica → Dźwięki
 * → „Dźwięk przy błędzie” (lib/settings.ts → funnyError); domyślnie wyłączony.
 *
 * Bez pliku: próbki liczymy sami, więc działa offline i nic nie trzeba
 * pobierać. Budowa jak w naturze — ciąg nierównych „pyknięć” o niskiej
 * częstotliwości, każde z krótkim rezonansem i odrobiną szumu. Rezonanse leżą
 * powyżej 250 Hz, bo głośnik tabletu niższych tonów nie zagra.
 *
 * Wspólne dla Dźwięków i Akademii: oba moduły audio wołają playFart z
 * playFeedbackTone("try-again"), a lektor czeka na koniec (afterErrorSound) —
 * po błędzie dziecko ma usłyszeć poprawne słowo, nie zagłuszone.
 */

type Variant = {
  seconds: number;
  /** Pyknięcia na sekundę w kolejnych, równych odcinkach czasu. */
  pitch: number[];
  /** Nierówność odstępów i siły pyknięć, 0–1. */
  jitter: number;
  /** Rezonanse [Hz] — im wyżej, tym bardziej „piszczy”. */
  formants: [number, number];
  /** Udział szumu, 0–1. */
  air: number;
  /** Cisza w środku [od, do] w sekundach — dwa krótkie zamiast jednego. */
  gap?: [number, number];
};

const VARIANTS: Variant[] = [
  // Krótkie, klasyczne „prrt”.
  { seconds: 0.45, pitch: [95, 120, 90, 62], jitter: 0.22, formants: [310, 720], air: 0.22 },
  // Piskliwe, w górę.
  { seconds: 0.4, pitch: [150, 185, 240, 290], jitter: 0.1, formants: [420, 980], air: 0.14 },
  // Dłuższe, zwalnia aż do pojedynczych pyknięć.
  { seconds: 0.75, pitch: [88, 104, 72, 46, 24], jitter: 0.3, formants: [280, 640], air: 0.28 },
  // Dwa krótkie, jedno po drugim.
  { seconds: 0.6, pitch: [120, 98, 84, 112, 76], jitter: 0.2, formants: [330, 780], air: 0.2, gap: [0.2, 0.3] },
  // Jedno króciutkie „puk”.
  { seconds: 0.24, pitch: [78, 112, 70], jitter: 0.12, formants: [300, 690], air: 0.18 },
  // Balonik: z góry na dół, coraz wolniej.
  { seconds: 0.7, pitch: [230, 190, 140, 95, 58], jitter: 0.14, formants: [380, 860], air: 0.16 },
];

export const FART_VARIANTS = VARIANTS.length;

/** Szczyt dobrany tak, żeby efekt nie był głośniejszy od lektora (RMS ok. −18 dB). */
const PEAK = 0.3;

/** Powtarzalny „los” — rodzic w podglądzie słyszy dokładnie to, co dziecko. */
function randomFrom(seed: number): () => number {
  let state = (seed + 1) * 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Próbki jednej odmiany, wyrównane do tej samej głośności szczytowej. */
export function fartSamples(index: number, rate: number): Float32Array<ArrayBuffer> {
  const variant = VARIANTS[index % VARIANTS.length];
  const random = randomFrom(index);
  const out = new Float32Array(Math.ceil(variant.seconds * rate));
  const [low, high] = variant.formants;
  const popLength = Math.floor(0.03 * rate);

  const pitchAt = (time: number) => {
    const place = (time / variant.seconds) * (variant.pitch.length - 1);
    const from = Math.min(Math.floor(place), variant.pitch.length - 2);
    return variant.pitch[from] + (variant.pitch[from + 1] - variant.pitch[from]) * (place - from);
  };

  let time = 0.004;
  while (time < variant.seconds - 0.03) {
    const uneven = 1 + variant.jitter * (random() * 2 - 1);
    const silent = variant.gap && time >= variant.gap[0] && time < variant.gap[1];
    if (!silent) {
      const strength = 1 - variant.jitter * random();
      const shift = 1 + 0.06 * (random() * 2 - 1);
      const start = Math.floor(time * rate);
      for (let i = 0; i < popLength && start + i < out.length; i++) {
        const t = i / rate;
        out[start + i] +=
          strength *
          (Math.exp(-t * 190) * Math.sin(2 * Math.PI * low * shift * t) +
            0.55 * Math.exp(-t * 300) * Math.sin(2 * Math.PI * high * shift * t) +
            variant.air * Math.exp(-t * 240) * (random() * 2 - 1));
      }
    }
    time += uneven / pitchAt(time);
  }

  // Lekki filtr (zdejmuje syczenie), nasycenie dla „mięsistości”, łagodny
  // początek i koniec — bez trzasków.
  const smooth = 1 - Math.exp((-2 * Math.PI * 2200) / rate);
  let previous = 0;
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    previous += smooth * (out[i] - previous);
    const edge = Math.min(1, i / (0.006 * rate), (out.length - 1 - i) / (0.04 * rate));
    out[i] = Math.tanh(previous * 1.8) * edge;
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < out.length; i++) out[i] *= PEAK / peak;
  return out;
}

let playing: AudioBufferSourceNode | null = null;
let last = -1;
let busyUntil = 0;

/** Gra jedną z odmian — nigdy dwa razy z rzędu tę samą. */
export function playFart(context: AudioContext): void {
  let index = Math.floor(Math.random() * VARIANTS.length);
  if (index === last) index = (index + 1) % VARIANTS.length;
  last = index;

  const samples = fartSamples(index, context.sampleRate);
  const buffer = context.createBuffer(1, samples.length, context.sampleRate);
  buffer.copyToChannel(samples, 0);
  try {
    playing?.stop();
  } catch {
    // już się skończyło
  }
  playing = context.createBufferSource();
  playing.buffer = buffer;
  playing.connect(context.destination);
  playing.start();
  busyUntil = performance.now() + VARIANTS[index].seconds * 1000 + 100;
}

/**
 * Czekanie, aż śmieszny dźwięk wybrzmi — albo null, gdy nic nie gra (wtedy
 * lektor rusza od razu, jak zawsze).
 */
export function afterErrorSound(): Promise<void> | null {
  const left = busyUntil - (typeof performance === "undefined" ? 0 : performance.now());
  return left > 0 ? new Promise((resolve) => setTimeout(resolve, left)) : null;
}
