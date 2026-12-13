// Statistics derived from the progress store. All mastery numbers use the same unit-level functions as the map
// coloring, so prefecture/region/municipality figures are always consistent with each other.
import type { AtlasDB } from '../data/db';
import type { Category, Unit } from '../data/types';
import { categoryOf } from '../data/types';
import type { ProgressStore } from '../srs/progress';
import type { Level } from '../srs/mastery';
import type { ReviewLog } from '../srs/types';
import { localDate } from '../srs/progress';

export type CatFilter = Record<Category, boolean>;

export function filteredUnits(db: AtlasDB, prefCodes: string[], cats: CatFilter): Unit[] {
  const ps = new Set(prefCodes);
  return db.units.filter((u) => ps.has(u.pref) && !u.northern && cats[categoryOf(u) as Category] === true);
}

export interface Summary {
  total: number;
  introduced: number;
  familiar: number;
  mastered: number;
  masteryPct: number;
  levels: number[]; // count per level 0..5
  correct: number;
  incorrect: number;
  reviews: number;
  due: number;
}

export function summarize(units: Unit[], progress: ProgressStore, now = Date.now()): Summary {
  const s: Summary = { total: units.length, introduced: 0, familiar: 0, mastered: 0, masteryPct: 0, levels: [0, 0, 0, 0, 0, 0], correct: 0, incorrect: 0, reviews: 0, due: 0 };
  let lvSum = 0;
  for (const u of units) {
    const lv: Level = progress.level(u.code, now);
    s.levels[lv]++;
    lvSum += lv;
    if (lv >= 1) s.introduced++;
    if (lv >= 3) s.familiar++;
    if (lv >= 5) s.mastered++;
    for (const dir of ['recognize', 'locate'] as const) {
      const c = progress.get(u.code, dir);
      if (!c || c.reps === 0) continue;
      s.correct += c.correct;
      s.incorrect += c.incorrect;
      s.reviews += c.reps;
      if (c.due <= now) s.due++;
    }
  }
  s.masteryPct = units.length ? lvSum / (units.length * 5) : 0;
  return s;
}

export interface Ranked {
  id: string;
  score: number;
  detail?: string;
  /** number of answers behind the figure (shown on hover) */
  answers?: number;
}

/** Mean mastery score (recall probability × memory maturity) of a group of units. */
export function groupScore(units: Unit[], progress: ProgressStore, now = Date.now()): number {
  if (!units.length) return 0;
  return units.reduce((a, u) => a + progress.score(u.code, now), 0) / units.length;
}

export function prefRanking(db: AtlasDB, cats: CatFilter, progress: ProgressStore): Ranked[] {
  return db.prefectures.map((p) => ({ id: p.code, score: groupScore(filteredUnits(db, [p.code], cats), progress) }));
}

export function regionRanking(db: AtlasDB, cats: CatFilter, progress: ProgressStore): Ranked[] {
  return db.regions.map((r) => ({ id: r.id, score: groupScore(filteredUnits(db, r.prefs, cats), progress) })).sort((a, b) => b.score - a.score);
}

/**
 * Difficulty of a prefecture from the learner's own history: error rate over all answers and mean FSRS difficulty
 * of reviewed cards. Requires at least 8 answers so a single slip doesn't top the list.
 */
export function difficultyRanking(db: AtlasDB, cats: CatFilter, progress: ProgressStore): Ranked[] {
  const out: Ranked[] = [];
  for (const p of db.prefectures) {
    let correct = 0, incorrect = 0, dSum = 0, n = 0;
    for (const u of filteredUnits(db, [p.code], cats))
      for (const dir of ['recognize', 'locate'] as const) {
        const c = progress.get(u.code, dir);
        if (!c || c.reps === 0) continue;
        correct += c.correct;
        incorrect += c.incorrect;
        dSum += c.difficulty;
        n++;
      }
    const answers = correct + incorrect;
    if (answers < 8) continue;
    const errRate = incorrect / answers;
    const meanD = dSum / n / 10;
    out.push({ id: p.code, score: 0.6 * errRate + 0.4 * meanD, detail: `${Math.round(errRate * 100)}%` });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function mostReviewed(units: Unit[], progress: ProgressStore, n = 10): Ranked[] {
  return units
    .map((u) => {
      const r = progress.get(u.code, 'recognize'), l = progress.get(u.code, 'locate');
      return { id: u.code, score: (r?.reps ?? 0) + (l?.reps ?? 0), detail: `${(r?.correct ?? 0) + (l?.correct ?? 0)}/${(r?.reps ?? 0) + (l?.reps ?? 0)}` };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

// ------------------------------------------------------------------ period-based stats (from the review log)

export type Period = '30d' | '12m' | 'all';

/** First local date (YYYY-MM-DD) included in a period ('' = everything). */
export function periodStart(p: Period, now = Date.now()): string {
  if (p === 'all') return '';
  const d = new Date(now);
  if (p === '30d') d.setDate(d.getDate() - 29);
  else {
    d.setMonth(d.getMonth() - 11, 1); // 12 calendar months including the current one
  }
  return localDate(d.getTime());
}

export function logsInPeriod(logs: ReviewLog[], unitFilter: Set<string>, from: string): ReviewLog[] {
  return logs.filter((l) => unitFilter.has(l.unit) && (!from || localDate(l.ts) >= from));
}

export interface PeriodSummary {
  reviews: number;
  correct: number;
  accuracy: number | null; // null when there are no answers
}
export function periodSummary(logs: ReviewLog[]): PeriodSummary {
  const correct = logs.reduce((a, l) => a + (l.correct ? 1 : 0), 0);
  return { reviews: logs.length, correct, accuracy: logs.length ? correct / logs.length : null };
}

export interface ActivityBucket {
  key: string; // YYYY-MM-DD (daily) or YYYY-MM (monthly)
  reviews: number;
  correct: number;
  ms: number;
}
/** 30d → one bucket per day; 12m → 12 months; all → every month from the first review (at least 12). */
export function activitySeries(logs: ReviewLog[], period: Period, timeByDay: Map<string, number>, now = Date.now()): ActivityBucket[] {
  return activityFromDays(answersByDay(logs), period, timeByDay, now);
}

/** Answers and correct answers per study day. */
export type DayCounts = Map<string, { n: number; ok: number }>;
export function answersByDay(logs: ReviewLog[]): DayCounts {
  const m: DayCounts = new Map();
  for (const l of logs) {
    const d = localDate(l.ts);
    const e = m.get(d) ?? { n: 0, ok: 0 };
    e.n++;
    if (l.correct) e.ok++;
    m.set(d, e);
  }
  return m;
}

/** activitySeries from answers already counted per day (a shared profile carries only these counts). */
export function activityFromDays(days: DayCounts, period: Period, timeByDay: Map<string, number>, now = Date.now()): ActivityBucket[] {
  const daily = period === '30d';
  const keyOf = (date: string) => (daily ? date : date.slice(0, 7));
  const map = new Map<string, ActivityBucket>();
  const get = (k: string) => {
    let b = map.get(k);
    if (!b) map.set(k, (b = { key: k, reviews: 0, correct: 0, ms: 0 }));
    return b;
  };
  const from0 = periodStart(period, now);
  for (const [day, e] of days) {
    if (from0 && day < from0) continue;
    const b = get(keyOf(day));
    b.reviews += e.n;
    b.correct += e.ok;
  }
  const from = periodStart(period, now);
  for (const [day, ms] of timeByDay) if (!from || day >= from) get(keyOf(day)).ms += ms;
  const keys: string[] = [];
  if (daily) {
    for (let i = 29; i >= 0; i--) keys.push(localDate(now - i * 86_400_000));
  } else {
    const end = new Date(now);
    let months = 12;
    if (period === 'all' && map.size) {
      const first = [...map.keys()].sort()[0];
      const [y, m] = first.split('-').map(Number);
      months = Math.max(12, (end.getFullYear() - y) * 12 + (end.getMonth() + 1 - m) + 1);
    }
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(end.getFullYear(), end.getMonth() - i, 1);
      keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
  }
  return keys.map((k) => map.get(k) ?? { key: k, reviews: 0, correct: 0, ms: 0 });
}

/** Reviews per local day (for the heatmap). */
/** The study day of the very first answer (any place), or null before any. */
export function firstReviewDay(logs: ReviewLog[]): string | null {
  let ts = Infinity;
  for (const l of logs) if (l.ts < ts) ts = l.ts;
  return ts === Infinity ? null : localDate(ts);
}

export function reviewsByDay(logs: ReviewLog[], unitFilter: Set<string>): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of logs) {
    if (!unitFilter.has(l.unit)) continue;
    const d = localDate(l.ts);
    m.set(d, (m.get(d) ?? 0) + 1);
  }
  return m;
}

/** Reviews coming due per future local day (tomorrow onward), both directions, for the heatmap's future cells. */
export function dueByDay(units: Unit[], progress: Pick<ProgressStore, 'get'>, now = Date.now()): Map<string, number> {
  const m = new Map<string, number>();
  const today = localDate(now);
  for (const u of units)
    for (const dir of ['recognize', 'locate'] as const) {
      const c = progress.get(u.code, dir);
      if (!c || c.reps === 0) continue;
      const d = localDate(c.due);
      if (d <= today) continue;
      m.set(d, (m.get(d) ?? 0) + 1);
    }
  return m;
}

/** When a place is next due (earliest of its two directions), or null if it hasn't been studied. */
export function nextDue(code: string, progress: Pick<ProgressStore, 'get'>): number | null {
  let best: number | null = null;
  for (const dir of ['recognize', 'locate'] as const) {
    const c = progress.get(code, dir);
    if (!c || c.reps === 0) continue;
    if (best == null || c.due < best) best = c.due;
  }
  return best;
}

/** Most-answered places in the given (already filtered) logs. */
export function mostReviewedFromLogs(logs: ReviewLog[], n = 8): Ranked[] {
  const m = new Map<string, { n: number; ok: number }>();
  for (const l of logs) {
    const e = m.get(l.unit) ?? { n: 0, ok: 0 };
    e.n++;
    if (l.correct) e.ok++;
    m.set(l.unit, e);
  }
  return [...m.entries()]
    .map(([id, e]) => ({ id, score: e.n, detail: `${Math.round((e.ok / e.n) * 100)}%`, answers: e.n }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

/** Prefectures with the highest error rate in the given logs (at least 8 answers). */
export function difficultyFromLogs(db: AtlasDB, logs: ReviewLog[]): Ranked[] {
  const m = new Map<string, { n: number; bad: number }>();
  for (const l of logs) {
    const p = db.unit(l.unit)?.pref;
    if (!p) continue;
    const e = m.get(p) ?? { n: 0, bad: 0 };
    e.n++;
    if (!l.correct) e.bad++;
    m.set(p, e);
  }
  return [...m.entries()]
    .filter(([, e]) => e.n >= 8)
    .map(([id, e]) => ({ id, score: e.bad / e.n, detail: `${Math.round((e.bad / e.n) * 100)}%`, answers: e.n }))
    .sort((a, b) => b.score - a.score);
}

export function dailyActivity(logs: ReviewLog[], days = 42, unitFilter?: Set<string>, now = Date.now()): { date: string; reviews: number; correct: number }[] {
  const map = new Map<string, { reviews: number; correct: number }>();
  for (const l of logs) {
    if (unitFilter && !unitFilter.has(l.unit)) continue;
    const d = localDate(l.ts);
    const e = map.get(d) ?? { reviews: 0, correct: 0 };
    e.reviews++;
    if (l.correct) e.correct++;
    map.set(d, e);
  }
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = localDate(now - i * 86_400_000);
    out.push({ date: d, ...(map.get(d) ?? { reviews: 0, correct: 0 }) });
  }
  return out;
}
