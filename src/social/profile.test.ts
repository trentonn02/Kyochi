import { describe, expect, it } from 'vitest';
import { formatCode, newProfileCode, packCard, packTravel, parseCode, SharedProgress, SharedTravel, unpackCard, type ProgressShare } from './profile';
import type { Card } from '../srs/types';

const card = (over: Partial<Card> = {}): Card => ({
  id: '13101|recognize',
  unit: '13101',
  dir: 'recognize',
  state: 'review',
  step: 0,
  stability: 42.123,
  difficulty: 4.56,
  due: Date.UTC(2026, 11, 20, 3, 0, 0),
  lastReview: Date.UTC(2026, 11, 1, 3, 0, 0),
  firstSeen: Date.UTC(2026, 10, 1),
  reps: 9,
  lapses: 1,
  correct: 8,
  incorrect: 1,
  streak: 3,
  intervalDays: 19,
  ...over,
});

describe('profile codes', () => {
  it('makes readable 8-character codes and reads them back however typed', () => {
    const c = newProfileCode();
    expect(c).toMatch(/^[A-Z2-9]{8}$/);
    expect(c).not.toMatch(/[01OIL]/);
    expect(parseCode(formatCode(c).toLowerCase())).toBe(c);
    expect(parseCode(' k7qm 3xpa ')).toBe('K7QM3XPA');
    expect(parseCode('K7QM-3XP')).toBeNull();
    expect(parseCode('K7QM-3XP0')).toBeNull(); // 0 isn't in the alphabet
  });
});

describe('shared progress', () => {
  it('keeps what levels and statistics need when packing a card', () => {
    const c = card();
    const back = unpackCard(c.id, packCard(c));
    expect(back).toMatchObject({ unit: '13101', dir: 'recognize', state: 'review', reps: 9, correct: 8, incorrect: 1, lapses: 1, due: c.due, lastReview: c.lastReview });
    expect(back.stability).toBeCloseTo(42.12, 2);
    expect(back.difficulty).toBeCloseTo(4.6, 5);
  });

  it('answers level / get / day counts like the own progress store', () => {
    const rec = card();
    const loc = card({ id: '13101|locate', dir: 'locate' });
    const share: ProgressShare = {
      v: 1,
      cards: { [rec.id]: packCard(rec), [loc.id]: packCard(loc) },
      days: { '2026-12-01': { '13': [10, 8], '01': [5, 5] }, '2026-12-02': { '01': [3, 1] } },
      time: {},
      snaps: [['2026-12-01', 1, 1, 0]],
      activePrefs: ['13'],
    };
    const p = new SharedProgress(share);
    const now = Date.UTC(2026, 11, 2);
    expect(p.get('13101', 'locate')?.reps).toBe(9);
    expect(p.get('13102', 'recognize')).toBeUndefined();
    expect(p.level('13101', now)).toBeGreaterThan(0);
    expect(p.level('13102', now)).toBe(0);
    expect([...p.dayCounts(new Set(['13']))]).toEqual([['2026-12-01', { n: 10, ok: 8 }]]);
    expect(p.dayCounts(new Set(['01', '13'])).get('2026-12-01')).toEqual({ n: 15, ok: 13 });
    expect(p.snapshots()[0]).toMatchObject({ date: '2026-12-01', introduced: 1 });
  });
});

describe('shared travel log', () => {
  it('round-trips statuses', () => {
    const packed = packTravel(new Map([['13101', 'lived'], ['01101', 'passed']] as const), { lived: '#f00', stayed: '#0f0', walked: '#00f', passed: '#999' });
    const t = new SharedTravel(JSON.parse(JSON.stringify(packed)));
    expect(t.get('13101')).toBe('lived');
    expect(t.get('01101')).toBe('passed');
    expect(t.get('27100')).toBeNull();
    expect(t.noted.size).toBe(0);
  });
});
