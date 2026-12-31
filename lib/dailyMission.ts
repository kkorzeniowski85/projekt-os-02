/**
 * „Misja na dziś" połączonej Ligi: cztery kroki, razem ok. 15 minut.
 *
 *  1. Dźwięki — krok misji dawnej Ligi Dźwięków, ta sama logika co na jej
 *     stronie głównej: dźwięk z recommendNext, a obok słowa i zwroty z
 *     recommendNextTopic. Krok zalicza dzisiejsza sesja dźwięku ALBO słów.
 *     Gdy wszystkie dźwięki są opanowane (recommendNext: „all-done"), krokiem
 *     są od razu słowa.
 *  2. Mówienie — Rozmowa z bohaterem (speakingStep), w każdej misji.
 *  3. Tabliczka — pierwszy krok misji Akademii (lib/akademia/mission.ts):
 *     lekcja „Liczymy co N", gdy misja Akademii ją stawia (zasada „lekcja
 *     przed nowymi faktami"), a inaczej codzienny trening. Stan „zrobione"
 *     liczy mission.ts, bez zmian.
 *  4. Dział Akademii, który najdłużej czekał (matematyka, czytanie, język
 *     klasy). Doszedł 2026-12-31, na prośbę rodzica o dłuższą lekcję dnia:
 *     trzy kroki zajmowały dziecku ok. 9 minut.
 *
 * Po misji dziecko może poprosić o kolejną, krótszą lekcję — lib/extraLessons.ts.
 * Zastąpiła krok „dla chętnych” (więcej czytania, decyzja rodzica z
 * 24.09.2026); czytanie jest teraz pierwszym krokiem tamtych lekcji (moreReading).
 *
 * Tu jest tylko rama: oba silniki liczą swoje rekomendacje jak dotąd, a ten
 * moduł wybiera z nich kroki. Bez dat i odliczania — to ekran dziecka.
 */

import { isTalkSession, SPOKEN_FOR_STEP, spokenToday } from "@/lib/progress/talk";
import { dailyMission as akademiaMission, type MissionStep as AkademiaStep } from "@/lib/akademia/mission";
import type { ProgressState as AkademiaState } from "@/lib/akademia/progress/types";
import { bookOfSession, suggestedBook } from "@/lib/books/progress";
import { getSound } from "@/lib/curriculum/sounds";
import { getTopic } from "@/lib/curriculum/vocab";
import { recommendNext, recommendNextTopic, RULES } from "@/lib/progress/rules";
import { trackOf, type ProgressState as LigaState, type SessionRecord } from "@/lib/progress/types";

export type MissionStepView = {
  emoji: string;
  title: string;
  /** Angielski fragment tytułu (grafem) — font czytelniczy. */
  titleReading?: string;
  subtitle: string;
  href: string;
  done: boolean;
  /** Druga droga do zaliczenia kroku (krok 1: słowa zamiast dźwięku). */
  alternative?: { label: string; href: string };
  /** Podpowiedź dla rodzica pod krokiem (tekst rekomendacji Ligi). */
  note?: string;
};

export type Mission = {
  /** 1: Dźwięki, 2: mówienie, 3: Tabliczka, 4: dział Akademii. */
  steps: MissionStepView[];
  /** Wszystkie kroki zrobione dziś. */
  done: boolean;
};

function isToday(ts: number, now: number): boolean {
  return new Date(ts).toDateString() === new Date(now).toDateString();
}

/**
 * Sesja Dźwięków, która naprawdę coś zrobiła — przerwana po dwóch zadaniach
 * nie odhacza misji (ten sam próg co w Akademii: RULES.minScoredForStatus).
 * Liczą się też zadania mówione bez oceny (tryb z rodzicem), bo te nie
 * wchodzą do `scored`, a sesja z nimi jest pełną pracą.
 */
function ligaSessionCounts(state: LigaState, session: SessionRecord): boolean {
  if (session.scored >= RULES.minScoredForStatus) return true;
  const track = trackOf(session);
  const tasks = state.attempts.filter(
    (attempt) =>
      attempt.soundId === session.soundId &&
      trackOf(attempt) === track &&
      attempt.ts >= session.startedTs &&
      attempt.ts <= session.endedTs,
  ).length;
  return tasks >= RULES.minScoredForStatus;
}

/** Zaliczone sesje Ligi od podanej chwili — kroki kolejnej lekcji (lib/extraLessons.ts). */
export function countedSessions(state: LigaState, since: number): SessionRecord[] {
  return state.sessions.filter((session) => session.endedTs > since && ligaSessionCounts(state, session));
}

/** Dzisiejsze sesje Ligi, które naprawdę coś zrobiły (dźwięki i słowa), od najnowszej. */
function countedToday(state: LigaState, now: number): SessionRecord[] {
  return state.sessions
    .filter((session) => isToday(session.endedTs, now) && ligaSessionCounts(state, session))
    .sort((a, b) => b.endedTs - a.endedTs);
}

/**
 * Sesja, która zaliczyła krok 1: pierwsza dzisiejsza zaliczona sesja Ligi poza
 * książeczkami. Książeczka to „więcej czytania” (kolejna lekcja), nie lekcja dnia.
 */
function stepSessionOf(state: LigaState, now: number): SessionRecord | undefined {
  // Rozmowa to osobny krok misji (mówienie), nie lekcja dźwięków.
  const lessons = countedToday(state, now).filter(
    (session) => bookOfSession(state, session) === null && !isTalkSession(session) && session.soundId !== "dyktando",
  );
  return lessons[lessons.length - 1];
}

function soundsStep(state: LigaState, now: number): MissionStepView {
  const doneToday = stepSessionOf(state, now);

  // Zrobione dziś zostaje na liście z ✅ — pierwsza zaliczona sesja dnia (to
  // ona odhaczyła krok; kolejne sesje dźwięków go nie zmieniają).
  if (doneToday) {
    if (trackOf(doneToday) === "vocab" && doneToday.soundId === "review") {
      return {
        emoji: "🔁",
        title: "Powtórka słówek",
        subtitle: "Dźwięki · słowa i zwroty",
        href: "/powtorka",
        done: true,
      };
    }
    if (trackOf(doneToday) === "vocab") {
      return {
        emoji: "💬",
        title: `Słowa: ${getTopic(doneToday.soundId)?.titlePl ?? doneToday.soundId}`,
        subtitle: "Dźwięki · słowa i zwroty",
        href: `/slownictwo/${doneToday.soundId}`,
        done: true,
      };
    }
    return {
      emoji: "🔤",
      title: "Dźwięk",
      titleReading: getSound(doneToday.soundId)?.grapheme ?? doneToday.soundId,
      subtitle: "Dźwięki · czytanie",
      href: `/sesja/${doneToday.soundId}`,
      done: true,
    };
  }

  const recommendation = recommendNext(state, now);
  const topicRecommendation = recommendNextTopic(state, now);
  const topicTitle = getTopic(topicRecommendation.topicId)?.titlePl ?? topicRecommendation.topicId;
  const sound = getSound(recommendation.soundId);

  if (recommendation.reason === "all-done" || !sound) {
    return {
      emoji: "💬",
      title: `Słowa: ${topicTitle}`,
      subtitle: "Dźwięki · słowa i zwroty",
      href: `/slownictwo/${topicRecommendation.topicId}`,
      done: false,
      note: topicRecommendation.labelPl,
    };
  }

  const how =
    recommendation.reason === "repeat-hard"
      ? "powtórka"
      : recommendation.reason === "refresh"
        ? "przypomnij sobie"
        : recommendation.reason === "continue"
          ? "dokończ"
          : "nowy dźwięk";
  return {
    emoji: "🔤",
    title: "Dźwięk",
    titleReading: sound.grapheme,
    subtitle: `Dźwięki · ${how}${sound.variantNote ? ` · ${sound.variantNote}` : ""}`,
    href: `/sesja/${recommendation.soundId}`,
    done: false,
    alternative: { label: `albo słowa: ${topicTitle}`, href: `/slownictwo/${topicRecommendation.topicId}` },
    note: recommendation.labelPl,
  };
}

/**
 * Więcej czytania po dzisiejszej lekcji dźwięków: nieprzeczytana książeczka na
 * poziomie dziecka, a gdy takiej nie ma — to, co Liga poleca teraz
 * (recommendNext), zwykle następny dźwięk. Null: wszystko opanowane.
 */
export function moreReading(state: LigaState, now: number): MissionStepView | null {
  // Najpierw książeczka na poziomie dziecka, której jeszcze
  // nie doczytało — cała historyjka to lepsze „więcej czytania” niż druga
  // lekcja tego samego dnia. Gdy wszystkie odblokowane są przeczytane, wraca
  // drugi dźwięk.
  const book = suggestedBook(state);
  if (book) {
    return {
      emoji: "📖",
      title: "Książeczka",
      titleReading: book.titleEn,
      subtitle: "Dźwięki · więcej czytania",
      href: `/ksiazeczki/${book.id}`,
      done: false,
      note: "Przeczytaj sam, potem sprawdź nagraniem.",
    };
  }

  const recommendation = recommendNext(state, now);
  const sound = getSound(recommendation.soundId);
  if (recommendation.reason === "all-done" || !sound) return null;
  const title =
    recommendation.reason === "new-sound"
      ? "Jeszcze jeden dźwięk"
      : recommendation.reason === "continue"
        ? "Dokończ"
        : recommendation.reason === "refresh"
          ? "Przypomnij sobie"
          : "Powtórka";
  return {
    emoji: "📖",
    title,
    titleReading: sound.grapheme,
    subtitle: "Dźwięki · więcej czytania",
    href: `/sesja/${recommendation.soundId}`,
    done: false,
    note: recommendation.labelPl,
  };
}

/**
 * Mówienie — w KAŻDEJ misji dnia (prośba rodzica 2026-11-22). Zaliczają je
 * trzy odpowiedzi mówione dzisiaj: Rozmowa z bohaterem albo kwestie dziecka
 * w scenkach („Twoja kolej”).
 */
export function speakingStep(state: LigaState, now: number): MissionStepView {
  const done = spokenToday(state, now) >= SPOKEN_FOR_STEP;
  return {
    emoji: "🙋",
    title: "Rozmowa z bohaterem",
    subtitle: done ? "Mówienie · po angielsku" : "Mówienie · odpowiadasz na głos",
    href: "/rozmowa",
    done,
  };
}

function fromAkademia(step: AkademiaStep): MissionStepView {
  return {
    emoji: step.emoji,
    title: step.title,
    subtitle: step.subtitle,
    href: step.href,
    done: step.done,
  };
}

export function combinedMission(liga: LigaState, akademia: AkademiaState, now = Date.now()): Mission {
  const akademiaSteps = akademiaMission(akademia, now);
  // mission.ts: najpierw lekcja (gdy jest), potem trening — oba z działu
  // tabliczki; pierwszy z nich to krok 3, a krok 4 to dział poza tabliczką.
  const tables = akademiaSteps.find((step) => step.module === "tables");

  const sounds = soundsStep(liga, now);
  const steps = [sounds, speakingStep(liga, now)];
  if (tables) steps.push(fromAkademia(tables));
  const department = akademiaSteps.find((step) => step.module !== "tables");
  if (department) steps.push(fromAkademia(department));
  return {
    steps,
    done: steps.every((step) => step.done),
  };
}
