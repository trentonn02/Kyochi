import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AtlasDB } from '../data/db';
import { Planner } from '../quiz/planner';
import { DEFAULT_SETTINGS } from '../settings/settings';
import { DEFAULT_OPTIONS } from '../srs/scheduler';
import { getAllCards, getAllLogs } from '../storage/store';
import { judgeCountry, normName } from './answer';
import type { Country } from './data';
import { WorldProgress } from './progress';

const raw = JSON.parse(fs.readFileSync('public/data/world/africa.json', 'utf8')).countries as any[];
const all = raw.map((r) => ({ ...r, pref: 'africa', name: r.ja ?? r.code, fullName: r.ja ?? r.code, en: r.en ?? r.code, parent: null, kind: r.quiz ? 'city' : 'unassigned' })) as Country[];
const quiz = all.filter((c) => c.kind !== 'unassigned');
const by = (code: string) => quiz.find((c) => c.code === code)!;
const judge = (s: string, code: string) => judgeCountry(s, by(code), quiz);

describe('country names', () => {
  it('has 54 countries, and no two share an accepted name', () => {
    expect(quiz).toHaveLength(54);
    const seen = new Map<string, string>();
    for (const c of quiz)
      for (const f of [c.name, c.en, ...c.alt].map(normName)) {
        expect(f, c.code).not.toBe('');
        expect(seen.get(f) ?? c.code, f).toBe(c.code);
        seen.set(f, c.code);
      }
  });
  it('accepts Japanese and English spellings', () => {
    for (const [s, c] of [['えじぷと', 'EGY'], ['カーボ・ヴェルデ', 'CPV'], ['Ivory coast', 'CIV'], ["cote d'ivoire", 'CIV'], ['The Gambia', 'GMB'], ['みなみあふりか', 'ZAF'], ['sao tome & principe', 'STP'], ['guinea bissau', 'GNB']]) expect(judge(s, c), s).toBe('correct');
  });
  it('gives a near miss a second try, but never for another country', () => {
    expect(judge('エチオビア', 'ETH')).toBe('close');
    expect(judge('Moroco', 'MAR')).toBe('close');
    expect(judge('コンゴ', 'COD')).toBe('close');
    expect(judge('ザンビア', 'GMB')).toBe('wrong');
    expect(judge('Niger', 'NGA')).toBe('wrong');
    expect(judge('ギニア', 'GNQ')).toBe('wrong');
  });
});

describe('separate progress', () => {
  it('runs the main question picker on countries without touching the Japanese database', async () => {
    const db = new AtlasDB({ meta: {} as any, regions: [], prefectures: [{ code: 'africa' } as any], units: all });
    const p = new WorldProgress((c) => db.unit(c)?.pref);
    await p.load();
    const planner = new Planner(db, { type: 'pref', code: 'africa' }, { ...DEFAULT_SETTINGS, newPerDay: 5, prefReview: {} }, p, 1);
    expect(planner.summary().newLeft).toBe(5);
    const item = planner.next()!;
    expect(item.kind).toBe('intro');
    await p.ensureCard(item.unit, 'recognize');
    expect(planner.summary().newLeft).toBe(4);
    const options = planner.options(item.unit);
    expect(new Set(options).size).toBe(4);
    expect(options.some((c) => db.unit(c)!.kind === 'unassigned')).toBe(false);
    await p.answer(item.unit, 'recognize', 3, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS);
    expect(await p.logs()).toHaveLength(1);
    expect(await p.undoLast()).toBe(true);
    expect(p.get(item.unit, 'recognize')!.reps).toBe(0);
    expect(await p.logs()).toHaveLength(0);
    await p.answer(item.unit, 'recognize', 3, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS);
    await p.reset('africa');
    expect(p.level(item.unit)).toBe(0);
    expect(await p.logs()).toHaveLength(1);
    expect(await getAllCards()).toHaveLength(0);
    expect(await getAllLogs()).toHaveLength(0);
  });
});
