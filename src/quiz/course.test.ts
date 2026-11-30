import { describe, expect, it } from 'vitest';
import { Course } from './course';
import type { Planner, QuizItem } from './planner';

/** a stand-in planner for one prefecture with `due` reviews left */
/** `grow`: practice questions that can still raise a level today */
function fake(pref: string, due: number, grow = 0) {
  const p = {
    pref,
    left: due,
    grow,
    answered: 0,
    units: [{ code: pref + '001', pref }],
    summary: () => ({ total: 1, due: p.left, learning: 0, fresh: 0, seen: 1, newLeft: 0 }),
    next: (_now?: number, opts: { practiceAhead?: boolean } = {}): QuizItem | null =>
      p.left > 0 || opts.practiceAhead ? { kind: 'locate', unit: pref + '001', guided: false } : null,
    noteAnswered: () => {
      p.answered++;
      if (p.left > 0) p.left--;
      else if (p.grow > 0) p.grow--;
    },
    dailyLimitReached: () => p.left === 0 && p.grow === 0,
    options: () => [pref],
  };
  return p;
}

describe('Course (all active prefectures)', () => {
  it('starts with the most reviews due and moves on once a prefecture is done', () => {
    const a = fake('01', 1), b = fake('13', 3), c = fake('27', 0);
    const course = new Course([a, b, c] as unknown as Planner[]);
    expect(course.summary().due).toBe(4);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const it = course.next()!;
      seen.push(it.unit.slice(0, 2));
      course.noteAnswered();
    }
    expect(seen).toEqual(['13', '13', '13', '01']);
    expect(course.next()).toBeNull();
    expect(course.dailyLimitReached()).toBe(true);
    expect(b.answered).toBe(3);
    expect(a.answered).toBe(1);
  });
  it('practice ahead follows the review order, then stays with the first prefecture', () => {
    // 27 had the most due at the start, so it comes first; each prefecture is practiced until nothing can grow
    const a = fake('01', 0, 1), b = fake('13', 0, 2), c = fake('27', 1, 1);
    const course = new Course([a, b, c] as unknown as Planner[]);
    const prefs: string[] = [];
    for (let i = 0; i < 7; i++) {
      prefs.push(course.next(Date.now(), { practiceAhead: true })!.unit.slice(0, 2));
      course.noteAnswered();
    }
    expect(prefs).toEqual(['27', '27', '01', '13', '13', '27', '27']);
  });
});
