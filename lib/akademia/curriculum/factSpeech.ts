/**
 * Jak lektor czyta działanie z tabliczki (prośba rodzica 2026-12-31):
 *  - na starcie ekranu pytanie pełnym zdaniem, jak w szkole:
 *    „What is three times four?”;
 *  - po odpowiedzi całe równanie: „Three times four equals twelve.”;
 *    przy dzieleniu: „Twelve divided by three equals four.”
 *
 * Nagrania: public/audio/akademia/(alice|george/)facts-q|facts-eq/<a>x<b>.mp3
 * (scripts/akademia/generate-audio.mjs i generate-eleven.mjs). Generatory
 * czytają ten plik z Node — tylko importy z curriculum.
 */

import { numberToWords } from "./numbers";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** „What is three times four?” */
export function factQuestionEn(a: number, b: number): string {
  return `What is ${numberToWords(a)} times ${numberToWords(b)}?`;
}

/** „Three times four equals twelve.” */
export function factEqualsEn(a: number, b: number): string {
  return `${capital(numberToWords(a))} times ${numberToWords(b)} equals ${numberToWords(a * b)}.`;
}

/** „Twelve divided by three equals four.” — zdanie po odpowiedzi przy dzieleniu. */
export function divisionEqualsEn(total: number, divisor: number): string {
  return `${capital(numberToWords(total))} divided by ${numberToWords(divisor)} equals ${numberToWords(total / divisor)}.`;
}
