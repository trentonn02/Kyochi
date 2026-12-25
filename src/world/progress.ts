// World mode's learning progress, in a database of its own (store.ts). The Japanese progress database, backups, tiers and
// the friend feed never see it; cloud sync keeps it in a collection of its own (sync.ts). Scheduling and grading are the
// main mode's (srs/scheduler.ts).
import { studyDay } from '../srs/day';
import { unitLevel, unitScore, type Level } from '../srs/mastery';
import { applyReview, newCard, type SchedulerOptions } from '../srs/scheduler';
import { cardId, type Card, type Direction, type Grade, type ReviewLog } from '../srs/types';
import { cardTime } from '../sync/merge';
import { requestSync } from '../sync/sync';
import { worldStore, type RemoteChange, type WorldStore, type WorldTime } from './store';

/** a card put back to "never studied" by a reset (kept, dated, so sync carries the reset to other devices) */
const isResetCard = (c: Card) => c.reps === 0 && !c.firstSeen;
/** like the main mode: about a minute after studying */
const syncSoon = () => requestSync(60_000);

export class WorldProgress {
  private cards = new Map<string, Card>();
  private listeners = new Set<() => void>();
  private last: { before: Card; log: ReviewLog } | null = null;
  /** this device's study time, and the other devices' */
  private time: WorldTime = {};
  private others: Record<string, WorldTime> = {};
  version = 0;

  constructor(private continentOf: (unit: string) => string | undefined, private store: WorldStore = worldStore) {}

  async load(): Promise<void> {
    this.store.onRemote(this.onRemote);
    const [cards, time, others] = await Promise.all([this.store.cards(), this.store.time(), this.store.others()]);
    for (const c of cards) this.take(c);
    this.time = time;
    this.others = others;
  }
  private take(c: Card) {
    const mine = this.cards.get(c.id);
    if (!mine || cardTime(c) >= cardTime(mine)) this.cards.set(c.id, c);
  }
  /** progress arrived from another device or an imported file (or everything was erased) */
  private onRemote = (r: RemoteChange) => {
    if (r.erased) {
      this.cards.clear();
      this.last = null;
      this.time = {};
      this.others = {};
    }
    for (const c of r.cards ?? []) {
      this.take(c);
      if (this.last?.log.cardId === c.id) this.last = null; // studied elsewhere since: nothing to take back
    }
    if (r.time) this.time = r.time;
    if (r.others) this.others = r.others;
    this.bump();
  };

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
  logs(): Promise<ReviewLog[]> {
    return this.store.logs();
  }

  /** Create the card when a country is first introduced (not a review). */
  async ensureCard(unit: string, dir: Direction, now = Date.now()): Promise<void> {
    const had = this.get(unit, dir);
    if (had && !isResetCard(had)) return;
    const c: Card = had ? { ...had, firstSeen: now, due: now, updatedAt: now } : newCard(unit, dir, now);
    this.cards.set(c.id, c);
    await this.store.putCards([c]);
    this.bump();
    syncSoon();
  }

  async answer(unit: string, dir: Direction, grade: Grade, meta: { responseMs: number; scope: string }, opts: SchedulerOptions, now = Date.now()): Promise<void> {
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
    const id = await this.store.putAnswer(after, log);
    this.last = { before, log: { ...log, id } };
    this.bump();
    syncSoon();
  }

  canUndo(unit: string, dir: Direction): boolean {
    return this.last?.log.unit === unit && this.last.log.dir === dir;
  }
  /** Take the latest answer back: the card as it was before (dated now, so sync sees it as the newest), the entry removed. */
  async undoLast(now = Date.now()): Promise<boolean> {
    const l = this.last;
    if (!l) return false;
    this.last = null;
    const restored: Card = { ...l.before, updatedAt: now };
    this.cards.set(restored.id, restored);
    await this.store.undoAnswer(restored, l.log, now);
    this.bump();
    syncSoon();
    return true;
  }

  /** Back to never studied; study time and the review log stay (like resetting a prefecture). */
  async reset(continent: string, now = Date.now()): Promise<void> {
    const fresh = [...this.cards.values()]
      .filter((c) => this.continentOf(c.unit) === continent && !isResetCard(c))
      .map((c): Card => ({ ...newCard(c.unit, c.dir, now), firstSeen: 0, updatedAt: now }));
    if (!fresh.length) return;
    for (const c of fresh) this.cards.set(c.id, c);
    this.last = null;
    await this.store.putCards(fresh);
    this.bump();
    syncSoon();
  }

  /** study time per study day, all devices together (every continent without one) */
  timeByDay(continent?: string): Map<string, number> {
    const m = new Map<string, number>();
    for (const t of [this.time, ...Object.values(this.others)]) 
      for (const [c, days] of Object.entries(t)) if (!continent || c === continent) for (const [d, ms] of Object.entries(days)) m.set(d, (m.get(d) ?? 0) + ms);
    return m;
  }
  addTime(continent: string, ms: number, now = Date.now()) {
    const days = (this.time[continent] ??= {});
    const d = studyDay(now);
    days[d] = (days[d] ?? 0) + ms;
  }
  saveTime(): Promise<void> {
    return this.store.saveTime(this.time);
  }
}
