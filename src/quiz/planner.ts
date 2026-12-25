// Question generation driven by the SRS state. Pure logic (no React), unit-tested in planner.test.ts.
//
// Progressive learning:
//   1. A unit's first encounter is an INTRODUCTION (name + location + reading) followed by a 4-option
//      recognition question (location → name).
//   2. The harder skill — locating a named unit on the map — is only scheduled once recognition has graduated
//      out of the learning steps. Its first appearance is GUIDED (the general area is marked; graded at most "Hard").
//   3. After that both skills are scheduled independently by FSRS.
import type { AtlasDB } from '../data/db';
import type { Category, Scope, Unit } from '../data/types';
import { categoryOf } from '../data/types';
import type { Card, Direction } from '../srs/types';
import { currentRetrievability } from '../srs/scheduler';
import { cardLevel } from '../srs/mastery';
import { subprefRank } from '../geo/subprefs';
import { studyDay } from '../srs/day';

/**
 * Can practicing this skill still raise its learning stage today? Learning steps always can; a learned skill can
 * until it has had today's one same-day boost (see applyReview) or has reached the top stage.
 */
export function canGrowToday(c: Card, now: number): boolean {
  if (c.state !== 'review') return true;
  if (cardLevel(c, now) >= 5) return false;
  return c.boostDay !== studyDay(now);
}

/**
 * How far the day's progress cap has been reached for these places: the share of their learned skills (both
 * directions, every place studied at least once) that can't grow any more today (see canGrowToday). 1 = the cap.
 */
export function dailyCapProgress(units: readonly { code: string }[], cards: Pick<CardSource, 'get'>, now = Date.now()): number {
  let total = 0, done = 0;
  for (const u of units)
    for (const dir of ['recognize', 'locate'] as Direction[]) {
      const c = cards.get(u.code, dir);
      if (!c || c.reps === 0) continue;
      total++;
      if (!canGrowToday(c, now)) done++;
    }
  return total ? done / total : 0;
}

/** Recognition level (per unit) at which multiple choice gives way to typed answers: the first green tier. */
export const TYPED_THRESHOLD = 3;
/** at least this many other questions between two introductions while new places are still being learned */
export const NEW_GAP = 2;
/** at most this many places in their first learning steps before another one is introduced */
export const MAX_IN_FLIGHT = 6;

/** Random study: which places a question may come from. */
export interface RandomOpts {
  /** only these prefectures (random study: those not switched off) */
  only?: Set<string>;
  /** keep to this prefecture if it has studied places */
  stay?: string;
  /** move away from this prefecture if any other has studied places */
  leave?: string;
  /** question formats switched off: 'choice' (pick the name from options), 'typed' (type the name), 'locate' (find it on the map) */
  formatsOff?: Set<RandomFormat>;
  /** when every place that can still grow was just shown, ask about another studied place instead of repeating one */
  mix?: boolean;
}
export type RandomFormat = 'choice' | 'typed' | 'locate';
export const RANDOM_FORMATS: RandomFormat[] = ['choice', 'typed', 'locate'];

export interface PlannerSettings {
  categories: Record<Category, boolean>;
  includeNorthern: boolean;
  /** Tokyo's remote islands (default: included) */
  includeTokyoIslands?: boolean;
  /** default new places per day, per prefecture (-1 = no limit) */
  newPerDay: number;
  /** prefectures with their own review settings */
  prefReview?: Record<string, { newPerDay: number }>;
}

/**
 * Anki-style "learn ahead": when nothing else is due, learning steps coming due within this window are shown
 * early so the session can finish; anything later waits for its time.
 */
export const LEARN_AHEAD_MS = 20 * 60_000;

export type QuizItem =
  | { kind: 'intro'; unit: string }
  /** typed = the unit's recognition skill has reached the first green tier → answer by typing instead of 4 options */
  | { kind: 'recognize'; unit: string; options: string[]; firstTime: boolean; typed: boolean }
  | { kind: 'locate'; unit: string; guided: boolean };

export interface CardSource {
  get(unit: string, dir: Direction): Card | undefined;
  /** units introduced today, in one prefecture */
  newIntroducedToday(now: number, pref: string): number;
}

export class Planner {
  readonly units: Unit[];
  private unitSet: Set<string>;
  private recent: string[] = [];
  private answered = 0;
  /** value of `answered` when the last new place was introduced */
  private lastNewAt = -Infinity;
  private rng: () => number;

  constructor(private db: AtlasDB, readonly scope: Scope, private settings: PlannerSettings, private cards: CardSource, seed = Date.now(), private order: Record<string, number> = {}) {
    this.units = db.learningUnits(scope, settings.categories, settings.includeNorthern, settings.includeTokyoIslands ?? true);
    this.unitSet = new Set(this.units.map((u) => u.code));
    this.rng = mulberry32(seed);
  }

  /** Counts for the session header. */
  summary(now = Date.now()) {
    let due = 0, learning = 0, fresh = 0, seen = 0;
    for (const u of this.units) {
      const rec = this.cards.get(u.code, 'recognize');
      if (!rec || rec.reps === 0) fresh++;
      else seen++;
      for (const dir of ['recognize', 'locate'] as Direction[]) {
        const c = this.cards.get(u.code, dir);
        if (!c || c.reps === 0) continue;
        if (c.state === 'learning' || c.state === 'relearning') learning++;
        else if (c.due <= now) due++;
      }
      // locate skill unlocked but not yet started also counts as due work
      if (rec?.state === 'review' && !this.cards.get(u.code, 'locate')?.reps) due++;
    }
    // new places still allowed today: each prefecture has its own daily allowance
    const freshByPref = new Map<string, number>();
    for (const u of this.units) if (!this.cards.get(u.code, 'recognize')?.reps) freshByPref.set(u.pref, (freshByPref.get(u.pref) ?? 0) + 1);
    let newLeft = 0;
    for (const [pref, n] of freshByPref) newLeft += Math.min(n, Math.max(0, this.newLeftIn(pref, now)));
    return { total: this.units.length, due, learning, fresh, seen, newLeft };
  }

  /** daily new-place limit of a prefecture (its own setting, or the default) */
  newLimit(pref: string): number {
    return limitOf(this.settings.prefReview?.[pref]?.newPerDay ?? this.settings.newPerDay);
  }
  /** how many more new places of this prefecture may be introduced today */
  private newLeftIn(pref: string, now: number): number {
    return this.newLimit(pref) - this.cards.newIntroducedToday(now, pref);
  }

  private notRecent = (code: string) => !this.recent.slice(-2).includes(code);

  /** Choose the next question. Returns null when there is nothing useful left right now. */
  next(now = Date.now(), opts: { practiceAhead?: boolean } = {}): QuizItem | null {
    const learningDue: { u: string; dir: Direction; due: number }[] = [];
    const reviewDue: { u: string; dir: Direction; r: number }[] = [];
    const unlockLocate: string[] = [];
    const learningSoon: { u: string; dir: Direction; due: number }[] = [];
    const fresh: Unit[] = [];

    for (const u of this.units) {
      const rec = this.cards.get(u.code, 'recognize');
      if (!rec || rec.reps === 0) {
        fresh.push(u);
        continue;
      }
      for (const dir of ['recognize', 'locate'] as Direction[]) {
        const c = this.cards.get(u.code, dir);
        if (!c || c.reps === 0) continue;
        const inLearning = c.state === 'learning' || c.state === 'relearning';
        if (inLearning && c.due <= now) learningDue.push({ u: u.code, dir, due: c.due });
        else if (inLearning) learningSoon.push({ u: u.code, dir, due: c.due });
        else if (c.due <= now) reviewDue.push({ u: u.code, dir, r: currentRetrievability(c, now) });
      }
      const loc = this.cards.get(u.code, 'locate');
      if (rec.state === 'review' && (!loc || loc.reps === 0)) unlockLocate.push(u.code);
    }

    // only places whose prefecture still has new-place allowance today
    const allowance = new Map<string, number>();
    const freshOk = fresh.filter((u) => {
      if (!allowance.has(u.pref)) allowance.set(u.pref, this.newLeftIn(u.pref, now));
      return allowance.get(u.pref)! > 0;
    });
    const soonList = learningSoon.filter((x) => x.due - now < LEARN_AHEAD_MS);
    // New places are mixed into the pool rather than introduced back to back: while recently introduced places
    // are still in their first learning steps, at least NEW_GAP other questions come between two introductions,
    // and no more than MAX_IN_FLIGHT places are in those first steps at once.
    const inFlight = learningDue.length + soonList.length;
    const spaced = inFlight === 0 || (this.answered - this.lastNewAt >= NEW_GAP && inFlight < MAX_IN_FLIGHT);
    const introduce = (): QuizItem | null => {
      const u = this.chooseNew(freshOk);
      if (!u) return null;
      this.lastNewAt = this.answered;
      return { kind: 'intro', unit: u.code };
    };
    const pick = (): QuizItem | null => {
      // 1. learning steps that are due
      const l = learningDue.filter((x) => this.notRecent(x.u)).sort((a, b) => a.due - b.due)[0];
      if (l) return this.make(l.u, l.dir, now);
      // 2. reviews (lowest recall probability first), interleaved with new material
      const reviews = reviewDue.filter((x) => this.notRecent(x.u)).sort((a, b) => a.r - b.r);
      const canNew = freshOk.length > 0;
      const wantNew = canNew && spaced && (reviews.length === 0 || this.answered % 4 === 3);
      if (reviews.length && !wantNew) return this.make(reviews[0].u, reviews[0].dir, now);
      // 3. newly unlocked map skill (guided)
      const unlock = unlockLocate.filter(this.notRecent);
      if (unlock.length && (!wantNew || this.rng() < 0.5)) return { kind: 'locate', unit: unlock[0], guided: true };
      if (!unlock.length && unlockLocate.length && !reviews.length && !wantNew && !learningDue.length && !soonList.length && !canNew)
        return { kind: 'locate', unit: unlockLocate[0], guided: true }; // last one left, even if just shown
      // 4. a brand-new unit
      if (wantNew) {
        const item = introduce();
        if (item) return item;
      }
      if (reviews.length) return this.make(reviews[0].u, reviews[0].dir, now);
      // 5. learning steps coming due soon (learn ahead) — practice the new places again between introductions
      const soon = soonList.filter((x) => this.notRecent(x.u)).sort((a, b) => a.due - b.due)[0];
      if (soon) return this.make(soon.u, soon.dir, now);
      // 6. nothing else to practice right now: introduce the next place after all
      if (canNew) {
        const item = introduce();
        if (item) return item;
      }
      // 7. only the place just shown is left: show it again rather than ending while work remains
      const last = [...learningDue, ...soonList].sort((a, b) => a.due - b.due)[0] ?? reviewDue[0];
      if (last) return this.make(last.u, last.dir, now);
      if (opts.practiceAhead) return this.practiceAhead(now);
      return null;
    };
    const item = pick();
    if (item) {
      this.recent.push(item.unit);
      if (this.recent.length > 6) this.recent.shift();
    }
    return item;
  }

  noteAnswered() {
    this.answered++;
  }
  /** an answer was undone (the same question is asked again) */
  noteUndone() {
    this.answered = Math.max(0, this.answered - 1);
  }

  private make(code: string, dir: Direction, now: number): QuizItem {
    if (dir === 'locate') return { kind: 'locate', unit: code, guided: false };
    return { kind: 'recognize', unit: code, options: this.options(code), firstTime: false, typed: this.isTyped(code, now) };
  }

  /** Per-unit switch from multiple choice to typed answers, based on that unit's own recognition progress. */
  isTyped(code: string, now = Date.now()): boolean {
    return cardLevel(this.cards.get(code, 'recognize'), now) >= TYPED_THRESHOLD;
  }

  /** Places that may appear in random study: every unit in scope that has been studied at least once. */
  studied(): Unit[] {
    return this.units.filter((u) => (this.cards.get(u.code, 'recognize')?.reps ?? 0) > 0);
  }

  /**
   * Random study: a random studied place (anywhere in scope) in a random direction it has been practiced in.
   * Never new places; answers are recorded and scheduled like any other review.
   */
  randomNext(now = Date.now(), opts: RandomOpts = {}): QuizItem | null {
    const off = opts.formatsOff;
    // directions still allowed by the formats (naming a place is either format: options or typing)
    const okDir = (d: Direction) => (d === 'locate' ? !off?.has('locate') : !(off?.has('choice') && off?.has('typed')));
    const askable = (code: string) => (['recognize', 'locate'] as Direction[]).some((d) => okDir(d) && (this.cards.get(code, d)?.reps ?? 0) > 0);
    const all = this.studied().filter((u) => (!opts.only || opts.only.has(u.pref)) && askable(u.code));
    // keep to one prefecture (opts.stay) or move to another (opts.leave), as long as there is something to ask there
    const stay = opts.stay ? all.filter((u) => u.pref === opts.stay) : [];
    const leave = opts.leave ? all.filter((u) => u.pref !== opts.leave) : [];
    const pool = stay.length ? stay : leave.length ? leave : all;
    if (!pool.length) return null;
    // places that can still grow today come first (any direction), then everything else
    const growDirs = (code: string) => (['recognize', 'locate'] as Direction[]).filter((d) => {
      const c = this.cards.get(code, d);
      return okDir(d) && !!c && c.reps > 0 && canGrowToday(c, now);
    });
    const growing = pool.filter((u) => growDirs(u.code).length > 0);
    const base = growing.length ? growing : pool;
    const fresh = base.filter((u) => !this.recent.includes(u.code));
    const others = !fresh.length && opts.mix ? pool.filter((u) => !this.recent.includes(u.code)) : [];
    const from = fresh.length ? fresh : others.length ? others : base;
    const u = from[Math.floor(this.rng() * from.length)];
    const grow = growDirs(u.code);
    const dirs = grow.length ? grow : (['recognize', 'locate'] as Direction[]).filter((d) => okDir(d) && (this.cards.get(u.code, d)?.reps ?? 0) > 0);
    const dir = dirs[Math.floor(this.rng() * dirs.length)] ?? 'recognize';
    const item = this.make(u.code, dir, now);
    // naming: the place's own format (options until it's well known, then typing) unless that one is switched off
    if (item.kind === 'recognize' && off) {
      if (item.typed && off.has('typed')) item.typed = false;
      else if (!item.typed && off.has('choice')) item.typed = true;
    }
    this.recent.push(u.code);
    if (this.recent.length > 6) this.recent.shift();
    return item;
  }

  /**
   * Extra practice when nothing is due: places whose learning stage can still grow today come first (see
   * canGrowToday), weakest first; only when none are left does it practice the rest.
   */
  private practiceAhead(now: number): QuizItem | null {
    const grow: { u: string; dir: Direction; r: number }[] = [];
    const rest: { u: string; dir: Direction; r: number }[] = [];
    /** just shown, but able to grow: asked again only when nothing else is left (very few studied places) */
    const again: { u: string; dir: Direction; r: number }[] = [];
    for (const u of this.units)
      for (const dir of ['recognize', 'locate'] as Direction[]) {
        const c = this.cards.get(u.code, dir);
        if (!c || c.reps === 0) continue;
        const x = { u: u.code, dir, r: currentRetrievability(c, now) };
        if (this.notRecent(u.code)) (canGrowToday(c, now) ? grow : rest).push(x);
        else if (canGrowToday(c, now)) again.push(x);
      }
    const cands = grow.length ? grow : rest.length ? rest : again;
    cands.sort((a, b) => a.r - b.r);
    const top = cands.slice(0, 8);
    if (!top.length) return null;
    const x = top[Math.floor(this.rng() * top.length)];
    return this.make(x.u, x.dir, now);
  }

  /**
   * Nothing in scope can improve any more today: nothing due or in its learning steps, no new places allowed,
   * and every learned skill has had its one same-day boost (or is already at the top stage).
   */
  dailyLimitReached(now = Date.now()): boolean {
    const s = this.summary(now);
    if (s.due > 0 || s.learning > 0 || s.newLeft > 0 || s.seen === 0) return false;
    for (const u of this.units)
      for (const dir of ['recognize', 'locate'] as Direction[]) {
        const c = this.cards.get(u.code, dir);
        if (c && c.reps > 0 && canGrowToday(c, now)) return false;
      }
    return true;
  }

  /**
   * Order for introducing new units: sub-prefecture by sub-prefecture where a prefecture has them, designated cities
   * before their wards, then by population (larger/more familiar places first), keeping some geographic locality by
   * preferring neighbors of recently introduced units.
   */
  private chooseNew(fresh: Unit[]): Unit | null {
    const eligible = fresh.filter((u) => !(u.parent && fresh.some((p) => p.code === u.parent)));
    // prefectures with sub-prefectures (北海道の振興局, 東京都の支庁) are introduced one sub-prefecture at a time,
    // in a fixed order: only the earliest sub-prefecture with places still to learn is open
    const openRank = new Map<string, number>();
    for (const u of eligible) openRank.set(u.pref, Math.min(openRank.get(u.pref) ?? Infinity, subprefRank(u)));
    const inBatch = (u: Unit) => subprefRank(u) === openRank.get(u.pref);
    const all = eligible.filter((u) => this.notRecent(u.code));
    const batched = all.filter(inBatch);
    const cand = batched.length ? batched : all;
    if (!cand.length) return null;
    const recentSet = new Set(this.recent);
    const score = (u: Unit) => (this.order[u.code] ?? 0) * (u.neighbors.some((n) => recentSet.has(n)) ? 1.6 : 1);
    cand.sort((a, b) => score(b) - score(a) || a.code.localeCompare(b.code));
    return cand[0];
  }

  /**
   * Four options for a recognition question: the answer + 3 plausible distractors.
   * Distractors: same kind first (so 「何市」 has four 市), neighbors preferred, same prefecture next, then the scope.
   * Never two options with the same displayed name; never the answer's parent/children.
   */
  options(code: string): string[] {
    const target = this.db.unit(code)!;
    const group = kindGroup(target);
    const excluded = new Set<string>([code, ...(target.children ?? []), ...(target.parent ? [target.parent] : [])]);
    const usedNames = new Set<string>([displayName(this.db, target)]);
    const chosen: string[] = [];
    const take = (pool: Unit[], max: number) => {
      const shuffled = shuffle(pool, this.rng);
      for (const u of shuffled) {
        if (chosen.length >= 3 || max <= 0) break;
        const n = displayName(this.db, u);
        if (excluded.has(u.code) || usedNames.has(n)) continue;
        chosen.push(u.code);
        usedNames.add(n);
        excluded.add(u.code);
        max--;
      }
    };
    const eligible = (u: Unit) => u.kind !== 'unassigned' && !u.northern && categoryOf(u) !== null;
    const sameGroup = (u: Unit) => kindGroup(u) === group;
    const neighbors = target.neighbors.map((c) => this.db.unit(c)!).filter((u) => u && eligible(u) && sameGroup(u) && u.pref === target.pref);
    const inScope = (u: Unit) => this.unitSet.has(u.code);
    const samePref = this.db.units.filter((u) => u.pref === target.pref && eligible(u) && sameGroup(u));
    take(neighbors.filter(inScope), 2);
    take(samePref.filter(inScope), 3);
    take(samePref, 3);
    if (chosen.length < 3) take(this.units.filter(sameGroup), 3);
    if (chosen.length < 3) take(this.db.units.filter((u) => u.pref === target.pref && eligible(u)), 3);
    if (chosen.length < 3) take(this.units, 3);
    return shuffle([code, ...chosen], this.rng);
  }
}

/** Distractor/suffix grouping: 市 incl. 政令市, 町+村 together, 区 (either kind of ward). */
export function kindGroup(u: Unit): string {
  switch (u.kind) {
    case 'city':
    case 'designated-city':
      return 'city';
    case 'town':
      return 'town';
    case 'village':
      return 'village';
    case 'special-ward':
      return 'special-ward';
    case 'city-ward':
      return 'city-ward:' + u.parent;
    default:
      return u.kind;
  }
}

export function displayName(db: AtlasDB, u: Unit): string {
  return u.fullName ?? db.unit(u.code)!.name;
}

export function shuffle<T>(a: T[], rng: () => number): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which map to show for a question: the prefecture (pref scope) or the region (region / Japan scope). */
/** Settings store "no limit" as -1 (JSON can't hold Infinity). */
export const UNLIMITED = -1;
export function limitOf(n: number): number {
  return n < 0 ? Infinity : n;
}

export function mapPrefsFor(db: AtlasDB, scope: Scope, unit: Unit): string[] {
  if (scope.type === 'pref') return [scope.code];
  return db.regionOfPref(unit.pref).prefs;
}
