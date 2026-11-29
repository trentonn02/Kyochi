// Card scheduling: Anki-style learning steps on top of the FSRS memory model.
import { nextInterval, retrievability, updateMemory } from './fsrs';
import type { Card, Direction, Grade } from './types';
import { cardId } from './types';

const MIN = 60_000;
const DAY = 86_400_000;
export const LEARNING_STEPS_MIN = [1, 10];
export const RELEARNING_STEPS_MIN = [10];

export interface SchedulerOptions {
  desiredRetention: number; // e.g. 0.9
  maxIntervalDays: number;
  fuzz: boolean;
}
export const DEFAULT_OPTIONS: SchedulerOptions = { desiredRetention: 0.9, maxIntervalDays: 3650, fuzz: true };

export function newCard(unit: string, dir: Direction, now: number): Card {
  return {
    id: cardId(unit, dir),
    unit,
    dir,
    state: 'new',
    step: 0,
    stability: 0,
    difficulty: 0,
    due: now,
    lastReview: null,
    firstSeen: now,
    reps: 0,
    lapses: 0,
    correct: 0,
    incorrect: 0,
    streak: 0,
    intervalDays: 0,
  };
}

/** Deterministic ±5% fuzz (per card+reps) so that reviews introduced together spread out. */
function fuzzDays(days: number, seed: string): number {
  if (days < 2.5) return days;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const f = ((h >>> 0) / 0xffffffff) * 0.1 - 0.05;
  return days * (1 + f);
}

function reviewInterval(card: Card, stability: number, o: SchedulerOptions): number {
  let d = Math.max(1, nextInterval(stability, o.desiredRetention));
  if (o.fuzz) d = fuzzDays(d, card.id + card.reps);
  return Math.min(o.maxIntervalDays, Math.round(d));
}

/** Apply an answer to a card. Returns the updated card (pure). */
export function applyReview(card: Card, grade: Grade, now: number, o: SchedulerOptions = DEFAULT_OPTIONS): Card {
  // Extra practice on the same day: only the first correct same-day answer of a learned (review) card strengthens
  // it. Later correct repeats that day are counted but leave memory strength and the schedule untouched, so
  // answering a place over and over can't inflate its learning stage. Wrong answers always count in full.
  const sameDay = card.lastReview != null && now - card.lastReview < DAY;
  const today = new Date(now).toDateString();
  if (card.state === 'review' && sameDay && grade > 1 && card.boostDay === today) {
    return { ...card, reps: card.reps + 1, correct: card.correct + 1, streak: card.streak + 1 };
  }
  const mem = updateMemory(card, grade, now);
  const c: Card = { ...card, stability: mem.stability, difficulty: mem.difficulty, lastReview: now, reps: card.reps + 1 };
  const ok = grade > 1;
  if (ok) {
    c.correct++;
    c.streak++;
  } else {
    c.incorrect++;
    c.streak = 0;
  }

  const toReview = () => {
    c.state = 'review';
    c.step = 0;
    c.intervalDays = reviewInterval(c, c.stability, o);
    c.due = now + c.intervalDays * DAY;
  };

  switch (card.state) {
    case 'new':
    case 'learning': {
      const steps = LEARNING_STEPS_MIN;
      if (!ok) {
        c.state = 'learning';
        c.step = 0;
        c.due = now + steps[0] * MIN;
        c.intervalDays = 0;
      } else if (grade === 4) {
        toReview();
      } else {
        const next = card.state === 'new' ? 1 : card.step + 1; // a correct first answer completes step 0
        if (next >= steps.length) toReview();
        else {
          c.state = 'learning';
          c.step = next;
          c.due = now + steps[next] * MIN;
          c.intervalDays = 0;
        }
      }
      break;
    }
    case 'review': {
      if (!ok) {
        c.lapses++;
        c.state = 'relearning';
        c.step = 0;
        c.due = now + RELEARNING_STEPS_MIN[0] * MIN;
        c.intervalDays = 0;
      } else {
        toReview();
        if (sameDay) c.boostDay = today; // this was today's one same-day boost
      }
      break;
    }
    case 'relearning': {
      if (!ok) {
        c.step = 0;
        c.due = now + RELEARNING_STEPS_MIN[0] * MIN;
      } else if (card.step + 1 >= RELEARNING_STEPS_MIN.length) toReview();
      else {
        c.step = card.step + 1;
        c.due = now + RELEARNING_STEPS_MIN[c.step] * MIN;
      }
      break;
    }
  }
  return c;
}

/** Current probability of recall (0 for never-reviewed cards). */
export function currentRetrievability(card: Card | undefined, now: number): number {
  if (!card || card.reps === 0 || card.lastReview == null) return 0;
  return retrievability((now - card.lastReview) / DAY, card.stability);
}

/** Grade an answer from correctness and context. */
export function gradeAnswer(correct: boolean, opts: { hinted?: boolean; responseMs: number; dir: Direction }): Grade {
  if (!correct) return 1;
  if (opts.hinted) return 2;
  const slow = opts.dir === 'locate' ? 25_000 : 15_000;
  if (opts.responseMs > slow) return 2;
  return 3;
}
