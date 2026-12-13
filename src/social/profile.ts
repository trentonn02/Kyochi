// Shared profiles: a signed-in learner can publish a read-only copy of their progress and travel log under a random
// code; anyone who has the code can look at it (Social tab). Nothing else of the account is readable by others.
//
// Cloud layout (see firestore.rules):
//   profiles/{CODE}                 { uid, name, progress, travel, updatedAt }   — public card
//   profiles/{CODE}/data/progress   { uid, data: JSON (ProgressShare), updatedAt } — only while progress is shared
//   profiles/{CODE}/data/travel     { uid, data: JSON (TravelShare), updatedAt }   — only while the travel log is shared
// Notes (place notes, travel notes) are never published.
import { unitLevel, unitScore, type Level } from '../srs/mastery';
import type { Card, CardState, Direction } from '../srs/types';
import { cardId } from '../srs/types';
import type { Snapshot } from '../storage/store';
import type { StudyTime } from '../stats/studyTime';
import type { DayCounts } from '../stats/stats';
import type { TravelColors, TravelStatus } from '../travel/travel';
import type { FeedEvent, Milestones } from './milestones';

/** code alphabet: no 0/O, 1/I/L (easy to read out and type) */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export function newProfileCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** "K7QM3XPA" → "K7QM-3XPA" (display only) */
export const formatCode = (c: string) => (c.length === CODE_LENGTH ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

/** Whatever was typed or pasted → a code, or null if it can't be one. */
export function parseCode(s: string): string | null {
  const c = s.toUpperCase().replace(/[\s\-_]/g, '');
  return c.length === CODE_LENGTH && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
}

export const MAX_NAME = 24;
export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** the public card of a profile */
export interface ProfileCard {
  code: string;
  name: string;
  progress: boolean;
  travel: boolean;
  updatedAt: number;
}

// ---------------------------------------------------------------- progress

const STATES: CardState[] = ['new', 'learning', 'review', 'relearning'];
/** card → [state, stability, difficulty, due (s), last review (s, 0 = never), reps, correct, incorrect, lapses] */
type PackedCard = [number, number, number, number, number, number, number, number, number];

export interface ProgressShare {
  v: 1;
  /** cards studied at least once, keyed by card id */
  cards: Record<string, PackedCard>;
  /** answers per study day and prefecture: day → pref → [answers, correct] */
  days: Record<string, Record<string, [number, number]>>;
  /** study time: day → pref → ms */
  time: StudyTime;
  /** daily mastery snapshots (history chart): [date, introduced, familiar, mastered] */
  snaps: [string, number, number, number][];
  activePrefs: string[];
  /** friend feed: milestones reached so far, and the latest events (newest first) — see milestones.ts */
  ms?: Milestones;
  ev?: FeedEvent[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function packCard(c: Card): PackedCard {
  return [
    Math.max(0, STATES.indexOf(c.state)),
    r2(c.stability),
    Math.round(c.difficulty * 10) / 10,
    Math.round(c.due / 1000),
    c.lastReview ? Math.round(c.lastReview / 1000) : 0,
    c.reps,
    c.correct,
    c.incorrect,
    c.lapses,
  ];
}

export function unpackCard(id: string, p: PackedCard): Card {
  const [unit, d] = id.split('|');
  const dir = d as Direction;
  return {
    id,
    unit,
    dir,
    state: STATES[p[0]] ?? 'review',
    step: 0,
    stability: p[1],
    difficulty: p[2],
    due: p[3] * 1000,
    lastReview: p[4] ? p[4] * 1000 : null,
    firstSeen: p[4] ? p[4] * 1000 : 0,
    reps: p[5],
    correct: p[6],
    incorrect: p[7],
    lapses: p[8],
    streak: 0,
    intervalDays: 0,
  };
}

/** how far back a shared profile's daily figures go */
export const SHARE_DAYS = 400;

/** Days on or after `from` (YYYY-MM-DD) only. */
export function recentDays<T>(rec: Record<string, T>, from: string): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [d, v] of Object.entries(rec)) if (d >= from) out[d] = v;
  return out;
}

export function snapsForShare(snaps: Snapshot[]): ProgressShare['snaps'] {
  return [...snaps]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-120)
    .map((s) => [s.date, s.introduced, s.familiar, s.mastered]);
}

/**
 * Someone else's progress, read-only: answers the same questions as the app's own progress store (get / level /
 * score), so the Progress screen can show it unchanged.
 */
export class SharedProgress {
  readonly version = 0;
  private cards = new Map<string, Card>();
  constructor(readonly share: ProgressShare) {
    for (const [id, p] of Object.entries(share.cards ?? {})) if (Array.isArray(p)) this.cards.set(id, unpackCard(id, p));
  }
  get(unit: string, dir: Direction): Card | undefined {
    return this.cards.get(cardId(unit, dir));
  }
  all(): Card[] {
    return [...this.cards.values()];
  }
  level(unit: string, now = Date.now()): Level {
    return unitLevel(this.get(unit, 'recognize'), this.get(unit, 'locate'), now);
  }
  score(unit: string, now = Date.now()): number {
    return unitScore(this.get(unit, 'recognize'), this.get(unit, 'locate'), now);
  }
  subscribe(): () => void {
    return () => {};
  }
  /** answers per day within some prefectures */
  dayCounts(prefs: Set<string>): DayCounts {
    const m: DayCounts = new Map();
    for (const [day, byPref] of Object.entries(this.share.days ?? {})) {
      let n = 0, ok = 0;
      for (const [p, v] of Object.entries(byPref)) if (prefs.has(p) && Array.isArray(v)) (n += v[0]), (ok += v[1]);
      if (n) m.set(day, { n, ok });
    }
    return m;
  }
  snapshots(): Snapshot[] {
    return (this.share.snaps ?? []).map(([date, introduced, familiar, mastered]) => ({ date, introduced, familiar, mastered, score: 0 }));
  }
}

// ---------------------------------------------------------------- travel log

const TRAVEL_CODES: Record<TravelStatus, string> = { lived: 'l', stayed: 's', walked: 'w', passed: 'p' };
const TRAVEL_FROM: Record<string, TravelStatus> = { l: 'lived', s: 'stayed', w: 'walked', p: 'passed' };

export interface TravelShare {
  v: 1;
  /** municipality code → l / s / w / p */
  status: Record<string, string>;
  colors: TravelColors;
}

export function packTravel(status: Map<string, TravelStatus>, colors: TravelColors): TravelShare {
  const out: Record<string, string> = {};
  for (const [c, s] of status) out[c] = TRAVEL_CODES[s];
  return { v: 1, status: out, colors };
}

/** Someone else's travel log, read-only (same shape the travel-log screen reads). */
export class SharedTravel {
  readonly status = new Map<string, TravelStatus>();
  readonly noted = new Set<string>();
  constructor(readonly share: TravelShare) {
    for (const [c, s] of Object.entries(share.status ?? {})) if (TRAVEL_FROM[s]) this.status.set(c, TRAVEL_FROM[s]);
  }
  get(code: string): TravelStatus | null {
    return this.status.get(code) ?? null;
  }
}
