import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { geoArea } from 'd3-geo';
import { feature } from 'topojson-client';
import { describe, expect, it } from 'vitest';
import { AtlasDB } from '../data/db';
import { Course } from '../quiz/course';
import { dailyCapProgress, Planner } from '../quiz/planner';
import { DEFAULT_SETTINGS } from '../settings/settings';
import { DEFAULT_OPTIONS } from '../srs/scheduler';
import { getAllCards, getAllLogs } from '../storage/store';
import { isMisspelling, judgeCountry, normName } from './answer';
import { CONTINENTS, studiedContinents, toMercator, WHOLE_WORLD, type Country, type PlacedMap } from './data';
import { circleKm, moved, padded, toPlane } from './projection';
import { WorldProgress } from './progress';
import { WorldStore } from './store';

const COUNTS = { africa: 54, asia: 49, europe: 45, 'north-america': 24, 'south-america': 12, oceania: 16 };
const files = Object.keys(COUNTS).map((id) => ({ id, ...JSON.parse(fs.readFileSync(`public/data/world/${id}.json`, 'utf8')) }));
const raw = files.flatMap((f) => f.countries.map((r: any) => ({ ...r, pref: f.id }))) as any[];
const all = raw.map((r) => ({ ...r, name: r.ja ?? r.code, fullName: r.ja ?? r.code, en: r.en ?? r.code, parent: null, kind: !r.quiz ? 'unassigned' : r.tiny ? 'town' : 'city' })) as Country[];
const quiz = all.filter((c) => c.kind !== 'unassigned');
const by = (code: string) => quiz.find((c) => c.code === code)!;
const judge = (s: string, code: string) => judgeCountry(s, by(code), quiz);

describe('country names', () => {
  it('has every country once, and no two share an accepted name', () => {
    for (const [id, n] of Object.entries(COUNTS)) expect(quiz.filter((c) => c.pref === id), id).toHaveLength(n);
    expect(new Set(quiz.map((c) => c.code)).size).toBe(200);
    const seen = new Map<string, string>();
    for (const c of quiz)
      for (const f of [c.name, c.en, ...c.alt].map(normName)) {
        expect(f, c.code).not.toBe('');
        expect(seen.get(f) ?? c.code, f).toBe(c.code);
        seen.set(f, c.code);
      }
  });
  it('accepts Japanese and English spellings', () => {
    for (const [s, c] of [['えじぷと', 'EGY'], ['カーボ・ヴェルデ', 'CPV'], ['Ivory coast', 'CIV'], ["cote d'ivoire", 'CIV'], ['The Gambia', 'GMB'], ['みなみあふりか', 'ZAF'], ['sao tome & principe', 'STP'], ['guinea bissau', 'GNB'], ['Sao Tome and Principe', 'STP'], ['Cote dIvoire', 'CIV'], ['Turkiye', 'TUR'], ['timor leste', 'TLS']]) expect(judge(s, c), s).toBe('correct');
  });
  it('needs no special characters for any name', () => {
    for (const c of quiz)
      for (const f of [c.en, ...c.alt].filter((n) => /^[a-z]/i.test(n))) {
        const plain = f.normalize('NFD').replace(/&/g, 'and').replace(/[^a-z ]/gi, '');
        expect(judge(plain, c.code), plain).toBe('correct');
      }
  });
  it('recognizes misspellings that can only mean one country (optional setting)', () => {
    const ok = (s: string, code: string) => isMisspelling(s, by(code), quiz);
    for (const [s, c] of [['lichtenstien', 'LIE'], ['Lichtenstein', 'LIE'], ['Kirgistan', 'KGZ'], ['Kazakstan', 'KAZ'], ['Phillipines', 'PHL'], ['Morroco', 'MAR'], ['Columbia', 'COL'], ['Equador', 'ECU'], ['Azerbijan', 'AZE'], ['Mauritainia', 'MRT'], ['Egipt', 'EGY'], ['Lybia', 'LBY'], ['sao tomey and principe', 'STP'], ['Madagasgar', 'MDG'], ['Venezuala', 'VEN'], ['エチオビア', 'ETH'], ['リヒテンシタイン', 'LIE']]) expect(ok(s, c), s).toBe(true);
    for (const [s, c] of [['Nigera', 'NGA'], ['Nigera', 'NER'], ['North Sudan', 'SDS'], ['West Timor', 'TLS'], ['Siberia', 'SRB'], ['England', 'FIN'], ['Persia', 'RUS'], ['Iberia', 'LBR'], ['Tasmania', 'TZA'], ['Korea', 'KOR'], ['スロベキア', 'SVN'], ['Java', 'CUB'], ['', 'FRA'], ['x', 'FRA'], ['Europe', 'PER']]) expect(ok(s, c), s).toBe(false);
    // no country's name is ever a misspelling of another's
    for (const c of quiz) for (const o of quiz) if (o !== c) for (const n of [o.name, o.en]) expect(isMisspelling(n, c, quiz), `${n} for ${c.en}`).toBe(false);
  });
  it('gives a near miss a second try, but never for another country', () => {
    expect(judge('エチオビア', 'ETH')).toBe('close');
    expect(judge('Moroco', 'MAR')).toBe('close');
    expect(judge('コンゴ', 'COD')).toBe('close');
    for (const [s, c] of [['ドミニカ', 'DMA'], ['ドミニカ', 'DOM'], ['Korea', 'KOR'], ['Korea', 'PRK']]) expect(judge(s, c), s).toBe('close');
    expect(judge('ドミニカ国', 'DOM')).toBe('wrong');
    expect(judge('Dominica', 'DOM')).toBe('wrong');
    expect(judge('アイルランド', 'ISL')).toBe('wrong');
    expect(judge('Slovakia', 'SVN')).toBe('wrong');
    expect(judge('ザンビア', 'GMB')).toBe('wrong');
    expect(judge('Niger', 'NGA')).toBe('wrong');
    expect(judge('ギニア', 'GNQ')).toBe('wrong');
  });
});

describe('tiny countries', () => {
  it('marks microstates and small island countries, and groups only those', () => {
    for (const c of ['VAT', 'SMR', 'MCO', 'LIE', 'AND', 'MLT', 'SGP', 'MDV', 'BRB', 'NRU', 'TUV']) expect(by(c).kind, c).toBe('town');
    for (const c of ['LUX', 'CYP', 'JAM', 'FJI', 'BRN', 'QAT']) expect(by(c).kind, c).toBe('city');
    for (const f of files)
      for (const g of f.groups)
        for (const c of g.codes) {
          const u = by(c);
          expect(u.kind, c).toBe('town');
          expect(u.label[0] > g.box[0] && u.label[0] < g.box[2] && u.label[1] > g.box[1] && u.label[1] < g.box[3], c).toBe(true);
        }
  });
  it('can be left out, and their answer options come from their own continent', () => {
    const db = new AtlasDB({ meta: {} as any, regions: [], prefectures: files.map((f) => ({ code: f.id }) as any), units: all });
    const cats = { ...DEFAULT_SETTINGS.categories, city: true, town: false };
    expect(db.learningUnits({ type: 'pref', code: 'europe' }, cats, true).map((u) => u.code)).not.toContain('VAT');
    expect(db.learningUnits({ type: 'pref', code: 'europe' }, { ...cats, town: true }, true)).toHaveLength(45);
    const p = new WorldProgress((c) => db.unit(c)?.pref);
    const settings = { ...DEFAULT_SETTINGS, categories: { ...cats, town: true }, prefReview: {} };
    for (const c of quiz) {
      const options = new Planner(db, { type: 'pref', code: c.pref }, settings, p, 1).options(c.code);
      expect(new Set(options).size, c.code).toBe(4);
      expect(options, c.code).toContain(c.code);
      expect(options.every((o) => by(o)?.pref === c.pref), c.code).toBe(true);
    }
  });
});

describe('Mercator', () => {
  const layer = (topo: any, l: string) => new Map((feature(topo, topo.objects[l]) as any).features.map((f: any) => [f.properties.code, f]));
  const load = (id: string): PlacedMap => {
    const topo = JSON.parse(fs.readFileSync(`public/data/world/${id}.topo.json`, 'utf8'));
    const places = id === WHOLE_WORLD ? JSON.parse(fs.readFileSync('public/data/world/world.json', 'utf8')).places : {};
    const db = new AtlasDB({ meta: {} as any, regions: [], prefectures: [], units: all.map((c) => ({ ...c, ...places[c.code] })) });
    return { id, projection: 'equal', db, groups: files.find((f) => f.id === id)?.groups ?? [], geometry: { units: layer(topo, 'units'), aggregates: new Map(), prefs: new Map() } as any, land: layer(topo, 'land') as any };
  };
  const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  it('puts every map back at real places', () => {
    const middles: Record<string, number> = { africa: 18, asia: 90, europe: 14, 'north-america': -92, 'south-america': -60, oceania: 165, world: 11 };
    const real: Record<string, [string, number, number][]> = {
      africa: [['EGY', 30, 27], ['ZAF', 24, -29]], asia: [['JPN', 138, 36], ['IND', 79, 22]], europe: [['FRA', 2.5, 46.7], ['ISL', -18.7, 65]],
      'north-america': [['GRL', -40, 73], ['CUB', -78, 21.5]], 'south-america': [['CHL', -71, -36], ['BRA', -52, -11]], oceania: [['WSM', -172.3, -13.7], ['AUS', 134, -25]],
      world: [['JPN', 138, 36], ['WSM', -172.3, -13.7], ['GRL', -40, 73], ['CHL', -71, -36]],
    };
    for (const [id, mid] of Object.entries(middles)) {
      const m = toMercator(load(id));
      for (const [c, lon, lat] of real[id]) {
        const [x, y] = m.db.unit(c)!.label;
        expect(Math.abs(wrap(x + mid - lon)), `${id} ${c}`).toBeLessThan(5);
        expect(Math.abs(y - lat), `${id} ${c}`).toBeLessThan(5);
      }
      for (const c of quiz.filter((q) => id === WHOLE_WORLD || q.pref === id)) {
        const { label, bbox: b } = m.db.unit(c.code)!;
        expect([...label, ...b].every(Number.isFinite) && b[2] > b[0] && b[3] > b[1] && b[3] < 84, `${id} ${c.code}`).toBe(true);
      }
      for (const l of [m.geometry.units, m.land]) for (const [c, f] of l) expect(geoArea(f as any), `${id} ${c}`).toBeLessThan(3);
      for (const g of m.groups) for (const c of g.codes) {
        const { label } = m.db.unit(c)!;
        expect(label[0] > g.box[0] && label[0] < g.box[2] && label[1] > g.box[1] && label[1] < g.box[3], c).toBe(true);
      }
    }
  });
  it('keeps the 49th parallel straight', () => {
    const f = toMercator(load(WHOLE_WORLD)).geometry.units.get('USA') as any;
    const border = f.geometry.coordinates.flat(2).filter(([x, y]: number[]) => x + 11 > -122 && x + 11 < -96 && y > 48);
    expect(border.length).toBeGreaterThan(20);
    for (const [, y] of border) expect(Math.abs(y - 49)).toBeLessThan(0.15);
  });
  it('measures distances where they are', () => {
    // 1000 km north of 60°N is about 9° of latitude; on the equal-area maps it is 2 units anywhere
    expect(moved('mercator', [0, 0], 1112, 0)[0]).toBeCloseTo(10, 1);
    expect(moved('mercator', [0, 60], 556, 0)[0]).toBeCloseTo(10, 1);
    expect(moved('equal', [0, 5], 1000, 0)[0]).toBeCloseTo(2);
    expect(toPlane(moved('equal', [0, 5], 0, 1000)[1]) - toPlane(5)).toBeCloseTo(2);
    expect(padded([-120, 60, -60, 83], 100)[0]).toBeGreaterThan(-180); // never past the map's edge
    expect(75 + circleKm('mercator', [0, 75], 1500) / 111).toBeLessThan(90);
  });
});

describe('the whole world', () => {
  it('has every outline the right way round (an inside-out one fills the whole map)', () => {
    for (const id of [...Object.keys(COUNTS), 'world']) {
      const topo = JSON.parse(fs.readFileSync(`public/data/world/${id}.topo.json`, 'utf8'));
      for (const layer of ['units', 'land']) for (const f of (feature(topo, topo.objects[layer]) as any).features) expect(geoArea(f), `${id} ${f.properties.code}`).toBeLessThan(1);
    }
  });
  it('has a map with every country at its place', () => {
    const { places } = JSON.parse(fs.readFileSync('public/data/world/world.json', 'utf8'));
    const topo = JSON.parse(fs.readFileSync('public/data/world/world.topo.json', 'utf8'));
    const drawn = new Set(topo.objects.units.geometries.map((g: any) => g.properties.code));
    for (const c of all) {
      expect(drawn.has(c.code), c.code).toBe(true);
      const { label, bbox } = places[c.code];
      expect([...label, ...bbox].every(Number.isFinite), c.code).toBe(true);
    }
    const x = (c: string) => places[c].label[0], y = (c: string) => places[c].label[1];
    // west to east, up to the cut in the Pacific, and north to south
    for (const l of [['USA', 'BRA', 'FRA', 'EGY', 'IND', 'JPN', 'NZL', 'WSM']]) for (let i = 1; i < l.length; i++) expect(x(l[i]), l[i]).toBeGreaterThan(x(l[i - 1]));
    for (const l of [['NOR', 'ITA', 'TCD', 'AGO', 'ZAF']]) for (let i = 1; i < l.length; i++) expect(y(l[i]), l[i]).toBeLessThan(y(l[i - 1]));
  });
  const db = new AtlasDB({ meta: {} as any, regions: [], prefectures: files.map((f) => ({ code: f.id }) as any), units: all });
  const settings = { ...DEFAULT_SETTINGS, newPerDay: 3, prefReview: { asia: { newPerDay: 1, desiredRetention: 0.9 } } };
  const course = (p: WorldProgress) => new Course(CONTINENTS.map((c) => new Planner(db, { type: 'pref', code: c.id }, settings, p, 1)));
  it('covers every country, each continent with its own daily allowance', () => {
    const s = course(new WorldProgress((c) => db.unit(c)?.pref)).summary();
    expect(s.total).toBe(200);
    expect(s.newLeft).toBe(5 * 3 + 1);
    expect(studiedContinents(['asia'])).toHaveLength(5);
    expect(studiedContinents(CONTINENTS.map((c) => c.id))).toHaveLength(6);
  });
  it('extra study ends for a continent once nothing there can move up today', async () => {
    const p = new WorldProgress((c) => db.unit(c)?.pref, new WorldStore('extra-study-test'));
    const now = Date.now();
    const units = [by('FRA'), by('DEU')];
    for (const u of units) await p.ensureCard(u.code, 'recognize', now);
    expect(dailyCapProgress(units, p, now)).toBe(0);
    let n = 0;
    while (dailyCapProgress(units, p, now) < 1 && n++ < 20) for (const u of units) await p.answer(u.code, 'recognize', 3, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS, now + n * 1000);
    expect(dailyCapProgress(units, p, now)).toBe(1);
    expect(n).toBeGreaterThan(1);
  });
  it('whole world study asks about every studied country and no other, without repeating a missed one', async () => {
    const p = new WorldProgress((c) => db.unit(c)?.pref, new WorldStore('whole-world-test'));
    const now = Date.now();
    const codes = ['FRA', 'JPN', 'BRA', 'AUS', 'EGY', 'USA', 'VAT', 'KEN'];
    for (const c of codes) for (let i = 0; i < 5; i++) await p.answer(c, 'recognize', 3, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS, now - (40 - i * 9) * 86_400_000);
    await p.answer('FRA', 'recognize', 1, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS, now); // the only one that can still grow
    const planner = new Planner(db, { type: 'japan' }, settings, p, 1);
    const asked = Array.from({ length: 80 }, () => planner.randomNext(now, { mix: true })!.unit);
    expect([...new Set(asked)].sort()).toEqual([...codes].sort());
    asked.forEach((c, i) => i && expect(c).not.toBe(asked[i - 1]));
  });
  it('random study follows its continents, formats and questions in a row', async () => {
    const p = new WorldProgress((c) => db.unit(c)?.pref, new WorldStore('world-random-settings-test'));
    const now = Date.now();
    for (const c of ['FRA', 'DEU', 'ITA', 'JPN', 'CHN', 'IND', 'BRA', 'PER', 'CHL'])
      for (const d of ['recognize', 'locate'] as const) for (let i = 0; i < 5; i++) await p.answer(c, d, 3, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS, now - (40 - i * 9) * 86_400_000);
    const planner = new Planner(db, { type: 'japan' }, settings, p, 1);
    const only = new Set(['europe', 'asia']);
    let run: { stay: string; n: number } | null = null;
    for (let i = 0; i < 30; i++) {
      const turn = !run ? {} : run.n < 3 ? { stay: run.stay } : { leave: run.stay };
      const item = planner.randomNext(now, { only, formatsOff: new Set(['locate', 'typed'] as const), mix: true, ...turn })!;
      expect(item).toMatchObject({ kind: 'recognize', typed: false });
      const at = db.unit(item.unit)!.pref;
      expect(only.has(at)).toBe(true);
      if (run) expect(at === run.stay).toBe(run.n < 3);
      run = run?.stay === at ? { stay: at, n: run.n + 1 } : { stay: at, n: 1 };
    }
  });
  it('keeps asking until the cap even with a single studied country', async () => {
    const p = new WorldProgress((c) => db.unit(c)?.pref, new WorldStore('one-country-test'));
    const now = Date.now();
    const planner = new Planner(db, { type: 'pref', code: 'asia' }, { ...settings, newPerDay: 0, prefReview: {} }, p, 1);
    await p.ensureCard('JPN', 'recognize', now);
    let n = 0;
    for (; n < 30 && !(n && planner.dailyLimitReached(now)); n++) {
      const item = n ? planner.next(now, { practiceAhead: true }) : { kind: 'recognize' as const };
      expect(item, `question ${n + 1}`).not.toBeNull();
      await p.answer('JPN', item!.kind === 'locate' ? 'locate' : 'recognize', 3, { responseMs: 1, scope: 'x' }, DEFAULT_OPTIONS, now);
    }
    expect(n).toBeLessThan(30);
    expect(dailyCapProgress([by('JPN')], p, now)).toBe(1);
    // continents never started, with no new countries allowed, don't hold the limit back
    const none = { ...settings, newPerDay: 0, prefReview: {} };
    expect(new Course(CONTINENTS.map((c) => new Planner(db, { type: 'pref', code: c.id }, none, p, 1))).dailyLimitReached(now)).toBe(true);
    expect(course(p).dailyLimitReached(now)).toBe(false);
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
