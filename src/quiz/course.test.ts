import { describe, expect, it } from 'vitest';
import { Course } from './course';
import type { Planner, QuizItem } from './planner';

/** a stand-in planner for one prefecture with `due` reviews left */
function fake(pref: string, due: number) {
  const p = {
    pref,
    left: due,
    answered: 0,
    units: [{ code: pref + '001', pref }],
    summary: () => ({ total: 1, due: p.left, learning: 0, fresh: 0, seen: 1, newLeft: 0 }),
    next: (_now?: number, opts: { practiceAhead?: boolean } = {}): QuizItem | null =>
      p.left > 0 ? { kind: 'locate', unit: pref + '001', guided: false } : opts.practiceAhead ? { kind: 'locate', unit: pref + '001', guided: false } : null,
    noteAnswered: () => {
      p.answered++;
      p.left--;
    },
    dailyLimitReached: () => p.left === 0,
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
  it('practice ahead rotates through the prefectures', () => {
    const course = new Course([fake('01', 0), fake('13', 0)] as unknown as Planner[]);
    const prefs = [0, 1, 2].map(() => course.next(Date.now(), { practiceAhead: true })!.unit.slice(0, 2));
    expect(prefs).toEqual(['01', '13', '01']);
  });
});
