import { describe, expect, it } from 'vitest';
import { activitySeries, logsInPeriod, periodStart, periodSummary, reviewsByDay } from './stats';
import { formatDuration, studyTimeByDay, totalStudyTime } from './studyTime';
import { localDate } from '../srs/progress';
import type { ReviewLog } from '../srs/types';

const DAY = 86_400_000;
const now = new Date(2026, 10, 28, 15, 0).getTime(); // 2026-11-28 15:00 local
const log = (daysAgo: number, unit: string, correct: boolean): ReviewLog =>
  ({ ts: now - daysAgo * DAY, unit, correct, cardId: unit + '|recognize', dir: 'recognize', grade: correct ? 3 : 1, stateBefore: 'review', stabilityBefore: 1, stabilityAfter: 2, elapsedDays: 1, responseMs: 1000, scope: 'pref:13' }) as ReviewLog;

const logs = [log(0, '13101', true), log(0, '13102', false), log(5, '13101', true), log(40, '13101', true), log(200, '27100', false), log(500, '13101', true)];
const tokyo = new Set(['13101', '13102']);

describe('periods', () => {
  it('start dates', () => {
    expect(periodStart('all', now)).toBe('');
    expect(periodStart('30d', now)).toBe('2026-10-30'); // today + 29 previous days
    expect(periodStart('12m', now)).toBe('2025-12-01'); // 12 calendar months incl. November 2026
  });
  it('accuracy replaces correct/incorrect counts, per period and scope', () => {
    expect(periodSummary(logsInPeriod(logs, tokyo, periodStart('30d', now)))).toEqual({ reviews: 3, correct: 2, accuracy: 2 / 3 });
    expect(periodSummary(logsInPeriod(logs, tokyo, '')).reviews).toBe(5);
    expect(periodSummary([]).accuracy).toBeNull();
  });
  it('activity: 30 daily buckets, 12 monthly buckets, all-time from the first month', () => {
    const tm = new Map([[localDate(now), 90_000]]);
    const d = activitySeries(logsInPeriod(logs, tokyo, periodStart('30d', now)), '30d', tm, now);
    expect(d).toHaveLength(30);
    expect(d[29]).toMatchObject({ key: '2026-11-28', reviews: 2, correct: 1, ms: 90_000 });
    expect(activitySeries(logs, '12m', new Map(), now)).toHaveLength(12);
    const all = activitySeries(logs, 'all', new Map(), now);
    expect(all[0].key).toBe(localDate(now - 500 * DAY).slice(0, 7));
    expect(all.reduce((a, b) => a + b.reviews, 0)).toBe(logs.length);
  });
  it('heatmap counts per day within the scope', () => {
    const m = reviewsByDay(logs, tokyo);
    expect(m.get(localDate(now))).toBe(2);
    expect([...m.values()].reduce((a, b) => a + b, 0)).toBe(5);
  });
});

describe('study time', () => {
  const st = { '2026-11-28': { '13': 600_000, '27': 60_000 }, '2026-01-02': { '13': 3_600_000 } };
  it('totals by prefecture and period', () => {
    expect(totalStudyTime(st, new Set(['13']), '')).toBe(4_200_000);
    expect(totalStudyTime(st, new Set(['13']), '2026-10-30')).toBe(600_000);
    expect(totalStudyTime(st, new Set(['13', '27']), '')).toBe(4_260_000); // whole country = all prefectures
    expect(studyTimeByDay(st, new Set(['27'])).get('2026-11-28')).toBe(60_000);
  });
  it('formats durations', () => {
    expect(formatDuration(0, 'ja')).toBe('0分');
    expect(formatDuration(30_000, 'en')).toBe('<1 min');
    expect(formatDuration(5 * 60_000, 'ja')).toBe('5分');
    expect(formatDuration(83 * 60_000, 'ja')).toBe('1時間 23分');
    expect(formatDuration(120 * 60_000, 'en')).toBe('2 h');
  });
});

describe('dueByDay', () => {
  it('counts reviews per future day, skipping today and unstudied cards', async () => {
    const { dueByDay } = await import('./stats');
    const now = new Date(2026, 10, 29, 12).getTime();
    const day = 86_400_000;
    const cards: Record<string, { reps: number; due: number }> = {
      'a:recognize': { reps: 2, due: now + 2 * day },
      'a:locate': { reps: 1, due: now + 2 * day },
      'b:recognize': { reps: 1, due: now + 3600_000 }, // later today: not a future cell
      'c:recognize': { reps: 0, due: now + day }, // never studied
    };
    const m = dueByDay([{ code: 'a' }, { code: 'b' }, { code: 'c' }] as any, { get: (u: string, d: string) => cards[`${u}:${d}`] as any }, now);
    expect([...m.entries()]).toEqual([['2026-12-01', 2]]);
  });
});
