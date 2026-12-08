/** Two independent skills per learning unit:
 *  - recognize: shown a highlighted location → choose its name (4 options)      [Question type B]
 *  - locate:    shown a name → click its territory on the map                    [Question type A]
 */
export type Direction = 'recognize' | 'locate';
export const DIRECTIONS: Direction[] = ['recognize', 'locate'];

export type CardState = 'new' | 'learning' | 'review' | 'relearning';
/** FSRS grades: 1 Again, 2 Hard, 3 Good, 4 Easy */
export type Grade = 1 | 2 | 3 | 4;

export interface Card {
  id: string; // `${unit}|${dir}`
  unit: string; // administrative code
  dir: Direction;
  state: CardState;
  step: number; // index into learning/relearning steps
  stability: number; // days (FSRS S)
  difficulty: number; // 1..10 (FSRS D)
  due: number; // epoch ms
  lastReview: number | null;
  firstSeen: number;
  reps: number; // total reviews
  lapses: number; // review → forgotten
  correct: number;
  incorrect: number;
  streak: number; // consecutive correct
  intervalDays: number; // current scheduled interval
  /** study day (YYYY-MM-DD, see day.ts; older versions: Date#toDateString) on which a same-day correct review last
   *  strengthened this card */
  boostDay?: string;
  /** highest stability (days) this skill has had as a learned (review) card */
  peakStability?: number;
  /** forgotten after being well learned (not after a long dormant gap): the stability to recover from (see applyReview) */
  recoverFrom?: number;
  /** set when the card was changed without a review (an undone answer), so cloud sync sees the change as new */
  updatedAt?: number;
}

export interface ReviewLog {
  id?: number;
  ts: number;
  cardId: string;
  unit: string;
  dir: Direction;
  grade: Grade;
  correct: boolean;
  stateBefore: CardState;
  stabilityBefore: number;
  stabilityAfter: number;
  elapsedDays: number;
  responseMs: number;
  scope: string;
}

export const cardId = (unit: string, dir: Direction) => `${unit}|${dir}`;
