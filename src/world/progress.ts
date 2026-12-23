// World mode's learning progress, in a database of its own ("kyouchi-world"). The Japanese progress database, cloud sync,
// backups, tiers and the friend feed never see it. Scheduling and grading are the main mode's (srs/scheduler.ts).
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { studyDay } from '../srs/day';
import { unitLevel, unitScore, type Level } from '../srs/mastery';
import { applyReview, newCard, type SchedulerOptions } from '../srs/scheduler';
import { cardId, type Card, type Direction, type Grade, type ReviewLog } from '../srs/types';

interface Schema extends DBSchema {
  cards: { key: string; value: Card };
  log: { key: number; value: ReviewLog };
  meta: { key: string; value: unknown };
}
let dbp: Promise<IDBPDatabase<Schema>> | null = null;
const store = () =>
  (dbp ??= openDB<Schema>('kyouchi-world', 1, {
    upgrade(d) {
      d.createObjectStore('cards', { keyPath: 'id' });
      d.createObjectStore('log', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('meta');
    },
  }));

/** study time in ms: continent → study day → ms */
export type WorldTime = Record<string, Record<string, number>>;

export class WorldProgress {
  private cards = new Map<string, Card>();
  private listeners = new Set<() => void>();
  private last: { before: Card | undefined; log: ReviewLog } | null = null;
  version = 0;
  time: WorldTime = {};

  constructor(private continentOf: (unit: string) => string | undefined) {}

  async load(): Promise<void> {
    const d = await store();
    for (const c of await d.getAll('cards')) this.cards.set(c.id, c);
    this.time = ((await d.get('meta', 'time')) as WorldTime | undefined) ?? {};
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  private bump() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  get(unit: string, dir: Direction): Card | undefined {
    return this.cards.get(cardId(unit, dir));
  }
  level(unit: string, now = Date.now()): Level {
    return unitLevel(this.get(unit, 'recognize'), this.get(unit, 'locate'), now);
  }
  score(unit: string, now = Date.now()): number {
    return unitScore(this.get(unit, 'recognize'), this.get(unit, 'locate'), now);
  }
  newIntroducedToday(now = Date.now(), continent?: string): number {
    const today = studyDay(now);
    let n = 0;
    for (const c of this.cards.values()) if (c.dir === 'recognize' && studyDay(c.firstSeen) === today && (!continent || this.continentOf(c.unit) === continent)) n++;
    return n;
  }
  async logs(): Promise<ReviewLog[]> {
    return (await store()).getAll('log');
  }

  /** Create the card when a country is first introduced (not a review). */
  async ensureCard(unit: string, dir: Direction, now = Date.now()): Promise<void> {
    if (this.get(unit, dir)) return;
    const c = newCard(unit, dir, now);
    this.cards.set(c.id, c);
    await (await store()).put('cards', c);
    this.bump();
  }

  async answer(unit: string, dir: Direction, grade: Grade, meta: { responseMs: number; scope: string }, opts: SchedulerOptions, now = Date.now()): Promise<void> {
    const had = this.get(unit, dir);
    const before = had ?? newCard(unit, dir, now);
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
    const tx = (await store()).transaction(['cards', 'log'], 'readwrite');
    const [, id] = await Promise.all([tx.objectStore('cards').put(after), tx.objectStore('log').add(log), tx.done]);
    this.last = { before: had, log: { ...log, id: id as number } };
    this.bump();
  }

  canUndo(unit: string, dir: Direction): boolean {
    return this.last?.log.unit === unit && this.last.log.dir === dir;
  }
  /** Take the latest answer back: the card as it was before, the log entry removed. */
  async undoLast(): Promise<boolean> {
    const l = this.last;
    if (!l) return false;
    this.last = null;
    const id = l.log.cardId;
    const tx = (await store()).transaction(['cards', 'log'], 'readwrite');
    if (l.before) this.cards.set(id, l.before);
    else this.cards.delete(id);
    await Promise.all([l.before ? tx.objectStore('cards').put(l.before) : tx.objectStore('cards').delete(id), tx.objectStore('log').delete(l.log.id!), tx.done]);
    this.bump();
    return true;
  }

  /** Back to never studied; study time and the review log stay (like resetting a prefecture). */
  async reset(continent: string): Promise<void> {
    const ids = [...this.cards.values()].filter((c) => this.continentOf(c.unit) === continent).map((c) => c.id);
    ids.forEach((id) => this.cards.delete(id));
    this.last = null;
    const tx = (await store()).transaction('cards', 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
    this.bump();
  }

  addTime(continent: string, ms: number, now = Date.now()) {
    const days = (this.time[continent] ??= {});
    const d = studyDay(now);
    days[d] = (days[d] ?? 0) + ms;
  }
  async saveTime(): Promise<void> {
    await (await store()).put('meta', this.time, 'time');
  }
}
