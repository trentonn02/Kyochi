// FSRS-5 memory model (Free Spaced Repetition Scheduler, as used by Anki ≥ 23.10).
// Default parameters from the FSRS-5 reference implementation; formulas follow the published algorithm.
import type { Card, Grade } from './types';

export const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698,
  0.2315, 2.9898, 0.51655, 0.6621,
];
const DECAY = -0.5;
const FACTOR = 19 / 81; // so that R(S, S) = 0.9
const DAY = 86_400_000;

const clampD = (d: number) => Math.min(10, Math.max(1, d));

/** Probability of recall after t days for stability S. */
export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

/** Interval (days) at which recall probability falls to the desired retention. */
export function nextInterval(stability: number, desiredRetention: number): number {
  return (stability / FACTOR) * (Math.pow(desiredRetention, 1 / DECAY) - 1);
}

export function initStability(g: Grade): number {
  return Math.max(W[g - 1], 0.1);
}
export function initDifficulty(g: Grade): number {
  return clampD(W[4] - Math.exp(W[5] * (g - 1)) + 1);
}
function nextDifficulty(d: number, g: Grade): number {
  const delta = -W[6] * (g - 3);
  const dPrime = d + (delta * (10 - d)) / 9; // linear damping
  return clampD(W[7] * initDifficulty(4) + (1 - W[7]) * dPrime); // mean reversion
}
function recallStability(d: number, s: number, r: number, g: Grade): number {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
}
function forgetStability(d: number, s: number, r: number): number {
  const sf = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
  return Math.min(sf, s);
}
function shortTermStability(s: number, g: Grade): number {
  return s * Math.exp(W[17] * (g - 3 + W[18]));
}

/** Update the memory state (S, D) of a card for a review at `now`. Pure function. */
export function updateMemory(card: Pick<Card, 'stability' | 'difficulty' | 'lastReview' | 'reps'>, g: Grade, now: number): { stability: number; difficulty: number; elapsedDays: number; r: number } {
  if (card.reps === 0 || card.lastReview == null || card.stability <= 0) {
    return { stability: initStability(g), difficulty: initDifficulty(g), elapsedDays: 0, r: 0 };
  }
  const elapsedDays = Math.max(0, (now - card.lastReview) / DAY);
  const r = retrievability(elapsedDays, card.stability);
  const difficulty = nextDifficulty(card.difficulty, g);
  let stability: number;
  if (elapsedDays < 1) stability = shortTermStability(card.stability, g); // same-day review
  else if (g === 1) stability = forgetStability(card.difficulty, card.stability, r);
  else stability = recallStability(card.difficulty, card.stability, r, g);
  return { stability: Math.max(0.05, stability), difficulty, elapsedDays, r };
}
