"use client";

/**
 * Silnik sesji toru 2 (słownictwo, zwroty, kolokacje).
 *
 * ZASADA NACZELNA: żadne pytanie nie wymaga czytania po angielsku. Pytaniem
 * jest zawsze nagranie albo polski tekst, a odpowiedzią obrazek, polski opis
 * albo krótkie słowo. Angielski zapis pokazujemy obok — dla dziecka, które już
 * czyta (tor 1) — ale nigdy jako warunek rozwiązania. Bez tego moduł byłby
 * drugim torem czytania, a nie torem słuchania.
 *
 * PIĘĆ ĆWICZEŃ, w kolejności od najłatwiejszego:
 *  1. `meet`        — poznanie słowa (obrazek + nagranie), bez oceny,
 *  2. `vocab`       — które słowo słyszysz (nagranie → obrazek),
 *  3. `phrase`      — kiedy to mówisz (nagranie zwrotu → sytuacja),
 *  4. `command`     — co robisz (nagranie polecenia → czynność),
 *  5. `collocation` — które słowo pasuje (znaczenie → brakujące słowo),
 *  6. `say`         — powiedz to na głos (ocenia rodzic albo nikt).
 *
 * Rozdział `phrase` / `command` jest sednem modułu: zwroty własne dziecko ma
 * umieć powiedzieć (stąd dodatkowo `say`), a polecenia nauczyciela wyłącznie
 * zrozumieć. Dlatego przy poleceniach nie ma ćwiczenia mówionego — uczenie
 * dziecka wypowiadania „Line up, please” byłoby uczeniem roli, której nie
 * będzie grało. Jedyny wyjątek to `order` niżej — i nie po to, by nauczyć roli
 * nauczyciela, tylko by mówienie miało natychmiastowy, widoczny skutek.
 *
 * MÓWIENIE (rozruszanie przy niskiej stawce — patrz Speaking.tsx):
 *  - `warmup` — rozgrzewka: trzy zdania ratunkowe w echu, na start każdej sesji,
 *  - `scene`  — scenka: cała rozmowa do posłuchania, potem „Twoja kolej”,
 *  - `order`  — „Teraz ty rządzisz”: dziecko MÓWI polecenie, rodzic je wykonuje
 *    (odwrócone TPR; tylko z rodzicem),
 *  - `act`    — „Pokaż ruchem!”: dziecko WYKONUJE polecenie albo — gdy temat ma
 *    `situations` — POKAZUJE, co robi w sytuacji („What do you do when you need
 *    help? Show me!”); tylko z rodzicem. Rodzic może ćwiczenia ruchowe
 *    wyłączyć (lib/settings.ts → noMovement).
 *  - `say` ma drabinkę podpowiedzi (echo → z podpowiedzią → sam), liczoną z
 *    historii ocen rodzica (lib/progress/rules.ts → speakingLevel).
 * Aplikacja nigdy nie nagrywa ani nie ocenia mowy dziecka; wszystkie próby
 * mówienia zapisują się jako `say` (correct od rodzica albo null).
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Celebration } from "@/components/Celebration";
import { HeroAvatar } from "@/components/HeroAvatar";
import { bonusOrder, spreadSame } from "@/lib/session/spread";
import { NavButton, StepButtons } from "@/components/nav";
import { InterruptDialog } from "@/components/session/InterruptDialog";
import { ResumeOffer } from "@/components/session/ResumeOffer";
import { useSessionSave, type SavedSession } from "@/components/session/useSessionSave";
import { Echo, SceneScreen, type SpeakingLevel } from "@/components/session/Speaking";
import {
  BigButton,
  Card,
  ParentTip,
  PhraseSpeaker,
  StepDots,
  WordSpeaker,
} from "@/components/ui";
import {
  playFeedbackTone,
  playPhrase,
  playStarDing,
  playVictoryFanfare,
  playWord,
  primeSpeech,
  stopVictoryFanfare,
  unlockAudio,
} from "@/lib/audio";
import { pickScenePhrases } from "@/lib/curriculum/scenes";
import {
  TOPICS,
  type Collocation,
  type Command,
  type Situation,
  type Phrase,
  type Topic,
  type VocabWord,
} from "@/lib/curriculum/vocab";
import {
  phraseNote,
  phraseScene,
  wordExample,
  type ScenkaKwestia,
} from "@/lib/curriculum/vocabParent";
import { getHero } from "@/lib/heroes";
import { speakingLevel } from "@/lib/progress/rules";
import { useProgress, type PendingAttempt, type SessionOutcome } from "@/lib/progress/store";
import type { DeviceRole, SessionMode, TopicStatus } from "@/lib/progress/types";
import { readSettings } from "@/lib/settings";
import { useResume, type Resume } from "@/lib/session/resume";
import { useBusy } from "@/lib/sessionBusy";
import { useDeviceRole } from "@/lib/useDeviceRole";
import { victoryLevel } from "@/lib/victoryMusic";

/** Słowo/zwrot ekranu — to samo nie stoi dwa razy z rzędu (lib/session/spread.ts). */
function screenItem(screen: Screen): string | null {
  switch (screen.kind) {
    case "meet":
    case "vocab":
      return screen.word.en.toLowerCase();
    case "phrase":
    case "say":
    case "scene":
      return screen.phrase.en.toLowerCase();
    case "command":
    case "order":
      return screen.command.en.toLowerCase();
    case "collocation":
      return screen.collocation.en.toLowerCase();
    default:
      return null;
  }
}

type Screen =
  | { kind: "warmup" }
  | { kind: "meet"; word: VocabWord }
  | { kind: "vocab"; word: VocabWord; options: VocabWord[] }
  | { kind: "phrase"; phrase: Phrase; options: Phrase[] }
  | { kind: "scene"; phrase: Phrase; lines: ScenkaKwestia[] }
  | { kind: "command"; command: Command; options: Command[] }
  | { kind: "collocation"; collocation: Collocation; options: string[] }
  | { kind: "say"; phrase: Phrase }
  | { kind: "act"; target: ActTarget }
  | { kind: "order"; command: Command };

/**
 * Co dziecko pokazuje ruchem: polecenie nauczyciela („Line up”) albo sytuację
 * („What do you do when you need help? Show me!”). Dwa źródła, jedno
 * ćwiczenie — patrz ActScreen.
 */
type ActTarget =
  | { kind: "command"; command: Command }
  | { kind: "situation"; situation: Situation };

/** Ekrany, które powtórka (↩) pokazuje w wspólnym układzie „to już było”. */
type ReplayableScreen = Exclude<Screen, { kind: "warmup" | "scene" }>;

/** Fisher-Yates na kopii — wywoływane po kliknięciu startu, nigdy w renderze. */
function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Odpowiedź plus dystraktory. Dystraktory bierzemy najpierw z tego samego
 * tematu (są wtedy sensownie mylące), a gdy temat ma za mało pozycji —
 * dobieramy z pozostałych tematów. Bez tego dobierania temat z dwoma
 * poleceniami dawałby wybór z dwóch, czyli rzut monetą.
 *
 * Odrzucamy po kluczu, nie po tożsamości obiektu: to samo słowo występuje w
 * kilku tematach („water" jest w Ratunku i w Obiedzie), więc pula globalna ma
 * duplikaty — bez tego wybór potrafiłby dostać dwa identyczne przyciski.
 */
function withDistractors<T>(
  answer: T,
  own: readonly T[],
  global: readonly T[],
  total: number,
  key: (item: T) => string,
): T[] {
  const seen = new Set([key(answer)]);
  const picked: T[] = [];

  for (const pool of [shuffled(own), shuffled(global)]) {
    for (const item of pool) {
      if (picked.length >= total - 1) break;
      const itemKey = key(item);
      if (seen.has(itemKey)) continue;
      seen.add(itemKey);
      picked.push(item);
    }
  }

  return shuffled([answer, ...picked]);
}

const ALL_WORDS = TOPICS.flatMap((topic) => topic.words);
const ALL_PHRASES = TOPICS.flatMap((topic) => topic.phrases);
const ALL_COMMANDS = TOPICS.flatMap((topic) => topic.commands);

/**
 * Telefon dostaje krótszą sesję („szybka misja" z briefu) — te same ćwiczenia,
 * mniej powtórzeń. Materiał jest tasowany przy KAŻDYM starcie, więc druga sesja
 * z tego samego tematu przerabia inne słowa i inne zwroty; przy ośmiu słowach i
 * pięciu zwrotach temat wystarcza na kilka różnych sesji.
 */
function buildScreens(
  topic: Topic,
  role: DeviceRole,
  mode: SessionMode,
  levelOf: (phraseEn: string) => SpeakingLevel,
  review = false,
): Screen[] {
  const short = role === "phone";
  const ile = (pelne: number, krotkie: number) => (short ? krotkie : pelne);

  // Powtórka (lib/progress/review.ts): tylko pytania o to, co dziecko
  // pomyliło — bez poznawania, scenek, ruchu i mówienia. Każda pozycja raz,
  // dystraktory z całej puli (temat-składanka nie ma własnej).
  if (review) {
    return spreadSame(shuffled<Screen>([
      ...topic.words.map<Screen>((word) => ({
        kind: "vocab",
        word,
        options: withDistractors(word, [], ALL_WORDS, 3, (item) => item.en),
      })),
      ...topic.phrases.map<Screen>((phrase) => ({
        kind: "phrase",
        phrase,
        options: withDistractors(phrase, [], ALL_PHRASES, 3, (item) => item.en),
      })),
      ...topic.commands.map<Screen>((command) => ({
        kind: "command",
        command,
        options: withDistractors(command, [], ALL_COMMANDS, 3, (item) => item.en),
      })),
      ...topic.collocations.map<Screen>((collocation) => ({
        kind: "collocation",
        collocation,
        options: shuffled([collocation.answer, ...collocation.distractors]),
      })),
    ]), screenItem);
  }

  const words = shuffled(topic.words);
  const meet = words.slice(0, ile(3, 2));
  // Pytamy o inne słowa niż te dopiero co pokazane: sprawdzanie słowa
  // widzianego trzy ekrany wcześniej mierzy pamięć krótkotrwałą, nie naukę.
  const pytane = [...words.slice(meet.length), ...meet].slice(0, ile(3, 2));

  const screens: Screen[] = [
    // Rozgrzewka mówienia przed wszystkim innym — patrz WarmupScreen.
    { kind: "warmup" },
    ...meet.map<Screen>((word) => ({ kind: "meet", word })),
    ...pytane.map<Screen>((word) => ({
      kind: "vocab",
      word,
      options: withDistractors(word, topic.words, ALL_WORDS, 3, (item) => item.en),
    })),
    ...shuffled(topic.phrases)
      .slice(0, ile(3, 2))
      .map<Screen>((phrase) => ({
        kind: "phrase",
        phrase,
        options: withDistractors(phrase, topic.phrases, ALL_PHRASES, 3, (item) => item.en),
      })),
    // Scenki zaraz po zwrotach: zwrot, który dziecko przed chwilą rozpoznało
    // ze słuchu, od razu wraca w rozmowie do powiedzenia. „Ratunek!” dostaje
    // dwie — te zdania mają stać się odruchem. W obu trybach.
    ...pickScenePhrases(topic.phrases, levelOf, topic.id === "rescue" ? ile(2, 1) : 1).map<Screen>(
      (phrase) => ({ kind: "scene", phrase, lines: phraseScene(phrase.en) }),
    ),
    ...shuffled(topic.commands)
      .slice(0, ile(3, 1))
      .map<Screen>((command) => ({
        kind: "command",
        command,
        options: withDistractors(command, topic.commands, ALL_COMMANDS, 3, (item) => item.en),
      })),
    ...shuffled(topic.collocations)
      .slice(0, ile(3, 1))
      .map<Screen>((collocation) => ({
        kind: "collocation",
        collocation,
        options: shuffled([collocation.answer, ...collocation.distractors]),
      })),
  ];

  // „Pokaż ruchem!”: dziecko WYKONUJE polecenie ciałem, rodzic potwierdza.
  // Badania na 8-latkach: ruch i gest wzmacniają pamięć słów na miesiące
  // (Andrä 2020; metaanaliza TPR). Tylko w trybie z rodzicem — w trybie
  // samodzielnym nie ma komu ocenić, a udawany przycisk uczyłby klikania.
  //
  // Wyłącznik rodzica (panel → „bez ćwiczeń ruchowych”): pomija WSZYSTKIE
  // ekrany ruchowe — polecenia, sytuacje i „Teraz ty rządzisz”. Decyzja
  // rodzica: dla dziecka, które już rozumie polecenia, ważniejsze jest
  // mówienie, a ruch przy stole bywa rozpraszaczem. Odczyt raz, przy budowie
  // sesji — ustawienie zmienia się w panelu, nie w trakcie sesji.
  if (mode === "parent" && !readSettings().noMovement) {
    if (topic.situations?.length) {
      // Sytuacje ZAMIAST poleceń: w tematach, gdzie „polecenia” to pytania
      // nauczycielki („Are you OK?”), nie ma czego wykonać — pokazać da się za
      // to własną reakcję („co robisz, gdy potrzebujesz pomocy?”). „Teraz ty
      // rządzisz” tu odpada: pytania-sytuacji dziecko nie wydaje.
      const doPokazania = shuffled(topic.situations).slice(0, ile(2, 1));
      screens.push(
        ...doPokazania.map<Screen>((situation) => ({
          kind: "act",
          target: { kind: "situation", situation },
        })),
      );
    } else {
      const doPokazania = shuffled(topic.commands).slice(0, ile(2, 1));
      screens.push(
        ...doPokazania.map<Screen>((command) => ({
          kind: "act",
          target: { kind: "command", command },
        })),
      );

      // „Teraz ty rządzisz”: odwrócone TPR — dziecko WYDAJE polecenie, rodzic
      // je wykonuje. Jedno na sesję, najlepiej inne niż te dopiero pokazane
      // ruchem, żeby nie było to samo polecenie trzeci raz z rzędu.
      const doWydania =
        shuffled(topic.commands).find((command) => !doPokazania.includes(command)) ??
        doPokazania[0];
      if (doWydania) screens.push({ kind: "order", command: doWydania });
    }
  }

  // Mówienie na koniec: dziecko powtarza zwrot, który przed chwilą słyszało
  // kilka razy, więc ma się od czego odbić.
  const doPowiedzenia = shuffled(topic.phrases).slice(0, ile(2, 1));
  screens.push(...doPowiedzenia.map<Screen>((phrase) => ({ kind: "say", phrase })));

  return spreadSame(screens, screenItem, (screen) => screen.kind);
}

export function VocabRunner({ topic, review = false }: { topic: Topic; review?: boolean }) {
  const { role } = useDeviceRole();
  const { state } = useProgress();
  const hero = getHero(topic.heroId);

  const [stage, setStage] = useState<"intro" | "running" | "done">("intro");
  const [mode, setMode] = useState<SessionMode>("parent");
  const [screens, setScreens] = useState<Screen[]>([]);
  /**
   * Jak w torze 1: `frontier` to pierwszy nieukończony ekran (jedyny „na
   * żywo"), `index` to ekran oglądany (0..frontier) — wszystko wcześniejsze
   * renderuje się jako powtórka, do posłuchania, bez ponownego punktowania.
   */
  const [frontier, setFrontier] = useState(0);
  const [index, setIndex] = useState(0);
  const [outcome, setOutcome] = useState<SessionOutcome | null>(null);
  const [pytanieOWyjscie, setPytanieOWyjscie] = useState(false);

  /**
   * Próby per ekran, zapisane przy PIERWSZEJ odpowiedzi na daną pozycję —
   * patrz tor 1. Lista, nie pojedyncza próba: scenka ma kilka kwestii dziecka
   * (własny zwrot i ripostę), każda to osobna próba `say`.
   */
  const attemptsByIndexRef = useRef(new Map<number, PendingAttempt[]>());
  const frontierRef = useRef(0);
  /** Indeks pierwszego ekranu rundy bonusowej; null = bonus jeszcze nie ruszyl. */
  const bonusStartRef = useRef<number | null>(null);
  /** „Wyjdź bez zapisu” — wyjście z ekranu nic już nie zapisuje. */
  const porzuconaRef = useRef(false);
  /**
   * Poziom podpowiedzi zwrotów — policzony przy starcie i stały do końca sesji.
   * Nie może skoczyć w środku scenki dlatego, że dziecko właśnie dobrze
   * powiedziało; zmiana ma być widoczna od następnej sesji.
   */
  const levelOfRef = useRef<(phraseEn: string) => SpeakingLevel>(() => 0);

  // Wyjście w połowie zapisuje zrobioną część i zostawia przebieg do dokończenia.
  const live = useRef({ stage, mode, screens });
  live.current = { stage, mode, screens };
  const { begin, resume, commit, keep, forget, committed } = useSessionSave<Screen>({
    resumeKey: `slownictwo/${topic.id}`,
    soundId: topic.id,
    track: "vocab",
    active: () => live.current.stage === "running" && bonusStartRef.current === null && !porzuconaRef.current,
    snapshot: () => ({
      mode: live.current.mode,
      screens: live.current.screens,
      frontier: frontierRef.current,
      answers: [...attemptsByIndexRef.current.entries()]
        .sort(([a], [b]) => a - b)
        .flatMap(([screen, list]) => list.map((attempt): [number, PendingAttempt] => [screen, attempt])),
    }),
  });

  useEffect(() => primeSpeech(), []);
  // Od startu do ekranu nagrody aktualizacja aplikacji nie przeładuje strony.
  useBusy(stage === "running");

  /** Poziomy podpowiedzi zamrożone na tę sesję (patrz levelOfRef). */
  const zamrozPoziomy = useCallback(() => {
    const cache = new Map<string, SpeakingLevel>();
    levelOfRef.current = (phraseEn) => {
      let level = cache.get(phraseEn);
      if (level === undefined) {
        level = speakingLevel(state, phraseEn);
        cache.set(phraseEn, level);
      }
      return level;
    };
    return levelOfRef.current;
  }, [state]);

  const start = useCallback(
    (chosenMode: SessionMode) => {
      // Kliknięcie startu to gest użytkownika — jedyny moment, w którym iOS
      // pozwala „odblokować" audio na resztę sesji.
      unlockAudio();
      const levelOf = zamrozPoziomy();
      setMode(chosenMode);
      setScreens(buildScreens(topic, role, chosenMode, levelOf, review));
      attemptsByIndexRef.current = new Map();
      frontierRef.current = 0;
      bonusStartRef.current = null;
      porzuconaRef.current = false;
      begin();
      setFrontier(0);
      setIndex(0);
      setOutcome(null);
      setStage("running");
    },
    [topic, role, review, begin, zamrozPoziomy],
  );

  /** „Wróć do przerwanego”: te same zadania, od miejsca przerwania. */
  const wznow = (saved: Resume<SavedSession<Screen>>) => {
    unlockAudio();
    zamrozPoziomy();
    resume(saved);
    setMode(saved.data.mode);
    setScreens(saved.data.screens);
    const map = new Map<number, PendingAttempt[]>();
    for (const [screen, attempt] of saved.data.answers) map.set(screen, [...(map.get(screen) ?? []), attempt]);
    attemptsByIndexRef.current = map;
    frontierRef.current = saved.data.frontier;
    bonusStartRef.current = null;
    porzuconaRef.current = false;
    setFrontier(saved.data.frontier);
    setIndex(saved.data.frontier);
    setOutcome(null);
    setStage("running");
  };

  const finish = useCallback(() => {
    // Po rundzie bonusowej sesja jest już zapisana — `commit` odda ten sam wynik.
    setOutcome(commit());
    forget();
    setStage("done");
  }, [commit, forget]);

  /**
   * Ocena ekranu — pierwszy wybór dla danej pozycji jest ostateczny, kolejne
   * wpisy się nie liczą. Pozycją jest `item`, nie ekran: scenka zgłasza kilka
   * kwestii dziecka i każda liczy się osobno.
   */
  const onAnswer = useCallback((attempt: PendingAttempt) => {
    // Runda bonusowa nie zapisuje prób — patrz komentarz przy jej starcie.
    if (bonusStartRef.current !== null && frontierRef.current >= bonusStartRef.current) return;
    const map = attemptsByIndexRef.current;
    const list = map.get(frontierRef.current) ?? [];
    if (list.some((saved) => saved.item === attempt.item)) return;
    map.set(frontierRef.current, [...list, attempt]);
    keep();
  }, [keep]);

  /** Ekran ukończony — dalej. Ekrany bez oceny (poznanie słowa) wołają tylko to. */
  const onNext = useCallback(() => {
    const nastepny = frontierRef.current + 1;
    frontierRef.current = nastepny;
    setFrontier(nastepny);
    setIndex(nastepny);
    keep();
  }, [keep]);

  // Ostatni ekran przerobiony → runda bonusowa albo koniec.
  //
  // RUNDA BONUSOWA (efekt testowania): pozycje, które w tej sesji poszły źle,
  // wracają na końcu jeszcze raz — drugie aktywne przypomnienie tuż po nauce
  // to jedna z najlepiej udokumentowanych dźwigni zapamiętywania. Bez
  // punktacji: wynik zapadł przy pierwszym podejściu, a bonus jest po to,
  // żeby ostatni kontakt z trudnym materiałem był udany, nie po to, by
  // poprawiać statystyki.
  useEffect(() => {
    if (stage !== "running" || screens.length === 0 || frontier < screens.length) return;

    if (bonusStartRef.current === null) {
      // Scenki nie wracają w bonusie: naprawę mają w sobie (po „Z pomocą”
      // kwestia gra jeszcze raz w echu), a cała rozmowa drugi raz podwoiłaby
      // sesję.
      const nieudane = [...attemptsByIndexRef.current.entries()]
        .filter(
          ([i, list]) =>
            screens[i]?.kind !== "scene" && list.some((attempt) => attempt.correct === false),
        )
        .slice(0, 3)
        .map(([i]) => screens[i])
        .filter(Boolean);
      // Pomylone na koniec, ale nie tuż po swoim oryginale (ostatni ekran).
      const doBonusu = bonusOrder(nieudane, screens[screens.length - 1], screenItem);
      if (doBonusu.length > 0) {
        // Wynik zapadł przy pierwszym podejściu, więc zapisujemy go TERAZ:
        // wyjście w trakcie bonusu (albo zamknięcie aplikacji) nie może
        // zgubić ukończonej sesji.
        commit();
        forget();
        bonusStartRef.current = screens.length;
        setScreens((previous) => [...previous, ...doBonusu]);
        return; // frontier zostaje — sesja biegnie dalej po dodanych ekranach
      }
    }
    finish();
  }, [stage, frontier, screens, finish, commit, forget]);

  const screen = screens[index];
  const powtorka = index < frontier;

  if (stage === "intro") {
    return <IntroScreen topic={topic} onStart={start} onResume={wznow} role={role} />;
  }

  if (stage === "done" && outcome) {
    return (
      <RewardScreen
        topic={topic}
        outcome={outcome}
        status={state.topics[topic.id]?.status ?? "learning"}
        onAgain={() => start(mode)}
      />
    );
  }

  return (
    <div className={role === "desktop" ? "grid grid-cols-[1fr_320px] gap-6" : "flex flex-col gap-4"}>
      {pytanieOWyjscie && (
        <InterruptDialog
          zrobione={frontier}
          wszystkich={screens.length}
          ocenianych={
            [...attemptsByIndexRef.current.values()]
              .flat()
              .filter((attempt) => attempt.correct !== null).length
          }
          zapisane={bonusStartRef.current !== null}
          zapisanaCzesc={committed > 0}
          onPorzuc={() => {
            porzuconaRef.current = true;
            forget();
          }}
          onWroc={() => setPytanieOWyjscie(false)}
        />
      )}

      <div className="flex flex-col gap-4">
        <header className="flex items-center justify-between gap-4">
          <NavButton onClick={() => setPytanieOWyjscie(true)}>← Przerwij</NavButton>
          <StepDots total={screens.length} current={index} />
          <div className="flex shrink-0 items-center gap-2">
            {/* Cofanie po ukończonych ekranach — powtórka, nie druga próba. */}
            <StepButtons
              onBack={index > 0 ? () => setIndex((previous) => Math.max(0, previous - 1)) : undefined}
              onForward={powtorka ? () => setIndex((previous) => Math.min(frontier, previous + 1)) : undefined}
            />
            <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-bold">
              <span aria-hidden>{topic.emoji}</span> {topic.titlePl}
            </span>
          </div>
        </header>

        {bonusStartRef.current !== null && index >= bonusStartRef.current && (
          <p className="rounded-2xl border border-hero-gold/40 bg-hero-gold/10 p-3 text-center text-sm font-bold text-hero-gold">
            ⭐ Runda bonusowa — złap te, które uciekły! (bez punktów, sama chwała)
          </p>
        )}

        {/* Rozgrzewka i scenka mają własny widok powtórki: ten sam ekran,
            tylko bez oceny (scenka: sam odsłuch z podświetlaniem). */}
        {powtorka && screen?.kind === "warmup" && (
          <WarmupScreen
            key={`powtorka-${index}`}
            review
            onNext={() => setIndex((previous) => previous + 1)}
          />
        )}
        {powtorka && screen?.kind === "scene" && (
          <SceneScreen
            key={`powtorka-${index}`}
            phrase={screen.phrase}
            lines={screen.lines}
            hero={hero}
            mode="listen"
            levelOf={levelOfRef.current}
            onNext={() => setIndex((previous) => previous + 1)}
          />
        )}
        {powtorka && screen && screen.kind !== "warmup" && screen.kind !== "scene" && (
          <PowtorkaEkranu
            key={`powtorka-${index}`}
            screen={screen}
            attempts={attemptsByIndexRef.current.get(index) ?? []}
            mode={mode}
            onDalej={() => setIndex((previous) => previous + 1)}
          />
        )}

        {!powtorka && screen?.kind === "warmup" && (
          <WarmupScreen key={`warmup-${index}`} onNext={onNext} />
        )}
        {!powtorka && screen?.kind === "meet" && (
          <MeetScreen key={`meet-${index}`} word={screen.word} mode={mode} onNext={onNext} />
        )}
        {!powtorka && screen?.kind === "vocab" && (
          <VocabScreen
            key={`vocab-${index}`}
            word={screen.word}
            options={screen.options}
            topicId={topic.id}
            mode={mode}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "phrase" && (
          <PhraseScreen
            key={`phrase-${index}`}
            phrase={screen.phrase}
            options={screen.options}
            topicId={topic.id}
            mode={mode}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "scene" && (
          <SceneScreen
            key={`scene-${index}`}
            phrase={screen.phrase}
            lines={screen.lines}
            hero={hero}
            mode={mode}
            levelOf={levelOfRef.current}
            onSay={(item, correct, responseMs) =>
              onAnswer({
                ts: Date.now(),
                soundId: topic.id,
                exercise: "say",
                item,
                correct,
                responseMs,
              })
            }
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "command" && (
          <CommandScreen
            key={`command-${index}`}
            command={screen.command}
            options={screen.options}
            topicId={topic.id}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "collocation" && (
          <CollocationScreen
            key={`collocation-${index}`}
            collocation={screen.collocation}
            options={screen.options}
            topicId={topic.id}
            mode={mode}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "act" && (
          <ActScreen
            key={`act-${index}`}
            target={screen.target}
            topicId={topic.id}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "order" && (
          <OrderScreen
            key={`order-${index}`}
            command={screen.command}
            topicId={topic.id}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
        {!powtorka && screen?.kind === "say" && (
          <SayScreen
            key={`say-${index}`}
            phrase={screen.phrase}
            topicId={topic.id}
            mode={mode}
            level={levelOfRef.current(screen.phrase.en)}
            onAnswer={onAnswer}
            onNext={onNext}
          />
        )}
      </div>

      {role === "desktop" && (
        <aside className="flex flex-col gap-4">
          <Card>
            <div className="flex items-center gap-3">
              <HeroAvatar hero={hero} size={70} />
              <div>
                <p className="font-bold">{hero.codename}</p>
                <p className="text-xs text-paper/70">{topic.goalPl}</p>
              </div>
            </div>
          </Card>
          <ParentTip>
            <p>{topic.parentIntroPl}</p>
          </ParentTip>
          <Card className="text-sm text-paper/70">
            <p className="mb-1 font-bold text-paper">
              Tryb: {mode === "parent" ? "z rodzicem" : "samodzielny"}
            </p>
            <p>
              Ćwiczenia mówione ocenia rodzic — aplikacja świadomie nie ocenia wymowy
              dziecka.
            </p>
          </Card>
        </aside>
      )}
    </div>
  );
}

// --- Ekran wprowadzenia -----------------------------------------------------

function IntroScreen({
  topic,
  onStart,
  onResume,
  role,
}: {
  topic: Topic;
  onStart: (mode: SessionMode) => void;
  onResume: (saved: Resume<SavedSession<Screen>>) => void;
  role: DeviceRole;
}) {
  const przerwane = useResume<SavedSession<Screen>>(`slownictwo/${topic.id}`);
  const hero = getHero(topic.heroId);
  const phone = role === "phone";
  const maScenki = topic.phrases.some((phrase) => phraseScene(phrase.en).length > 0);

  const parentTip = (
    <div className="w-full max-w-xl">
      <ParentTip>
        <p>{topic.parentIntroPl}</p>
      </ParentTip>
    </div>
  );

  return (
    <div className={`flex flex-col items-center text-center ${phone ? "gap-4" : "gap-6"}`}>
      <NavButton href="/slownictwo" className="self-start">
        ← Wróć
      </NavButton>

      <div className="flex flex-col items-center gap-2">
        <HeroAvatar hero={hero} size={phone ? 120 : 170} />
        <p className="text-lg font-bold text-hero-cyan">{hero.codename}</p>
      </div>

      <div className="text-7xl" aria-hidden>
        {topic.emoji}
      </div>
      <h1 className="text-3xl font-black">{topic.titlePl}</h1>
      <p className="max-w-md text-lg text-hero-gold">{topic.goalPl}</p>

      <ResumeOffer saved={przerwane} onResume={() => przerwane && onResume(przerwane)} />
      {!phone && parentTip}

      <div className="flex w-full max-w-xl flex-col gap-3 sm:flex-row">
        <BigButton onClick={() => onStart("parent")} full>
          Z rodzicem
        </BigButton>
        <BigButton tone="quiet" onClick={() => onStart("solo")} full>
          Sam
        </BigButton>
      </div>
      <p className="max-w-md text-xs text-paper/50">
        W tym torze nic nie trzeba czytać — wystarczy słuchać i patrzeć na obrazki.
      </p>
      {/* Scenki poza sesją: do posłuchania i zagrania bez punktów i zapisu. */}
      {maScenki && (
        <Link
          href={`/slownictwo/${topic.id}/scenki`}
          className="flex min-h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-sm font-bold"
        >
          <span aria-hidden>🎭</span> Scenki — posłuchaj i zagraj poza sesją
        </Link>
      )}
      {phone && parentTip}
    </div>
  );
}

// --- Ćwiczenie 1: poznaj słowo ---------------------------------------------

function MeetScreen({
  word,
  mode,
  onNext,
}: {
  word: VocabWord;
  mode: SessionMode;
  onNext: () => void;
}) {
  useEffect(() => {
    void playWord(word.en);
  }, [word.en]);

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">Nowe słowo</h2>
      <div className="animate-pop-in text-8xl" aria-hidden>
        {word.emoji}
      </div>
      <p className="font-reading text-4xl font-black">{word.en}</p>
      <p className="text-xl text-hero-cyan">{word.pl}</p>
      <WordSpeaker word={word.en} label="Jeszcze raz" size="lg" />
      {word.notePl && (
        <p className="max-w-md rounded-2xl bg-white/5 p-3 text-xs text-paper/60">
          {word.notePl}
        </p>
      )}
      {mode === "parent" && <ZdanieZeSlowem slowo={word.en} />}
      <BigButton onClick={onNext}>Dalej</BigButton>
    </Card>
  );
}

// --- Ćwiczenie 2: które słowo słyszysz -------------------------------------

function VocabScreen({
  word,
  options,
  topicId,
  mode,
  onAnswer,
  onNext,
}: {
  word: VocabWord;
  options: VocabWord[];
  topicId: string;
  mode: SessionMode;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [naprawione, setNaprawione] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const startRef = useRef(Date.now());

  const correct = picked !== null && picked === word.en;
  const wNaprawie = picked !== null && !correct && !naprawione;
  // Ekran nigdy nie ucieka sam: po odpowiedzi dziecko ma zobaczyć słowo ze
  // znaczeniem (z rodzicem — także zdanie przykładowe), a dalej idzie
  // przyciskiem „Dalej ▸”. Prośba rodzica (2026-09-27): przejście po sekundzie
  // nie dawało czasu, żeby cokolwiek zauważyć.
  const rozstrzygniete = correct || naprawione;

  useEffect(() => {
    void playWord(word.en).then((result) => setNeedsTap(result.source === "unavailable"));
  }, [word.en]);

  useEffect(() => {
    if (picked === null) return;
    playFeedbackTone(correct ? "good" : "try-again");
    // Po błędzie dalej idzie się dopiero po stuknięciu dobrej odpowiedzi —
    // dziecko ma ją wykonać, nie przeczekać. Punktuje się pierwszy wybór.
    if (!correct) void playWord(word.en);
  }, [picked, correct, word.en]);

  useEffect(() => {
    if (naprawione) playFeedbackTone("good");
  }, [naprawione]);

  function pick(option: string) {
    setPicked(option);
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "vocab",
      item: word.en,
      correct: option === word.en,
      answer: option,
      responseMs: Date.now() - startRef.current,
    });
  }

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">Które słowo słyszysz?</h2>
      <div
        className={needsTap ? "animate-pulse-ring rounded-blob" : undefined}
        onClickCapture={() => setNeedsTap(false)}
      >
        <WordSpeaker word={word.en} label="Posłuchaj" size="lg" />
      </div>
      {needsTap && (
        <p className="text-sm font-bold text-hero-gold">Stuknij 🔊, żeby usłyszeć słowo</p>
      )}

      <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-3">
        {options.map((option) => {
          const isAnswer = option.en === word.en;
          const state =
            picked === null ? "idle" : isAnswer ? "correct" : option.en === picked ? "wrong" : "dim";
          return (
            <button
              key={option.en}
              type="button"
              disabled={picked !== null && !(wNaprawie && isAnswer)}
              onClick={() => (wNaprawie ? setNaprawione(true) : pick(option.en))}
              className={`flex flex-col items-center gap-1 rounded-blob px-4 py-5 transition active:translate-y-1 ${
                state === "idle"
                  ? "bg-white/15 text-paper shadow-[0_6px_0_rgba(0,0,0,0.3)]"
                  : state === "correct"
                    ? `bg-hero-lime text-night ${wNaprawie ? "animate-pulse-ring" : ""}`
                    : state === "wrong"
                      ? "bg-hero-pink text-night"
                      : "bg-white/5 text-paper/40"
              }`}
            >
              <span className="text-5xl" aria-hidden>
                {option.emoji}
              </span>
              <span className="font-reading text-xl font-black">{option.en}</span>
            </button>
          );
        })}
      </div>

      {wNaprawie && (
        <p className="text-sm font-bold text-hero-gold">
          👆 Posłuchaj i stuknij dobry obrazek, żeby iść dalej.
        </p>
      )}

      {picked !== null && (
        <p className="animate-pop-in text-xl font-bold text-hero-cyan">
          <span className="font-reading">{word.en}</span> — {word.pl}
        </p>
      )}

      {mode === "parent" && picked !== null && <ZdanieZeSlowem slowo={word.en} />}

      {rozstrzygniete && (
        <BigButton onClick={onNext}>Dalej ▸</BigButton>
      )}
    </Card>
  );
}

// --- Ćwiczenie 3: kiedy to mówisz ------------------------------------------

function PhraseScreen({
  phrase,
  options,
  topicId,
  mode,
  onAnswer,
  onNext,
}: {
  phrase: Phrase;
  options: Phrase[];
  topicId: string;
  mode: SessionMode;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [naprawione, setNaprawione] = useState(false);
  const startRef = useRef(Date.now());

  const correct = picked !== null && picked === phrase.en;
  const wNaprawie = picked !== null && !correct && !naprawione;
  // Ekran nigdy nie ucieka sam: po odpowiedzi dziecko ma zobaczyć zwrot ze
  // znaczeniem i ewentualnie powtórzyć go echem, a dalej idzie przyciskiem
  // „Dalej ▸”. Prośba rodzica (2026-09-27): przejście po sekundzie nie dawało
  // czasu, żeby cokolwiek zauważyć.
  const niuans = mode === "parent" ? phraseNote(phrase.en) : null;
  const rozstrzygniete = correct || naprawione;

  useEffect(() => {
    void playPhrase(phrase.en);
  }, [phrase.en]);

  useEffect(() => {
    if (picked === null) return;
    playFeedbackTone(correct ? "good" : "try-again");
    // Po błędzie dalej idzie się dopiero po stuknięciu dobrej odpowiedzi —
    // dziecko ma ją wykonać, nie przeczekać. Punktuje się pierwszy wybór.
    if (!correct) void playPhrase(phrase.en);
  }, [picked, correct, phrase.en]);

  useEffect(() => {
    if (naprawione) playFeedbackTone("good");
  }, [naprawione]);

  function pick(option: string) {
    setPicked(option);
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "phrase",
      item: phrase.en,
      correct: option === phrase.en,
      answer: option,
      responseMs: Date.now() - startRef.current,
    });
  }

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">Kiedy to mówisz?</h2>
      <PhraseSpeaker text={phrase.en} label="Posłuchaj" size="lg" />

      <div className="grid w-full max-w-3xl gap-3">
        {options.map((option) => {
          const isAnswer = option.en === phrase.en;
          const state =
            picked === null ? "idle" : isAnswer ? "correct" : option.en === picked ? "wrong" : "dim";
          return (
            <button
              key={option.en}
              type="button"
              disabled={picked !== null && !(wNaprawie && isAnswer)}
              onClick={() => (wNaprawie ? setNaprawione(true) : pick(option.en))}
              className={`flex items-center gap-4 rounded-blob px-5 py-4 text-left transition active:translate-y-1 ${
                state === "idle"
                  ? "bg-white/15 text-paper shadow-[0_6px_0_rgba(0,0,0,0.3)]"
                  : state === "correct"
                    ? `bg-hero-lime text-night ${wNaprawie ? "animate-pulse-ring" : ""}`
                    : state === "wrong"
                      ? "bg-hero-pink text-night"
                      : "bg-white/5 text-paper/40"
              }`}
            >
              <span className="text-4xl" aria-hidden>
                {option.emoji}
              </span>
              <span className="text-lg font-bold">{option.situationPl}</span>
            </button>
          );
        })}
      </div>

      {wNaprawie && (
        <p className="text-sm font-bold text-hero-gold">
          👆 Posłuchaj i stuknij dobrą sytuację, żeby iść dalej.
        </p>
      )}

      {picked !== null && (
        <div className="animate-pop-in flex flex-wrap items-center justify-center gap-3 text-lg text-hero-cyan">
          <p>
            <span className="font-reading font-bold">{phrase.en}</span> — {phrase.pl}
          </p>
          {/* Małe echo: każde ćwiczenie słuchania kończy się okazją, żeby zwrot
              od razu POWIEDZIEĆ za nagraniem — bez oceny, bez punktów. */}
          <Echo text={phrase.en} size="sm" />
        </div>
      )}

      {niuans && picked !== null && <Niuans tekst={niuans} />}

      {rozstrzygniete && <BigButton onClick={onNext}>Dalej ▸</BigButton>}

      {mode === "parent" && picked === null && (
        <p className="text-xs text-paper/50">
          Jeśli dziecko się waha, odtwórzcie zwrot jeszcze raz i przeczytajcie sytuacje na głos.
        </p>
      )}
    </Card>
  );
}

// --- Ćwiczenie 4: co robisz ------------------------------------------------

function CommandScreen({
  command,
  options,
  topicId,
  onAnswer,
  onNext,
}: {
  command: Command;
  options: Command[];
  topicId: string;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [naprawione, setNaprawione] = useState(false);
  const startRef = useRef(Date.now());

  const correct = picked !== null && picked === command.en;
  const wNaprawie = picked !== null && !correct && !naprawione;
  // Dalej idzie się przyciskiem, nie po czasie — jak w „Kiedy to mówisz?”.
  const rozstrzygniete = correct || naprawione;

  useEffect(() => {
    void playPhrase(command.en);
  }, [command.en]);

  useEffect(() => {
    if (picked === null) return;
    playFeedbackTone(correct ? "good" : "try-again");
    if (!correct) void playPhrase(command.en);
  }, [picked, correct, command.en]);

  useEffect(() => {
    if (naprawione) playFeedbackTone("good");
  }, [naprawione]);

  function pick(option: string) {
    setPicked(option);
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "command",
      item: command.en,
      correct: option === command.en,
      answer: option,
      responseMs: Date.now() - startRef.current,
    });
  }

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">Nauczyciel mówi… co robisz?</h2>
      <PhraseSpeaker text={command.en} label="Posłuchaj" size="lg" />

      <div className="grid w-full max-w-3xl gap-3">
        {options.map((option) => {
          const isAnswer = option.en === command.en;
          const state =
            picked === null ? "idle" : isAnswer ? "correct" : option.en === picked ? "wrong" : "dim";
          return (
            <button
              key={option.en}
              type="button"
              disabled={picked !== null && !(wNaprawie && isAnswer)}
              onClick={() => (wNaprawie ? setNaprawione(true) : pick(option.en))}
              className={`flex items-center gap-4 rounded-blob px-5 py-4 text-left transition active:translate-y-1 ${
                state === "idle"
                  ? "bg-white/15 text-paper shadow-[0_6px_0_rgba(0,0,0,0.3)]"
                  : state === "correct"
                    ? `bg-hero-lime text-night ${wNaprawie ? "animate-pulse-ring" : ""}`
                    : state === "wrong"
                      ? "bg-hero-pink text-night"
                      : "bg-white/5 text-paper/40"
              }`}
            >
              <span className="text-4xl" aria-hidden>
                {option.emoji}
              </span>
              <span className="text-lg font-bold">{option.actionPl}</span>
            </button>
          );
        })}
      </div>

      {wNaprawie && (
        <p className="text-sm font-bold text-hero-gold">
          👆 Posłuchaj i stuknij, co trzeba zrobić, żeby iść dalej.
        </p>
      )}

      {picked !== null && (
        <p className="animate-pop-in text-lg text-hero-cyan">
          <span className="font-reading font-bold">{command.en}</span> — {command.pl}
        </p>
      )}

      <p className="text-xs text-paper/50">
        Tego zdania nie musisz mówić. Wystarczy, że wiesz, co zrobić.
      </p>

      {rozstrzygniete && <BigButton onClick={onNext}>Dalej ▸</BigButton>}
    </Card>
  );
}

// --- Ćwiczenie 5: które słowo pasuje ---------------------------------------

function CollocationScreen({
  collocation,
  options,
  topicId,
  mode,
  onAnswer,
  onNext,
}: {
  collocation: Collocation;
  options: string[];
  topicId: string;
  mode: SessionMode;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [naprawione, setNaprawione] = useState(false);
  const startRef = useRef(Date.now());

  const correct = picked !== null && picked === collocation.answer;
  const wNaprawie = picked !== null && !correct && !naprawione;
  // Dalej idzie się przyciskiem, nie po czasie — dziecko ma zobaczyć całe
  // wyrażenie, a rodzic doczytać uwagę „dlaczego kalka nie działa”.
  const rozstrzygniete = correct || naprawione;

  useEffect(() => {
    if (picked === null) return;
    playFeedbackTone(correct ? "good" : "try-again");
    // Ostatnie, co dziecko słyszy, ma być POPRAWNĄ całością — także po błędzie.
    // Odtworzenie samego wybranego słowa utrwalałoby kalkę.
    void playPhrase(collocation.en);
  }, [picked, correct, collocation.en]);

  useEffect(() => {
    if (!naprawione) return;
    playFeedbackTone("good");
    // Naprawa = stuknięcie dobrego słowa; całość gra jeszcze raz, żeby klocek
    // wszedł do ucha w komplecie.
    void playPhrase(collocation.en);
  }, [naprawione, collocation.en]);

  function pick(option: string) {
    setPicked(option);
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "collocation",
      item: collocation.en,
      correct: option === collocation.answer,
      answer: option,
      responseMs: Date.now() - startRef.current,
    });
  }

  const [before, after] = collocation.gap.split("___");

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">Które słowo pasuje?</h2>
      <div className="text-7xl" aria-hidden>
        {collocation.emoji}
      </div>
      <p className="text-xl font-bold text-hero-cyan">{collocation.pl}</p>

      <p className="font-reading flex flex-wrap items-center justify-center gap-2 text-3xl font-black">
        {before}
        <span
          className={`inline-block min-w-24 rounded-xl px-3 py-1 ${
            picked === null ? "bg-white/15 text-paper/40" : "bg-hero-gold text-night"
          }`}
        >
          {picked === null ? "?" : collocation.answer}
        </span>
        {after}
      </p>

      <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-3">
        {options.map((option) => {
          const isAnswer = option === collocation.answer;
          const state =
            picked === null ? "idle" : isAnswer ? "correct" : option === picked ? "wrong" : "dim";
          return (
            <button
              key={option}
              type="button"
              disabled={picked !== null && !(wNaprawie && isAnswer)}
              // Celowo bez odtwarzania stukniętego słowa: i tak przerwałoby je
              // pełne wyrażenie z efektu (jeden współdzielony element audio),
              // a po błędzie ostatnie, co słychać, ma być poprawną całością.
              onClick={() => (wNaprawie ? setNaprawione(true) : pick(option))}
              className={`font-reading rounded-blob px-4 py-6 text-3xl font-black transition active:translate-y-1 ${
                state === "idle"
                  ? "bg-white/15 text-paper shadow-[0_6px_0_rgba(0,0,0,0.3)]"
                  : state === "correct"
                    ? `bg-hero-lime text-night ${wNaprawie ? "animate-pulse-ring" : ""}`
                    : state === "wrong"
                      ? "bg-hero-pink text-night"
                      : "bg-white/5 text-paper/40"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>

      {wNaprawie && (
        <p className="text-sm font-bold text-hero-gold">
          👆 Stuknij słowo, które pasuje, żeby iść dalej.
        </p>
      )}

      {mode === "parent" && picked !== null && collocation.whyPl && (
        <p className="max-w-md rounded-2xl border border-hero-cyan/40 bg-hero-cyan/10 p-3 text-xs text-paper/85">
          <strong className="text-hero-cyan">Dla rodzica: </strong>
          {collocation.whyPl}
        </p>
      )}

      {rozstrzygniete && (
        <BigButton onClick={onNext}>Dalej ▸</BigButton>
      )}
    </Card>
  );
}

// --- Ćwiczenie 6: powiedz to -----------------------------------------------

/**
 * Drabinka podpowiedzi (`level`, lib/progress/rules.ts → speakingLevel):
 *  0 — echo: wzór gra od razu z pauzą na powtórzenie, tekst widoczny;
 *  1 — z podpowiedzią: sytuacja i polskie znaczenie, angielski i nagranie
 *      dopiero po „Podpowiedz”;
 *  2 — sam: tylko sytuacja; znaczenie i angielski za przyciskami.
 * Rusztowanie znika w miarę, jak dziecko mówi samo, i wraca po potknięciu —
 * dziecko poziomu nie widzi, po prostu ma mniej albo więcej pomocy.
 */
function SayScreen({
  phrase,
  topicId,
  mode,
  level,
  onAnswer,
  onNext,
}: {
  phrase: Phrase;
  topicId: string;
  mode: SessionMode;
  level: SpeakingLevel;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const startRef = useRef(Date.now());
  const [hintEn, setHintEn] = useState(level === 0);
  const [hintPl, setHintPl] = useState(level < 2);

  // Mówienie ocenia rodzic — bramki naprawy nie ma, korekta dzieje się w
  // rozmowie ("posłuchaj i powtórz"), nie na ekranie.
  function report(correct: boolean | null) {
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "say",
      item: phrase.en,
      correct,
      responseMs: Date.now() - startRef.current,
    });
    onNext();
  }

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">Powiedz to na głos</h2>
      <div className="text-7xl" aria-hidden>
        {phrase.emoji}
      </div>
      <p className="max-w-md text-lg text-paper/80">{phrase.situationPl}</p>

      {hintPl ? (
        <p className="text-lg text-hero-cyan">{phrase.pl}</p>
      ) : (
        <button
          type="button"
          onClick={() => setHintPl(true)}
          className="min-h-11 rounded-blob bg-white/10 px-4 py-2 text-base font-bold"
        >
          Pokaż znaczenie
        </button>
      )}

      {hintEn ? (
        <p className="font-reading animate-pop-in max-w-md text-2xl font-bold">{phrase.en}</p>
      ) : (
        <p className="text-sm text-paper/60">Spróbuj najpierw sam. Jeśli trzeba — podpowiedź.</p>
      )}

      <div className="flex flex-wrap justify-center gap-3">
        {!hintEn && (
          <button
            type="button"
            onClick={() => {
              setHintEn(true);
              void playPhrase(phrase.en);
            }}
            className="flex min-h-14 items-center gap-3 rounded-blob bg-hero-gold px-6 py-3 text-xl font-bold text-night shadow-[0_6px_0_#c99a1f] transition active:translate-y-1 active:shadow-none"
          >
            <span aria-hidden>🔊</span> Podpowiedz
          </button>
        )}
        {/* Poziom echo: wzór gra sam po wejściu (auto), wyżej — po stuknięciu. */}
        <Echo text={phrase.en} auto={level === 0 ? 1 : 0} showText={hintEn} onReveal={() => setHintEn(true)} />
      </div>

      {mode === "parent" ? (
        <>
          <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
            <BigButton tone="yes" onClick={() => report(true)} full>
              Powiedział sam
            </BigButton>
            <BigButton tone="no" onClick={() => report(false)} full>
              Z pomocą
            </BigButton>
          </div>
          <p className="text-xs text-paper/50">
            To Ty oceniasz — aplikacja nie słucha dziecka i nie ocenia wymowy.
          </p>
        </>
      ) : (
        <>
          <BigButton onClick={() => report(null)}>Powiedziałem</BigButton>
          <p className="text-xs text-paper/50">
            W trybie samodzielnym to ćwiczenie nie jest punktowane — nikt nie słucha.
          </p>
        </>
      )}
    </Card>
  );
}

// --- Podsumowanie i nagroda -------------------------------------------------

function RewardScreen({
  topic,
  outcome,
  status,
  onAgain,
}: {
  topic: Topic;
  outcome: SessionOutcome;
  status: TopicStatus;
  onAgain: () => void;
}) {
  const hero = getHero(topic.heroId);
  const accuracy = outcome.accuracy;
  // Zawsze co najmniej jedna gwiazdka — brief: bez kar za błędy.
  const stars = accuracy === null ? 2 : accuracy >= 0.9 ? 3 : accuracy >= 0.7 ? 2 : 1;
  const music = victoryLevel(stars, accuracy);
  const odznaka = status === "mastered";

  const STAR_START = 400;
  const STAR_STEP = 420;
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let i = 0; i < stars; i++) {
      timers.push(setTimeout(() => playStarDing(i), STAR_START + i * STAR_STEP));
    }
    timers.push(
      setTimeout(() => void playVictoryFanfare(music), STAR_START + stars * STAR_STEP + 150),
    );
    return () => {
      timers.forEach(clearTimeout);
      stopVictoryFanfare();
    };
  }, [stars, music]);

  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <Celebration big={odznaka} />

      <h1 className="animate-pop-in text-3xl font-black">Misja zakończona!</h1>

      <HeroAvatar hero={hero} size={150} cheering />

      <div className="text-5xl" aria-label={`${stars} z 3 gwiazdek`}>
        {Array.from({ length: 3 }, (_, i) =>
          i < stars ? (
            <span
              key={i}
              className="animate-pop-in inline-block"
              style={{ animationDelay: `${STAR_START + i * STAR_STEP}ms` }}
            >
              ⭐
            </span>
          ) : (
            <span key={i} className="inline-block opacity-25">
              ⭐
            </span>
          ),
        )}
      </div>

      <Card className="w-full max-w-md">
        <p className="text-xl font-bold">
          <span aria-hidden>{topic.emoji}</span> {topic.titlePl}
        </p>
        <p className="text-paper/80">
          {outcome.session.scored > 0
            ? `Dobrze: ${outcome.session.correct} z ${outcome.session.scored}`
            : "Sesja ćwiczeń mówionych — bez punktacji"}
        </p>
      </Card>

      {/* Nagroda toru 2 to odznaka tematu, a nie postać: drużyna zostaje
          nagrodą za czytanie, żeby dwie waluty motywacji się nie mieszały. */}
      {odznaka && (
        <Card className="w-full max-w-md border-hero-gold/50 bg-hero-gold/10">
          <p className="text-lg font-bold text-hero-gold">Odznaka tematu zdobyta!</p>
          <div className="my-2 text-6xl" aria-hidden>
            {topic.emoji}
          </div>
          <p className="text-sm text-paper/80">
            Temat „{topic.titlePl}” opanowany. Warto do niego wracać co jakiś czas — zwroty,
            których się nie używa, cichną.
          </p>
        </Card>
      )}

      <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
        <BigButton
          onClick={() => {
            stopVictoryFanfare();
            onAgain();
          }}
          full
        >
          Jeszcze raz
        </BigButton>
        <BigButton href="/slownictwo" tone="quiet" full>
          Inne tematy
        </BigButton>
      </div>
      <button
        type="button"
        onClick={() => stopVictoryFanfare()}
        className="text-xs text-paper/40 underline"
      >
        wycisz muzykę
      </button>
    </div>
  );
}

// --- Powtórka ukończonego ekranu --------------------------------------------

/**
 * Widok ekranu, który już był — wejście strzałką ↩ w nagłówku sesji.
 * Zasada jak w torze 1: powtórka, nie druga próba. Wynik zapadł przy pierwszej
 * odpowiedzi; tutaj wszystko da się jeszcze raz USŁYSZEĆ, niczego nie da się
 * przepunktować.
 */
function PowtorkaEkranu({
  screen,
  attempts,
  mode,
  onDalej,
}: {
  screen: ReplayableScreen;
  attempts: PendingAttempt[];
  mode: SessionMode;
  onDalej: () => void;
}) {
  const oceny = attempts.filter((attempt) => attempt.correct !== null);
  const wynik =
    oceny.length === 0
      ? null
      : oceny.every((attempt) => attempt.correct)
        ? ("dobrze" as const)
        : ("do-powtorki" as const);

  const tresc = (() => {
    switch (screen.kind) {
      case "meet":
      case "vocab":
        return {
          emoji: screen.word.emoji,
          en: screen.word.en,
          pl: screen.word.pl,
          audio: <WordSpeaker word={screen.word.en} label="Posłuchaj" size="lg" />,
          opis: null,
        };
      case "phrase":
      case "say":
        return {
          emoji: screen.phrase.emoji,
          en: screen.phrase.en,
          pl: screen.phrase.pl,
          audio: <PhraseSpeaker text={screen.phrase.en} label="Posłuchaj" size="lg" />,
          opis: screen.phrase.situationPl,
        };
      case "command":
        return {
          emoji: screen.command.emoji,
          en: screen.command.en,
          pl: screen.command.pl,
          audio: <PhraseSpeaker text={screen.command.en} label="Posłuchaj" size="lg" />,
          opis: screen.command.actionPl,
        };
      case "act": {
        // Polecenie i sytuacja mają te same pola — w powtórce opis to zawsze
        // wzorcowa reakcja, bo tu już nic nie jest sprawdzane.
        const cel =
          screen.target.kind === "command" ? screen.target.command : screen.target.situation;
        return {
          emoji: cel.emoji,
          en: cel.en,
          pl: cel.pl,
          audio: <PhraseSpeaker text={cel.en} label="Posłuchaj" size="lg" />,
          opis: cel.actionPl,
        };
      }
      case "order":
        return {
          emoji: screen.command.emoji,
          en: screen.command.en,
          pl: screen.command.pl,
          audio: <Echo text={screen.command.en} />,
          opis: "Ty wydajesz polecenie — rodzic je wykonuje.",
        };
      case "collocation":
        return {
          emoji: screen.collocation.emoji,
          en: screen.collocation.en,
          pl: screen.collocation.pl,
          audio: (
            <PhraseSpeaker text={screen.collocation.en} label="Posłuchaj" size="lg" />
          ),
          opis: null,
        };
    }
  })();

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <div className="flex items-center gap-2 text-sm font-bold text-paper/60">
        <span className="rounded-full bg-white/10 px-3 py-1">↩ Powtórka — to już było</span>
        {wynik === "dobrze" && (
          <span className="rounded-full bg-hero-lime/20 px-3 py-1 text-hero-lime">✓ dobrze</span>
        )}
        {wynik === "do-powtorki" && (
          <span className="rounded-full bg-hero-gold/20 px-3 py-1 text-hero-gold">
            🙂 warto poćwiczyć
          </span>
        )}
      </div>

      <div className="text-7xl" aria-hidden>
        {tresc.emoji}
      </div>
      <p className="font-reading max-w-md text-3xl font-black">{tresc.en}</p>
      <p className="text-xl text-hero-cyan">{tresc.pl}</p>
      {tresc.opis && <p className="max-w-md text-sm text-paper/70">{tresc.opis}</p>}
      {tresc.audio}

      {/* Powtórka to najlepszy moment na materiał rodzica: nic nie tyka,
          można spokojnie posłuchać słowa w zdaniu albo przeczytać niuans. */}
      {mode === "parent" && (screen.kind === "meet" || screen.kind === "vocab") && (
        <ZdanieZeSlowem slowo={screen.word.en} />
      )}
      {mode === "parent" && (screen.kind === "phrase" || screen.kind === "say") && (
        <NiuansZwrotu zwrot={screen.phrase.en} />
      )}
      {(screen.kind === "phrase" || screen.kind === "say") && <Echo text={screen.phrase.en} />}

      <BigButton onClick={onDalej}>Dalej ▸</BigButton>
    </Card>
  );
}

// --- Materiał trybu „z rodzicem" --------------------------------------------

/** Mały głośnik do kwestii scenki — celowo nie WordSpeaker, żeby nie krzyczał. */
function MalyGlosnik({ tekst }: { tekst: string }) {
  return (
    <button
      type="button"
      onClick={() => void playPhrase(tekst)}
      aria-label={`Posłuchaj: ${tekst}`}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hero-gold/25 text-base transition active:translate-y-0.5"
    >
      🔊
    </button>
  );
}

/**
 * Zdanie przykładowe do słowa — tryb z rodzicem.
 *
 * Po co: samo słowo z obrazkiem to etykieta; dziecko musi je jeszcze USŁYSZEĆ
 * wewnątrz zdania, bo w szkole nigdy nie przyjdzie samo. Rodzic odtwarza
 * zdanie, dziecko łapie znajome słowo w środku — to najprostsze ćwiczenie
 * rozumienia ze słuchu, jakie istnieje.
 */
function ZdanieZeSlowem({ slowo }: { slowo: string }) {
  const zdanie = wordExample(slowo);
  if (!zdanie) return null;

  return (
    <div className="w-full max-w-md rounded-2xl border border-hero-cyan/40 bg-hero-cyan/10 p-4 text-left">
      <p className="mb-2 text-xs font-bold tracking-wide text-hero-cyan uppercase">
        Dla rodzica — to słowo w zdaniu
      </p>
      <div className="flex items-center gap-3">
        <MalyGlosnik tekst={zdanie.en} />
        <div>
          <p className="font-reading text-lg font-bold">{zdanie.en}</p>
          <p className="text-sm text-paper/70">{zdanie.pl}</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-paper/50">
        Odtwórz i zapytaj: „Usłyszałeś nasze słowo?” — dziecko ma je wyłapać ze środka
        zdania.
      </p>
    </div>
  );
}

/** Niuans do zwrotu — ramka „Warto wiedzieć” dla rodzica. */
function Niuans({ tekst }: { tekst: string }) {
  return (
    <p className="w-full max-w-xl rounded-2xl border border-hero-cyan/40 bg-hero-cyan/10 p-3 text-left text-xs leading-relaxed text-paper/85">
      <strong className="text-hero-cyan">💡 Warto wiedzieć: </strong>
      {tekst}
    </p>
  );
}

/**
 * Niuans zwrotu, jeśli jest. Scenki nie są już „materiałem dla rodzica” —
 * stały się ćwiczeniem dziecka (ekran „scene”, components/session/Speaking.tsx),
 * więc w ramce dla rodzica zostaje tylko to, czego dziecko nie potrzebuje:
 * różnice rejestru, brytyjskie realia, pułapki kalki.
 */
function NiuansZwrotu({ zwrot }: { zwrot: string }) {
  const niuans = phraseNote(zwrot);
  return niuans ? <Niuans tekst={niuans} /> : null;
}

// --- Ćwiczenie: pokaż ruchem (TPR) ------------------------------------------

/**
 * „Pokaż ruchem!” — dziecko słyszy nagranie i ODGRYWA je ciałem; rodzic
 * potwierdza, aplikacja niczego nie mierzy. Dwa źródła (ActTarget):
 *  - polecenie nauczyciela („Line up”): dziecko je WYKONUJE — wstaje, dosuwa
 *    krzesło; polski opis widać od razu, bo pytaniem jest samo polecenie;
 *  - sytuacja („What do you do when you need help? Show me!”): dziecko
 *    POKAZUJE, co wtedy robi — podnosi rękę, robi minę, może dodać zwrot.
 *    Wzorcowa reakcja (actionPl) jest schowana do „Pokaż podpowiedź” albo do
 *    oceny rodzica: dziecko ma najpierw samo sobie przypomnieć, co robi, a nie
 *    przeczytać. Po ocenie ekran chwilę czeka („Dalej”), żeby rodzic widział
 *    wzorzec i mógł go odegrać razem z dzieckiem.
 *
 * Dlaczego to osobne ćwiczenie: ruch sprzężony ze słowem wzmacnia pamięć
 * u dzieci w tym wieku na miesiące (Andrä i in. 2020 — badanie na 8-latkach;
 * metaanalizy TPR). To też najbliższe prawdziwej szkole użycie poleceń:
 * nauczycielka mówi — dziecko robi, nie odpowiada.
 *
 * Tylko w trybie z rodzicem (buildScreens pomija w samodzielnym): bez dorosłego
 * nie ma komu zobaczyć ruchu, a przycisk „zrobiłem” bez świadka uczyłby
 * klikania, nie reagowania.
 */
function ActScreen({
  target,
  topicId,
  onAnswer,
  onNext,
}: {
  target: ActTarget;
  topicId: string;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const startRef = useRef(Date.now());
  const sytuacja = target.kind === "situation";
  const cel = target.kind === "command" ? target.command : target.situation;
  const [podpowiedz, setPodpowiedz] = useState(false);
  const [ocenione, setOcenione] = useState(false);

  useEffect(() => {
    void playPhrase(cel.en);
  }, [cel.en]);

  function report(correct: boolean) {
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "act",
      item: cel.en,
      correct,
      responseMs: Date.now() - startRef.current,
    });
    if (!sytuacja) {
      onNext();
      return;
    }
    // Sytuacja: wynik zapadł, ale zostajemy — teraz odsłania się wzorzec.
    setOcenione(true);
  }

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">
        <span className="text-hero-cyan">{sytuacja ? "Co robisz, gdy…? Pokaż!" : "Pokaż ruchem!"}</span>
      </h2>
      <div className="animate-pop-in text-8xl" aria-hidden>
        {cel.emoji}
      </div>
      <PhraseSpeaker text={cel.en} label="Posłuchaj" size="lg" />
      {sytuacja ? (
        <p className="max-w-md text-lg text-paper/80">
          Usłyszałeś pytanie? <strong>Pokaż naprawdę</strong>, co wtedy robisz — gestem, a
          jeśli chcesz, też słowami.
        </p>
      ) : (
        <p className="max-w-md text-lg text-paper/80">
          Usłyszałeś polecenie? <strong>Zrób to naprawdę</strong> — całym ciałem, jak w szkole.
        </p>
      )}

      {sytuacja && !podpowiedz && !ocenione && (
        <button
          type="button"
          onClick={() => setPodpowiedz(true)}
          className="flex min-h-14 items-center gap-3 rounded-blob bg-hero-gold px-6 py-3 text-xl font-bold text-night shadow-[0_6px_0_#c99a1f] transition active:translate-y-1 active:shadow-none"
        >
          <span aria-hidden>💡</span> Pokaż podpowiedź
        </button>
      )}
      {sytuacja && (podpowiedz || ocenione) && (
        <p className="animate-pop-in max-w-md rounded-2xl border border-hero-gold/40 bg-hero-gold/10 p-3 text-lg text-paper/90">
          <span className="text-sm font-bold text-hero-gold">Na przykład: </span>
          {cel.actionPl}
        </p>
      )}

      {ocenione ? (
        <BigButton onClick={onNext}>Dalej ▸</BigButton>
      ) : (
        <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
          <BigButton tone="yes" onClick={() => report(true)} full>
            Pokazał sam
          </BigButton>
          <BigButton tone="no" onClick={() => report(false)} full>
            Z podpowiedzią
          </BigButton>
        </div>
      )}
      <p className="max-w-md text-xs text-paper/50">
        {sytuacja
          ? "Ty oceniasz — aplikacja nie widzi ruchu. Liczy się reakcja, nie dokładne słowa: gest wystarczy, zwrot to bonus. Jeśli dziecko się waha, odegrajcie to razem."
          : "Ty potwierdzasz — aplikacja nie widzi ruchu. Jeśli dziecko się waha, pokaż ruch razem z nim i odtwórzcie polecenie jeszcze raz."}
      </p>
      <p className="animate-pop-in text-lg text-hero-cyan">
        <span className="font-reading font-bold">{cel.en}</span> — {cel.pl}
      </p>
    </Card>
  );
}

// --- Ćwiczenie: teraz ty rządzisz (odwrócone TPR) ----------------------------

/**
 * Dziecko MÓWI polecenie, rodzic je wykonuje. Dlaczego: to mówienie z
 * natychmiastowym, widocznym skutkiem — rodzic naprawdę wstaje albo podnosi
 * rękę — a skutek własnych słów jest najsilniejszą nagrodą za odezwanie się,
 * jaką zna dziecko w cichym okresie. Zamiana ról to zresztą klasyczny krok TPR
 * (Asher): najpierw rozumiesz polecenie, potem sam je wydajesz. Polecenia
 * nauczyciela nie stają się przez to „zwrotami dziecka” — chodzi o odwagę
 * mówienia, nie o rolę.
 *
 * Tylko z rodzicem (buildScreens): bez wykonawcy polecenie wisi w powietrzu.
 */
function OrderScreen({
  command,
  topicId,
  onAnswer,
  onNext,
}: {
  command: Command;
  topicId: string;
  onAnswer: (attempt: PendingAttempt) => void;
  onNext: () => void;
}) {
  const startRef = useRef(Date.now());
  // Angielski pojawia się dopiero z nagraniem (podpowiedź albo echo) — dziecko
  // ma najpierw spróbować powiedzieć to, co pamięta ze słuchu.
  const [hintEn, setHintEn] = useState(false);

  function report(correct: boolean) {
    onAnswer({
      ts: Date.now(),
      soundId: topicId,
      exercise: "say",
      item: command.en,
      correct,
      responseMs: Date.now() - startRef.current,
    });
    onNext();
  }

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      <h2 className="text-2xl font-bold">
        <span className="text-hero-gold">Teraz ty rządzisz!</span>
      </h2>
      <div className="animate-pop-in text-8xl" aria-hidden>
        {command.emoji}
      </div>
      <p className="max-w-md text-lg text-paper/80">
        Powiedz rodzicowi po angielsku:{" "}
        <strong className="text-hero-cyan">„{command.pl}”</strong>
      </p>
      <p className="text-sm text-paper/60">Rodzic zrobi to, co powiesz — naprawdę!</p>

      {hintEn && (
        <p className="font-reading animate-pop-in max-w-md text-2xl font-bold">{command.en}</p>
      )}

      <div className="flex flex-wrap justify-center gap-3">
        {!hintEn && (
          <button
            type="button"
            onClick={() => {
              setHintEn(true);
              void playPhrase(command.en);
            }}
            className="flex min-h-14 items-center gap-3 rounded-blob bg-hero-gold px-6 py-3 text-xl font-bold text-night shadow-[0_6px_0_#c99a1f] transition active:translate-y-1 active:shadow-none"
          >
            <span aria-hidden>🔊</span> Podpowiedz
          </button>
        )}
        <Echo text={command.en} showText={hintEn} onReveal={() => setHintEn(true)} />
      </div>

      <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
        <BigButton tone="yes" onClick={() => report(true)} full>
          Powiedział sam
        </BigButton>
        <BigButton tone="no" onClick={() => report(false)} full>
          Z pomocą
        </BigButton>
      </div>
      <p className="max-w-md text-xs text-paper/50">
        Wykonaj polecenie od razu, nawet gdy dziecko powie tylko jedno słowo — skutek
        jest nagrodą. Potem możecie zamienić się rolami.
      </p>
    </Card>
  );
}

// --- Rozgrzewka: trzy zdania, które ratują ------------------------------------

/** Zdania ratunkowe — te same co w temacie „Ratunek!” (mają nagrania). */
const RESCUE_LINES = ["I don't understand.", "Can you help me, please?", "Can I go to the toilet, please?"];

/**
 * Pierwszy ekran KAŻDEJ sesji toru 2. Te trzy zdania mają stać się odruchem —
 * dziecko sięga po nie zestresowane, gdy nic nie rozumie — a odruch buduje się
 * liczbą luźnych powtórzeń, nie sprawdzianem. Stąd echo zamiast pytania: bez
 * oceny, bez zapisu, bez przymusu („Dalej” działa od razu). Kto chce, stuka
 * trzy razy i mówi; kto nie chce dziś mówić, słucha — to też się liczy.
 */
function WarmupScreen({ review = false, onNext }: { review?: boolean; onNext: () => void }) {
  const lines = RESCUE_LINES.map((en) => ALL_PHRASES.find((phrase) => phrase.en === en)).filter(
    (phrase): phrase is Phrase => phrase !== undefined,
  );

  return (
    <Card className="no-select flex flex-col items-center gap-5 text-center">
      {review && (
        <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-bold text-paper/60">
          ↩ Powtórka — to już było
        </span>
      )}
      <h2 className="text-2xl font-bold">Rozgrzewka: trzy zdania, które ratują</h2>
      <p className="text-sm text-paper/70">Stuknij, posłuchaj i powtórz — jak echo.</p>

      {/* Zdanie jest na przycisku (Echo), pod nim tylko znaczenie — bez
          powtarzania tekstu obok, żeby było jasne, w co stukać. */}
      <div className="flex w-full max-w-xl flex-col gap-3">
        {lines.map((phrase) => (
          <div key={phrase.en} className="flex flex-col items-center gap-1 rounded-2xl bg-white/5 p-3">
            <Echo text={phrase.en} />
            <p className="text-sm text-hero-cyan">
              <span aria-hidden>{phrase.emoji}</span> {phrase.pl}
            </p>
          </div>
        ))}
      </div>

      <BigButton onClick={onNext}>Dalej ▸</BigButton>
    </Card>
  );
}
