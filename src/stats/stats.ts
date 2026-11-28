// Statistics derived from the progress store. All mastery numbers use the same unit-level functions as the map
// colouring, so prefecture/region/municipality figures are always consistent with each other.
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
