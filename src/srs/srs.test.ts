import { describe, expect, it } from 'vitest';
import { applyReview, gradeAnswer, newCard, DEFAULT_OPTIONS } from './scheduler';
import { retrievability, nextInterval } from './fsrs';
import { cardLevel, unitLevel } from './mastery';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);

describe('FSRS core', () => {
  it('R(S,S) = 0.9 and interval at 90% retention equals stability', () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 5);
    expect(nextInterval(10, 0.9)).toBeCloseTo(10, 5);
  });
});

describe('scheduler', () => {
  it('correct answers lengthen intervals; long-term retention grows', () => {
    let c = newCard('12204', 'recognize', T0);
    c = applyReview(c, 3, T0); // learning step 1 (10 min)
    expect(c.state).toBe('learning');
    c = applyReview(c, 3, T0 + 10 * 60_000); // graduates
    expect(c.state).toBe('review');
    const i1 = c.intervalDays;
    c = applyReview(c, 3, c.due);
    const i2 = c.intervalDays;
    c = applyReview(c, 3, c.due);
    const i3 = c.intervalDays;
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
  });

  it('a typed miss answered from the options (graded Hard) keeps the learning stage; a real miss drops it', () => {
    let c = newCard('12204', 'recognize', T0);
    c = applyReview(c, 3, T0);
    c = applyReview(c, 3, T0 + 10 * 60_000);
    while (cardLevel(c, c.due) < 3) c = applyReview(c, 3, c.due); // up to the stage where answers are typed
    const at = c.due;
    const before = cardLevel(c, at);
    expect(gradeAnswer(true, { hinted: true, responseMs: 4000, dir: 'recognize' })).toBe(2);
    const hard = applyReview(c, 2, at);
    expect(hard.state).toBe('review');
    expect(cardLevel(hard, at)).toBeGreaterThanOrEqual(before);
    const miss = applyReview(c, gradeAnswer(false, { responseMs: 4000, dir: 'recognize' }), at);
    expect(cardLevel(miss, at)).toBe(1);
  });

  it('same-day extra practice strengthens a learned card only once per day; misses still count', () => {
    let c = newCard('12204', 'recognize', T0);
    c = applyReview(c, 3, T0);
    c = applyReview(c, 3, T0 + 10 * 60_000);
    c = applyReview(c, 3, c.due); // the regular review
    const t = c.lastReview!;
    const first = applyReview(c, 3, t + 60_000); // first extra answer the same day: strengthens
    expect(first.stability).toBeGreaterThan(c.stability);
    const second = applyReview(first, 3, t + 2 * 60_000); // further repeats: counted, no change in memory or schedule
    const third = applyReview(second, 3, t + 3 * 60_000);
    expect(third.stability).toBe(first.stability);
    expect(third.due).toBe(first.due);
    expect(third.reps).toBe(first.reps + 2);
    expect(third.correct).toBe(first.correct + 2);
    const miss = applyReview(third, 1, t + 4 * 60_000); // a miss during extra practice is a real lapse
    expect(miss.state).toBe('relearning');
    expect(miss.lapses).toBe(third.lapses + 1);
    // the next day, practice strengthens again
    const nextDay = applyReview(third, 3, t + DAY + 60_000);
    expect(nextDay.stability).toBeGreaterThan(third.stability);
  });

  it('an incorrect review brings the card back soon and counts a lapse', () => {
    let c = newCard('12204', 'locate', T0);
    c = applyReview(c, 3, T0);
    c = applyReview(c, 3, T0 + 600_000);
    c = applyReview(c, 3, c.due);
    const before = c.stability;
    const t = c.due;
    c = applyReview(c, 1, t);
    expect(c.state).toBe('relearning');
    expect(c.lapses).toBe(1);
    expect(c.due - t).toBeLessThanOrEqual(10 * 60_000);
    expect(c.stability).toBeLessThan(before);
    expect(c.streak).toBe(0);
  });

  it('a forgotten place that was well learned recovers faster, unless it lay dormant', () => {
    // a card in long-term memory (stability ≥ 30 days)
    let c = newCard('12204', 'locate', T0);
    for (let i = 0; i < 9; i++) c = applyReview(c, 3, i === 0 ? T0 : c.due);
    expect(c.stability).toBeGreaterThanOrEqual(30);
    expect(c.peakStability).toBe(c.stability);
    // a fresh card that lapses after its first real review (never well learned)
    let weak = newCard('12205', 'locate', T0);
    weak = applyReview(weak, 3, T0);
    weak = applyReview(weak, 3, T0 + 600_000);

    const relearn = (x: typeof c, at: number) => applyReview(applyReview(x, 1, at), 3, at + 10 * 60_000);
    const quick = relearn(c, c.due); // missed on time: forgotten while still being reviewed
    const late = relearn(c, c.lastReview! + Math.max(60, 2 * c.intervalDays + 1) * DAY); // after a long dormant gap
    const plain = relearn(weak, weak.due);

    expect(quick.state).toBe('review');
    expect(quick.recoverFrom).toBeUndefined();
    expect(quick.stability).toBeCloseTo(c.stability * 0.35, 5);
    expect(quick.intervalDays).toBeGreaterThan(late.intervalDays);
    expect(late.stability).toBeLessThan(c.stability * 0.35); // dormant: no head start
    expect(plain.stability).toBeLessThan(10 * 0.35); // never well learned: no head start
    expect(quick.peakStability).toBe(c.peakStability); // the best stability is remembered
  });

  it('tracks counters', () => {
    let c = newCard('x', 'recognize', T0);
    c = applyReview(c, 1, T0);
    c = applyReview(c, 3, T0 + 60_000);
    expect(c.correct).toBe(1);
    expect(c.incorrect).toBe(1);
    expect(c.reps).toBe(2);
    expect(c.streak).toBe(1);
  });
});

describe('mastery', () => {
  it('is never "mastered" after a single correct answer', () => {
    let rec = newCard('x', 'recognize', T0);
    rec = applyReview(rec, 4, T0); // Easy → graduates immediately
    let loc = newCard('x', 'locate', T0);
    loc = applyReview(loc, 4, T0);
    expect(unitLevel(rec, loc, T0 + 1000)).toBeLessThan(5);
  });
  it('recognition alone caps at level 2', () => {
    let rec = newCard('x', 'recognize', T0);
    for (let i = 0; i < 8; i++) rec = applyReview(rec, 3, i === 0 ? T0 : rec.due);
    expect(cardLevel(rec, rec.lastReview!)).toBe(5);
    expect(unitLevel(rec, undefined, rec.lastReview!)).toBe(2);
  });
  it('reaches level 5 only with long stability in both directions', () => {
    let rec = newCard('x', 'recognize', T0), loc = newCard('x', 'locate', T0);
    for (let i = 0; i < 9; i++) {
      rec = applyReview(rec, 3, i === 0 ? T0 : rec.due, DEFAULT_OPTIONS);
      loc = applyReview(loc, 3, i === 0 ? T0 : loc.due, DEFAULT_OPTIONS);
    }
    const now = Math.max(rec.lastReview!, loc.lastReview!) + DAY;
    expect(unitLevel(rec, loc, now)).toBe(5);
  });
});
