import { describe, expect, it } from 'vitest';
import { AtlasDB } from '../data/db';
import type { GeoDB, Unit } from '../data/types';
import { countedMunicipalities, luminance, summarizeTravel, topPrefs, trackableUnits, withoutPassed, type TravelStatus } from './travel';

const u = (code: string, pref: string, kind: Unit['kind'], extra: Partial<Unit> = {}): Unit =>
  ({ code, code6: null, pref, kind, name: code, fullName: code, kana: null, stemKana: null, suffixKana: null, en: null, romaji: null, gun: null, subpref: null, parent: null, parts: 1, areaKm2: 1, label: [0, 0], bbox: [0, 0, 0, 0], neighbors: [], ...extra }) as Unit;

const raw: GeoDB = {
  meta: { source: '', sourceDate: '', readingsSource: '', builtAt: '' },
  regions: [],
  prefectures: [],
  units: [
    u('01100', '01', 'designated-city', { aggregate: true, children: ['01101', '01102'] }),
    u('01101', '01', 'city-ward', { parent: '01100' }),
    u('01102', '01', 'city-ward', { parent: '01100' }),
    u('01202', '01', 'city'),
    u('01695', '01', 'village', { northern: true }),
    u('13101', '13', 'special-ward'),
    u('13362', '13', 'town'),
    u('13000', '13', 'unassigned'),
  ],
};
const db = new AtlasDB(raw);

describe('travel log', () => {
  it('tracks wards individually but counts a designated city once', () => {
    expect(trackableUnits(db, false).map((x) => x.code)).toEqual(['01101', '01102', '01202', '13101', '13362']);
    const munis = countedMunicipalities(db, false);
    expect(munis.map((x) => x.code)).toEqual(['01100', '01202', '13101', '13362']);
    const st: Record<string, TravelStatus> = { '01101': 'passed', '01102': 'stayed', '13101': 'lived' };
    const { summary, prefs } = summarizeTravel(db, munis, (c) => st[c] ?? null);
    expect(summary.total).toBe(4);
    expect(summary.visited).toBe(2);
    // the city takes its strongest ward status
    expect(summary.byStatus).toEqual({ lived: 1, stayed: 1, walked: 0, passed: 0 });
    expect(summary.prefsVisited).toBe(2);
    expect(prefs.find((p) => p.code === '01')).toMatchObject({ visited: 1, total: 2 });
  });

  it('can leave passed-through places out of the visited counts', () => {
    const munis = countedMunicipalities(db, false);
    const st: Record<string, TravelStatus> = { '01101': 'passed', '01102': 'walked', '01202': 'passed', '13362': 'passed' };
    const { summary, prefs } = summarizeTravel(db, munis, withoutPassed((c) => st[c] ?? null));
    // the city still counts through its walked ward; places only passed through do not
    expect(summary.visited).toBe(1);
    expect(summary.byStatus).toEqual({ lived: 0, stayed: 0, walked: 1, passed: 0 });
    expect(summary.prefsVisited).toBe(1);
    expect(prefs.find((p) => p.code === '13')).toMatchObject({ visited: 0 });
  });

  it('ranks prefectures by visited share, then by how strongly', () => {
    const top = topPrefs(
      [
        { code: '01', visited: 1, total: 2, weight: 1 },
        { code: '13', visited: 1, total: 2, weight: 4 },
        { code: '27', visited: 0, total: 3, weight: 0 },
        { code: '47', visited: 3, total: 3, weight: 3 },
      ],
      5
    );
    expect(top.map((p) => p.code)).toEqual(['47', '13', '01']);
  });

  it('measures color darkness', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1);
  });
});
