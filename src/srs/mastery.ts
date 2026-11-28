// Mastery classification. Distinguishes exposure, familiarity and demonstrated long-term retention.
// A unit can never be "mastered" after a single correct answer: level 5 requires both skills to have
// FSRS stability ≥ 30 days AND current recall probability ≥ 0.85.
import { currentRetrievability } from './scheduler';
import type { Card } from './types';

export type Level = 0 | 1 | 2 | 3 | 4 | 5;

export function cardLevel(c: Card | undefined, now: number): Level {
  if (!c || c.reps === 0) return 0;
  if (c.state === 'new' || c.state === 'learning' || c.state === 'relearning') return 1;
  const s = c.stability;
  const r = currentRetrievability(c, now);
  let lv: Level = s >= 30 ? 5 : s >= 10 ? 4 : s >= 3 ? 3 : 2;
  if (lv === 5 && r < 0.85) lv = 4;
  if (r < 0.6 && lv > 2) lv = (lv - 1) as Level; // overdue memories are shown as fading
  return lv;
}

/**
 * Unit level from its two independent skills. Recognition alone can reach at most level 2 ("developing");
 * higher levels require the harder skill (locating it on the map) as well.
 */
export function unitLevel(rec: Card | undefined, loc: Card | undefined, now: number): Level {
  const r = cardLevel(rec, now);
  if (r === 0) return loc && loc.reps > 0 ? (Math.min(cardLevel(loc, now), 1) as Level) : 0;
  if (!loc || loc.reps === 0) return Math.min(r, 2) as Level;
  return Math.min(r, cardLevel(loc, now)) as Level;
}

/** Continuous mastery score in [0,1] for rankings: recall probability weighted by memory maturity. */
export function cardScore(c: Card | undefined, now: number): number {
  if (!c || c.reps === 0) return 0;
  const r = currentRetrievability(c, now);
  const maturity = Math.min(1, Math.log1p(c.stability) / Math.log1p(60));
  return r * (0.25 + 0.75 * maturity);
}
export function unitScore(rec: Card | undefined, loc: Card | undefined, now: number): number {
  return 0.45 * cardScore(rec, now) + 0.55 * cardScore(loc, now);
}

export const LEVEL_COLORS = ['#fbf9f3', '#f6eec0', '#e9edb9', '#d6e8ae', '#bcdca6', '#9ccb92'] as const;
export const LEVEL_STROKES = ['#d8d1c1', '#e2d48f', '#cdd38c', '#b5cc86', '#98bf83', '#7aae72'] as const;
