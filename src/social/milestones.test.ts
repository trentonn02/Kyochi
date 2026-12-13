import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AtlasDB } from '../data/db';
import { advanceMilestones, currentMilestones, type Milestones } from './milestones';

const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../public/data/units.json'), 'utf8'));
const db = new AtlasDB(raw);
const ALL = { city: true, town: true, village: true, specialWard: true, cityWard: true };
const base = { categories: ALL, includeNorthern: false, includeTokyoIslands: true };

describe('friend feed milestones', () => {
  it('reads tiers and the overall 5% step from the learning levels', () => {
    // every place in Tokyo fully learned, nothing else
    const level = (code: string) => (db.unit(code)?.pref === '13' ? 5 : 0);
    const m = currentMilestones(db, { ...base, activePrefs: ['13', 'xx'] }, { level });
    expect(m.act).toEqual(['13']); // unknown codes dropped
    expect(m.tiers).toEqual({ '13': 4 }); // diamond
    const all = db.learningUnits({ type: 'japan' }, ALL, false, true);
    const share = all.filter((u) => u.pref === '13').length / all.length;
    expect(m.pct).toBe(Math.floor((share * 100) / 5) * 5); // a 5% step, rounded down
    // Hokkaido and Tokyo together pass the next step
    const level2 = (code: string) => (['13', '01'].includes(db.unit(code)?.pref ?? '') ? 5 : 0);
    const share2 = all.filter((u) => ['13', '01'].includes(u.pref)).length / all.length;
    expect(currentMilestones(db, { ...base, activePrefs: [] }, { level: level2 }).pct).toBe(Math.floor((share2 * 100) / 5) * 5);
    expect(share2 * 100).toBeGreaterThan(5);
  });

  it('announces nothing on the first publish, then only what is new', () => {
    const t0 = 1_000_000;
    const start: Milestones = { act: ['13'], tiers: { '13': 1 }, pct: 5 };
    const first = advanceMilestones(null, start, t0);
    expect(first.ev).toEqual([]);

    const next: Milestones = { act: ['13', '27'], tiers: { '13': 3, '27': 1 }, pct: 15 };
    const second = advanceMilestones(first, next, t0 + 1000);
    expect(second.ev).toEqual(
      expect.arrayContaining([
        { t: t0 + 1000, k: 'study', p: '27' },
        { t: t0 + 1000, k: 'tier', p: '13', v: 3 },
        { t: t0 + 1000, k: 'tier', p: '27', v: 1 },
        { t: t0 + 1000, k: 'pct', v: 15 },
      ])
    );
    expect(second.added).toBe(4);

    // dropping back and climbing again: a tier or step already reached isn't announced twice
    const dip = advanceMilestones(second, { act: ['13', '27'], tiers: { '13': 2, '27': 1 }, pct: 10 }, t0 + 2000);
    expect(dip.added).toBe(0);
    const back = advanceMilestones(dip, next, t0 + 3000);
    expect(back.added).toBe(0);
    expect(back.ev).toHaveLength(4); // the earlier events are kept
  });

  it('forgets events older than 90 days', () => {
    const day = 86_400_000;
    const prev = { ms: { act: [], tiers: {}, pct: 0 }, ev: [{ t: 0, k: 'pct' as const, v: 5 }] };
    expect(advanceMilestones(prev, { act: [], tiers: {}, pct: 0 }, 91 * day).ev).toEqual([]);
  });
});

describe('tiers and your own feed', () => {
  it('needs exactly 100% for diamond', async () => {
    const { metalTier } = await import('../srs/tiers');
    expect(metalTier(0.99)).toBe('gold');
    expect(metalTier(1)).toBe('diamond');
    expect(metalTier(0.5)).toBe('');
    expect(metalTier(0.51)).toBe('bronze');
  });
  it('merges this device and the shared profile, each milestone once', async () => {
    const { mergeFeeds } = await import('./milestones');
    const a = [{ t: 200, k: 'tier' as const, p: '13', v: 2 }];
    const b = [{ t: 100, k: 'tier' as const, p: '13', v: 2 }, { t: 300, k: 'pct' as const, v: 5 }];
    expect(mergeFeeds(a, b)).toEqual([{ t: 300, k: 'pct', v: 5 }, { t: 100, k: 'tier', p: '13', v: 2 }]);
  });
});
