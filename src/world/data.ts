// World mode's own places. A country is described with the same fields as a municipality and a continent with the same
// fields as a prefecture, in a database of their own, so the question picker, the map and the statistics functions work
// on them unchanged — and nothing of it is ever mixed with the Japanese data.
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { AtlasDB } from '../data/db';
import type { AreaFeature, UnitGeometry } from '../data/geometry';
import type { GeoDB, Prefecture, Unit } from '../data/types';
import { WorldProgress } from './progress';

export type ContinentId = 'africa' | 'asia' | 'europe' | 'north-america' | 'south-america' | 'oceania';
/** Every continent with countries, in the order shown (their data: scripts/world). */
export const CONTINENTS: { id: ContinentId; ja: string; en: string }[] = [
  { id: 'africa', ja: 'アフリカ', en: 'Africa' },
  { id: 'asia', ja: 'アジア', en: 'Asia' },
  { id: 'europe', ja: 'ヨーロッパ', en: 'Europe' },
  { id: 'north-america', ja: '北アメリカ', en: 'North America' },
  { id: 'south-america', ja: '南アメリカ', en: 'South America' },
  { id: 'oceania', ja: 'オセアニア', en: 'Oceania' },
];
/** kilometers per degree of the maps' own flat coordinates (see scripts/world/build-world.mjs) */
export const KM_PER_DEG = 500;
/** the continents being studied: all of them, or those not set aside on the progress screen */
export function studiedContinents(off: string[]): ContinentId[] {
  const on = CONTINENTS.filter((c) => !off.includes(c.id));
  return (on.length ? on : CONTINENTS).map((c) => c.id);
}
export const continentName = (id: string, ja: boolean) => {
  const c = CONTINENTS.find((x) => x.id === id);
  return c ? (ja ? c.ja : c.en) : id;
};

export interface Country extends Unit {
  /** other accepted names (typed answers) */
  alt: string[];
  /** part of the continent (Natural Earth's subregion, e.g. "Western Africa") */
  sub: string;
  en: string;
  /** too small to see or tap on the continent's map (Vatican City, small island countries): gets a circle */
  tiny: boolean;
}

/** tiny countries too close together on the whole continent: a question about one shows this box (map coordinates) */
export interface TinyGroup {
  id: string;
  codes: string[];
  box: [number, number, number, number];
}

interface RawCountry {
  code: string;
  ja: string | null;
  en: string | null;
  alt: string[];
  sub: string;
  tiny: boolean;
  /** false: an area without an agreed status — drawn hatched, never asked */
  quiz: boolean;
  pop: number;
  areaKm2: number;
  parts: number;
  label: [number, number];
  bbox: [number, number, number, number];
  neighbors: string[];
}

export interface World {
  db: AtlasDB;
  progress: WorldProgress;
  /** country → population: better-known countries are introduced first */
  order: Record<string, number>;
  country: (code: string) => Country | undefined;
  /** a continent's countries (all without one); `tiny` false: without the tiny ones */
  countries: (continent?: string, tiny?: boolean) => Country[];
  groups: (continent: string) => TinyGroup[];
}

const get = <T>(p: string): Promise<T> =>
  fetch(new URL(p, document.baseURI)).then((r) => {
    if (!r.ok) throw new Error(`${p} ${r.status}`);
    return r.json() as Promise<T>;
  });

function toCountry(r: RawCountry, continent: string): Country {
  const name = r.ja ?? r.code;
  return {
    code: r.code,
    code6: null,
    pref: continent,
    // tiny countries are a category of their own (as towns are beside cities), so they can be left out and their answer
    // options are other tiny countries
    kind: !r.quiz ? 'unassigned' : r.tiny ? 'town' : 'city',
    name,
    fullName: name,
    kana: null,
    stemKana: null,
    suffixKana: null,
    en: r.en ?? r.code,
    romaji: null,
    gun: null,
    subpref: null,
    parent: null,
    parts: r.parts,
    areaKm2: r.areaKm2,
    label: r.label,
    bbox: r.bbox,
    neighbors: r.neighbors,
    alt: r.alt,
    sub: r.sub,
    tiny: r.tiny,
  };
}

let world: Promise<World> | null = null;
export function loadWorld(): Promise<World> {
  world ??= (async () => {
    const files = await Promise.all(CONTINENTS.map((c) => get<{ source: string; groups: TinyGroup[]; countries: RawCountry[] }>(`data/world/${c.id}.json`)));
    const units: Country[] = [];
    const order: Record<string, number> = {};
    files.forEach((f, i) => {
      for (const r of f.countries) {
        units.push(toCountry(r, CONTINENTS[i].id));
        order[r.code] = r.pop;
      }
    });
    const raw: GeoDB = {
      meta: { source: files[0].source, sourceDate: '', readingsSource: '', builtAt: '' },
      regions: [],
      prefectures: CONTINENTS.map((c) => ({ code: c.id, name: c.ja, en: c.en }) as unknown as Prefecture),
      units,
    };
    const db = new AtlasDB(raw);
    const progress = new WorldProgress((code) => db.unit(code)?.pref);
    await progress.load();
    return {
      db,
      progress,
      order,
      country: (code: string) => db.unit(code) as Country | undefined,
      countries: (continent?: string, tiny = true) => units.filter((u) => u.kind !== 'unassigned' && (!continent || u.pref === continent) && (tiny || !u.tiny)),
      groups: (continent: string) => files[CONTINENTS.findIndex((c) => c.id === continent)]?.groups ?? [],
    };
  })();
  // a failed load (e.g. offline) may be tried again
  world.catch(() => (world = null));
  return world;
}

/** the map with every continent on it (a map id beside the continents') */
export const WHOLE_WORLD = 'world';
/** the countries placed on that map: same countries, but with its own coordinates for labels and boxes */
let wholeDb: Promise<AtlasDB> | null = null;
export function loadWholeDb(world: World): Promise<AtlasDB> {
  wholeDb ??= get<{ places: Record<string, Pick<RawCountry, 'label' | 'bbox'>> }>(`data/world/${WHOLE_WORLD}.json`).then(
    ({ places }) => new AtlasDB({ meta: world.db.meta, regions: [], prefectures: world.db.prefectures, units: world.db.units.map((u) => ({ ...u, ...places[u.code] })) })
  );
  wholeDb.catch(() => (wholeDb = null));
  return wholeDb;
}

/** `land`: the other countries and territories around, drawn without names */
export interface ContinentMap {
  geometry: UnitGeometry;
  land: Map<string, AreaFeature>;
}
const maps = new Map<string, Promise<ContinentMap>>();
export function loadContinentMap(id: string): Promise<ContinentMap> {
  let p = maps.get(id);
  if (!p) {
    type Layer = GeometryCollection<{ code: string }>;
    p = get<Topology<{ units: Layer; land: Layer }>>(`data/world/${id}.topo.json`).then((topo) => {
      const layer = (l: Layer) => new Map((feature(topo, l) as unknown as { features: AreaFeature[] }).features.map((f) => [f.properties.code, f] as const));
      return { geometry: { units: layer(topo.objects.units), aggregates: new Map(), prefs: new Map() }, land: layer(topo.objects.land) };
    });
    p.catch(() => maps.delete(id));
    maps.set(id, p);
  }
  return p;
}
