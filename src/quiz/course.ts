// A study session over several prefectures at once (the "actively studying" prefectures). Each prefecture keeps
// its own Planner (own daily new-place allowance, own options); questions come from the prefecture with the most
// reviews due first, moving on to the next one once nothing is left in it. The header counts cover all of them.
import type { Unit } from '../data/types';
import { Planner, type QuizItem } from './planner';

/** What a study session needs from its question source: one Planner, or a Course of several. */
export type QuizSource = Pick<Planner, 'summary' | 'next' | 'noteAnswered' | 'noteUndone' | 'options' | 'dailyLimitReached' | 'randomNext'> & { readonly units: Unit[] };

type Summary = ReturnType<Planner['summary']>;

export class Course implements QuizSource {
  readonly planners: Planner[];
  readonly units: Unit[];
  /** the planner that produced the question on screen */
  private current: Planner | null = null;

  /** `planners`: one per prefecture; ordered here by reviews due right now (most first), ties keep their order */
  constructor(planners: Planner[], now = Date.now()) {
    const due = new Map(planners.map((p) => [p, p.summary(now).due]));
    this.planners = planners.map((p, i) => ({ p, i })).sort((a, b) => due.get(b.p)! - due.get(a.p)! || a.i - b.i).map((x) => x.p);
    this.units = this.planners.flatMap((p) => p.units);
  }

  summary(now = Date.now()): Summary {
    const sum: Summary = { total: 0, due: 0, learning: 0, fresh: 0, seen: 0, newLeft: 0 };
    for (const p of this.planners) {
      const s = p.summary(now);
      for (const k of Object.keys(sum) as (keyof Summary)[]) sum[k] += s[k];
    }
    return sum;
  }

  next(now = Date.now(), opts: { practiceAhead?: boolean } = {}): QuizItem | null {
    // the first prefecture (in order) that still has something to do today
    for (const p of this.planners) {
      const item = p.next(now);
      if (item) return this.took(p, item);
    }
    if (!opts.practiceAhead) return null;
    // extra practice, in the same order as the reviews: the first prefecture whose places can still grow today,
    // then the next one, ...; once nothing anywhere can grow any more, it stays with the first prefecture
    for (const p of this.planners) {
      if (p.dailyLimitReached(now)) continue;
      const item = p.next(now, { practiceAhead: true });
      if (item) return this.took(p, item);
    }
    for (const p of this.planners) {
      const item = p.next(now, { practiceAhead: true });
      if (item) return this.took(p, item);
    }
    return null;
  }

  private took(p: Planner, item: QuizItem): QuizItem {
    this.current = p;
    return item;
  }

  noteAnswered(): void {
    this.current?.noteAnswered();
  }
  noteUndone(): void {
    this.current?.noteUndone();
  }

  options(code: string): string[] {
    const p = this.planners.find((x) => x.units.some((u) => u.code === code)) ?? this.current ?? this.planners[0];
    return p.options(code);
  }

  dailyLimitReached(now = Date.now()): boolean {
    // (one with nothing studied and no new places allowed has nothing to reach)
    const open = this.planners.filter((p) => {
      const s = p.summary(now);
      return s.seen > 0 || s.newLeft > 0;
    });
    return open.length > 0 && open.every((p) => p.dailyLimitReached(now));
  }

  randomNext(): QuizItem | null {
    return null;
  }
}
