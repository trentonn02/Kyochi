// Learning progress store: in-memory mirror of IndexedDB cards + review log writes.
import { addLog, deleteLog, getAllCards, getAllLogs, getSnapshots, noteUndoneLog, putCard, putCards, putSnapshot, type Snapshot } from '../storage/store';
import { applyReview, newCard, type SchedulerOptions } from './scheduler';
import { unitLevel, unitScore, type Level } from './mastery';
import type { Card, Direction, Grade, ReviewLog } from './types';
import { cardId } from './types';
import { studyDay } from './day';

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
    if (existing && isResetCard(existing)) {
      // a reset place introduced again: it counts as new today
      const c = { ...existing, firstSeen: now, due: now, updatedAt: now };
      this.cards.set(c.id, c);
      await putCard(c);
      this.bump();
      return c;
    }
    if (existing) return existing;
    const c = newCard(unit, dir, now);
    this.cards.set(c.id, c);
    await putCard(c);
    this.bump();
    return c;
  }

  async answer(unit: string, dir: Direction, grade: Grade, meta: { responseMs: number; scope: string }, opts: SchedulerOptions, now = Date.now()): Promise<Card> {
    const had = this.get(unit, dir);
    const before = !had ? newCard(unit, dir, now) : isResetCard(had) ? { ...had, firstSeen: now } : had;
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
    const [, logId] = await Promise.all([putCard(after), addLog(log)]);
    this.last = { before, log: { ...log, id: logId } };
    this.bump();
    return after;
  }

  /** The most recent answer, as long as it can still be undone. */
  private last: { before: Card; log: ReviewLog } | null = null;

  /** Can the latest answer (for this card) still be undone? */
  canUndo(unit: string, dir: Direction): boolean {
    return this.last?.log.unit === unit && this.last.log.dir === dir;
  }

  /**
   * Undo the latest answer: the card goes back to exactly how it was before (schedule, stability, counts) and the
   * review log entry is removed. The card is stamped so cloud sync treats the restored version as the newest one.
   */
  async undoLast(now = Date.now()): Promise<boolean> {
    const l = this.last;
    if (!l) return false;
    this.last = null;
    const restored: Card = { ...l.before, updatedAt: now };
    this.cards.set(restored.id, restored);
    await Promise.all([putCard(restored), deleteLog(l.log.id!), noteUndoneLog(l.log)]);
    this.bump();
    return true;
  }

  /**
   * Reset a prefecture to "never studied": every card of its places goes back to a fresh new card. The review log is
   * kept (time studied, number of reviews, the calendar). The fresh cards are stamped now, so cloud sync carries the
   * reset to the other devices (newest change wins) instead of bringing the old cards back.
   */
  async resetPref(pref: string, now = Date.now()): Promise<number> {
    const fresh: Card[] = [];
    for (const c of this.cards.values())
      if (c.unit.slice(0, 2) === pref && !isResetCard(c)) fresh.push({ ...newCard(c.unit, c.dir, now), firstSeen: 0, updatedAt: now });
    if (!fresh.length) return 0;
    for (const c of fresh) this.cards.set(c.id, c);
    if (this.last && this.last.log.unit.slice(0, 2) === pref) this.last = null;
    await putCards(fresh);
    this.bump();
    return fresh.length;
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
    this.last = null;
    await this.load();
  }
}

/** a card put back to "never studied" by a prefecture reset (no answers, never introduced) */
const isResetCard = (c: Card) => c.reps === 0 && !c.firstSeen;

/** The study day (YYYY-MM-DD) of a moment: in the chosen time zone, starting at the chosen hour (see day.ts). */
export const localDate = studyDay;
