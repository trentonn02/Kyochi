// Learning progress store: in-memory mirror of IndexedDB cards + review log writes.
import { addLog, getAllCards, getAllLogs, getSnapshots, putCard, putSnapshot, type Snapshot } from '../storage/store';
import { applyReview, newCard, type SchedulerOptions } from './scheduler';
import { unitLevel, unitScore, type Level } from './mastery';
import type { Card, Direction, Grade, ReviewLog } from './types';
import { cardId } from './types';

type Listener = () => void;

export class ProgressStore {
  private cards = new Map<string, Card>();
  private listeners = new Set<Listener>();
  version = 0;

  async load(): Promise<void> {
    for (const c of await getAllCards()) this.cards.set(c.id, c);
    this.bump();
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private bump() {
    this.version++;
    this.listeners.forEach((l) => l());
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

  /** Create the card when a unit/skill is first introduced (does not count as a review). */
  async ensureCard(unit: string, dir: Direction, now = Date.now()): Promise<Card> {
    const existing = this.get(unit, dir);
    if (existing) return existing;
    const c = newCard(unit, dir, now);
    this.cards.set(c.id, c);
    await putCard(c);
    this.bump();
    return c;
  }

  async answer(unit: string, dir: Direction, grade: Grade, meta: { responseMs: number; scope: string }, opts: SchedulerOptions, now = Date.now()): Promise<Card> {
    const before = this.get(unit, dir) ?? newCard(unit, dir, now);
    const after = applyReview(before, grade, now, opts);
    this.cards.set(after.id, after);
    const log: ReviewLog = {
      ts: now,
      cardId: after.id,
      unit,
      dir,
      grade,
      correct: grade > 1,
      stateBefore: before.state,
      stabilityBefore: before.stability,
      stabilityAfter: after.stability,
      elapsedDays: before.lastReview ? (now - before.lastReview) / 86_400_000 : 0,
      responseMs: meta.responseMs,
      scope: meta.scope,
    };
    await Promise.all([putCard(after), addLog(log)]);
    this.bump();
    return after;
  }

  logs(): Promise<ReviewLog[]> {
    return getAllLogs();
  }
  snapshots(): Promise<Snapshot[]> {
    return getSnapshots();
  }

  /** Record today's mastery distribution (for the history chart). */
  async snapshot(unitCodes: string[], now = Date.now()): Promise<void> {
    let introduced = 0, familiar = 0, mastered = 0, score = 0;
    for (const u of unitCodes) {
      const lv = this.level(u, now);
      if (lv >= 1) introduced++;
      if (lv >= 3) familiar++;
      if (lv >= 5) mastered++;
      score += lv;
    }
    await putSnapshot({ date: localDate(now), introduced, familiar, mastered, score });
  }

  /** Units first introduced today (for the daily new limit), optionally only those of one prefecture. */
  newIntroducedToday(now = Date.now(), pref?: string): number {
    const today = localDate(now);
    let n = 0;
    for (const c of this.cards.values())
      if (c.dir === 'recognize' && localDate(c.firstSeen) === today && (!pref || c.unit.slice(0, 2) === pref)) n++;
    return n;
  }

  async reload(): Promise<void> {
    this.cards.clear();
    await this.load();
  }
}

export function localDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
