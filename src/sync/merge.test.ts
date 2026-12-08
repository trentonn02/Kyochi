import { describe, expect, it } from 'vitest';
import { cardsToApply, cardTime, combineNotes, logKey, logsByDay, logsToAdd, mergeSettingFields, snapshotsToApply } from './merge';
import type { Card, ReviewLog } from '../srs/types';

const card = (id: string, p: Partial<Card> = {}): Card => ({
  id,
  unit: id.split('|')[0],
  dir: 'recognize',
  state: 'review',
  step: 0,
  stability: 1,
  difficulty: 5,
  due: 0,
  lastReview: null,
  firstSeen: 1000,
  reps: 0,
  lapses: 0,
  correct: 0,
  incorrect: 0,
  streak: 0,
  intervalDays: 0,
  ...p,
});
const log = (cardId: string, ts: number, p: Partial<ReviewLog> = {}): ReviewLog => ({
  ts,
  cardId,
  unit: cardId.split('|')[0],
  dir: 'recognize',
  grade: 3,
  correct: true,
  stateBefore: 'review',
  stabilityBefore: 1,
  stabilityAfter: 2,
  elapsedDays: 1,
  responseMs: 900,
  scope: 'pref:13',
  ...p,
});

describe('cards', () => {
  it('uses the most recent change', () => {
    expect(cardTime(card('a|recognize', { firstSeen: 5, lastReview: null }))).toBe(5);
    expect(cardTime(card('a|recognize', { firstSeen: 5, lastReview: 9 }))).toBe(9);
  });
  it('takes remote cards that are new or newer, keeps newer local ones', () => {
    const local = new Map([
      ['a|recognize', card('a|recognize', { lastReview: 2000, reps: 3 })],
      ['b|recognize', card('b|recognize', { lastReview: 5000, reps: 4 })],
    ]);
    const remote = [
      card('a|recognize', { lastReview: 3000, reps: 4 }), // newer → apply
      card('b|recognize', { lastReview: 4000, reps: 3 }), // older → keep local
      card('c|recognize', { lastReview: 100 }), // missing locally → apply
    ];
    expect(cardsToApply(local, remote).map((c) => c.id)).toEqual(['a|recognize', 'c|recognize']);
  });
  it('breaks ties by number of reviews', () => {
    const local = new Map([['a|recognize', card('a|recognize', { lastReview: 2000, reps: 3 })]]);
    expect(cardsToApply(local, [card('a|recognize', { lastReview: 2000, reps: 5 })])).toHaveLength(1);
    expect(cardsToApply(local, [card('a|recognize', { lastReview: 2000, reps: 3 })])).toHaveLength(0);
  });
});

describe('review log', () => {
  it('adds only entries not stored yet, without duplicates or local ids', () => {
    const localKeys = new Set([logKey(log('a|recognize', 1))]);
    const remote = [log('a|recognize', 1), log('a|recognize', 2, { id: 77 }), log('a|recognize', 2), log('b|locate', 2)];
    const add = logsToAdd(localKeys, remote);
    expect(add.map(logKey)).toEqual(['a|recognize@2', 'b|locate@2']);
    expect(add.every((l) => l.id === undefined)).toBe(true);
  });
  it('groups by day for upload', () => {
    const byDay = logsByDay([log('a|recognize', 1, { id: 3 }), log('a|recognize', 2), log('a|recognize', 100)], (ts) => (ts < 50 ? 'd1' : 'd2'));
    expect([...byDay.keys()]).toEqual(['d1', 'd2']);
    expect(byDay.get('d1')).toHaveLength(2);
    expect(byDay.get('d1')![0].id).toBeUndefined();
  });
});

describe('snapshots', () => {
  it('keeps the higher score per day', () => {
    const local = [{ date: '2026-01-01', introduced: 1, familiar: 0, mastered: 0, score: 5 }];
    const remote = [
      { date: '2026-01-01', introduced: 2, familiar: 0, mastered: 0, score: 9 },
      { date: '2026-01-02', introduced: 2, familiar: 0, mastered: 0, score: 1 },
      { date: '2026-01-01', introduced: 0, familiar: 0, mastered: 0, score: 3 },
    ];
    expect(snapshotsToApply(local, remote).map((s) => s.score)).toEqual([9, 1]);
  });
});

describe('settings', () => {
  type S = { activePrefs: string[]; travelColors: Record<string, string>; theme: string; sideWidth: number };
  const local: S = { activePrefs: ['13'], travelColors: { lived: '#111' }, theme: 'washi', sideWidth: 400 };
  it('takes each setting from whichever device changed it last', () => {
    // this device changed the colors later; the other device chose the studying prefectures later
    const remote: S = { activePrefs: ['13', '27'], travelColors: { lived: '#999' }, theme: 'washi', sideWidth: 500 };
    const r = mergeSettingFields(local, { activePrefs: 100, travelColors: 300 }, remote, { activePrefs: 200, travelColors: 250, sideWidth: 900 }, ['sideWidth']);
    expect(r.next).toEqual({ activePrefs: ['13', '27'], travelColors: { lived: '#111' }, theme: 'washi', sideWidth: 400 });
    expect(r.taken).toEqual({ activePrefs: 200 });
    expect(r.localNewer).toBe(true); // the colors still need uploading
  });
  it('keeps local values when the remote copy has no newer change', () => {
    const r = mergeSettingFields(local, { theme: 50 }, { ...local, theme: 'sumi' }, { theme: 50 });
    expect(r.next.theme).toBe('washi');
    expect(r.taken).toEqual({});
    expect(r.localNewer).toBe(false);
  });
  it('a fresh device takes every setting that was ever changed elsewhere', () => {
    const r = mergeSettingFields(local, {}, { ...local, activePrefs: ['01'], theme: 'sumi' }, { activePrefs: 10, theme: 0 });
    expect(r.next.activePrefs).toEqual(['01']);
    expect(r.next.theme).toBe('washi'); // never changed there (time 0): stays this device's own
  });
  it('merges per-prefecture settings one prefecture at a time (removals too)', () => {
    type P = { prefReview: Record<string, { newPerDay: number }> };
    // here: Tokyo changed at 300, Osaka removed at 250; there: Hokkaido added at 200, Tokyo changed at 100, Osaka kept (50)
    const mine: P = { prefReview: { '13': { newPerDay: 5 } } };
    const theirs: P = { prefReview: { '01': { newPerDay: 3 }, '13': { newPerDay: 9 }, '27': { newPerDay: 7 } } };
    const r = mergeSettingFields(mine, { prefReview: 300, 'prefReview:13': 300, 'prefReview:27': 250 }, theirs, { prefReview: 200, 'prefReview:01': 200, 'prefReview:13': 100, 'prefReview:27': 50 }, [], ['prefReview']);
    expect(r.next.prefReview).toEqual({ '01': { newPerDay: 3 }, '13': { newPerDay: 5 } });
    expect(r.taken).toEqual({ 'prefReview:01': 200, prefReview: 200 });
    expect(r.localNewer).toBe(true);
    // a copy from an older version (one time for the whole setting) still replaces it when newer
    const old = mergeSettingFields(mine, { prefReview: 100, 'prefReview:13': 100 }, theirs, { prefReview: 400 }, [], ['prefReview']);
    expect(old.next.prefReview).toEqual(theirs.prefReview);
  });
});

describe('notes', () => {
  it('keeps both texts when they differ', () => {
    expect(combineNotes('mine', 'theirs')).toBe('theirs\n\nmine');
    expect(combineNotes('same', 'same')).toBe('same');
    expect(combineNotes('abc', 'abc def')).toBe('abc def');
    expect(combineNotes('', 'x')).toBe('x');
  });
});
