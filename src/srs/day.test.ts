import { afterEach, describe, expect, it } from 'vitest';
import { nextDayStart, setDayConfig, studyDay } from './day';

const H = 3_600_000;

describe('study day', () => {
  afterEach(() => setDayConfig('', 0));

  it('counts days in the chosen time zone, starting at the chosen hour', () => {
    setDayConfig('Asia/Tokyo', 4);
    // 2026-12-08 03:30 JST = 2026-12-07 18:30 UTC: still the 7th's study day (it ends at 04:00 JST)
    expect(studyDay(Date.UTC(2026, 11, 7, 18, 30))).toBe('2026-12-07');
    // 04:00 JST on the 8th = 19:00 UTC on the 7th: the 8th begins
    expect(studyDay(Date.UTC(2026, 11, 7, 19, 0))).toBe('2026-12-08');
    // late evening JST stays on the same day
    expect(studyDay(Date.UTC(2026, 11, 8, 14, 0))).toBe('2026-12-08');
  });

  it('finds the next reset', () => {
    setDayConfig('Asia/Tokyo', 4);
    const now = Date.UTC(2026, 11, 8, 2, 15); // 11:15 JST
    expect(nextDayStart(now)).toBe(Date.UTC(2026, 11, 8, 19, 0)); // 04:00 JST on the 9th
    setDayConfig('UTC', 0);
    expect(nextDayStart(Date.UTC(2026, 11, 8, 23, 59, 30))).toBe(Date.UTC(2026, 11, 9));
    expect(nextDayStart(Date.UTC(2026, 11, 8, 0, 0, 0))).toBe(Date.UTC(2026, 11, 9));
  });

  it('ignores an unknown time zone', () => {
    setDayConfig('Not/AZone', 0);
    const t = Date.UTC(2026, 5, 1, 12);
    const d = new Date(t);
    expect(studyDay(t)).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    expect(nextDayStart(t) - t).toBeLessThanOrEqual(24 * H + 60_000);
  });
});
