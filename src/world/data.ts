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
/** Every continent, in the order shown. To add one: build its data (scripts/world), then set `ready`. */
export const CONTINENTS: { id: ContinentId; ja: string; en: string; ready: boolean }[] = [
  { id: 'africa', ja: 'アフリカ', en: 'Africa', ready: true },
  { id: 'asia', ja: 'アジア', en: 'Asia', ready: false },
  { id: 'europe', ja: 'ヨーロッパ', en: 'Europe', ready: false },
  { id: 'north-america', ja: '北アメリカ', en: 'North America', ready: false },
  { id: 'south-america', ja: '南アメリカ', en: 'South America', ready: false },
  { id: 'oceania', ja: 'オセアニア', en: 'Oceania', ready: false },
];
export const DEFAULT_CONTINENT: ContinentId = 'africa';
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
  /** an island country too small to see or tap on the continent's map: gets a circle */
  tiny: boolean;
}

interface RawCountry {
  code: string;
  ja: string | null;
  en: string | null;
  alt: string[];
  sub: string;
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
  countries: (continent: string) => Country[];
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
    kind: r.quiz ? 'city' : 'unassigned',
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
    tiny: r.quiz && r.areaKm2 < 6000 && r.neighbors.length === 0,
  };
}

let world: Promise<World> | null = null;
export function loadWorld(): Promise<World> {
  world ??= (async () => {
    const ready = CONTINENTS.filter((c) => c.ready);
    const files = await Promise.all(ready.map((c) => get<{ source: string; countries: RawCountry[] }>(`data/world/${c.id}.json`)));
    const units: Country[] = [];
    const order: Record<string, number> = {};
    files.forEach((f, i) => {
      for (const r of f.countries) {
        units.push(toCountry(r, ready[i].id));
        order[r.code] = r.pop;
      }
    });
    const raw: GeoDB = {
      meta: { source: files[0].source, sourceDate: '', readingsSource: '', builtAt: '' },
      regions: [],
      prefectures: ready.map((c) => ({ code: c.id, name: c.ja, en: c.en }) as unknown as Prefecture),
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
      countries: (continent: string) => units.filter((u) => u.pref === continent && u.kind !== 'unassigned'),
    };
  })();
  // a failed load (e.g. offline) may be tried again
  world.catch(() => (world = null));
  return world;
}

const maps = new Map<string, Promise<UnitGeometry>>();
export function loadContinentMap(id: string): Promise<UnitGeometry> {
  let p = maps.get(id);
  if (!p) {
    p = get<Topology<{ units: GeometryCollection<{ code: string }> }>>(`data/world/${id}.topo.json`).then((topo) => {
      const units = new Map<string, AreaFeature>();
      for (const f of (feature(topo, topo.objects.units) as unknown as { features: AreaFeature[] }).features) units.set(f.properties.code, f);
      return { units, aggregates: new Map(), prefs: new Map() };
    });
    p.catch(() => maps.delete(id));
    maps.set(id, p);
  }
  return p;
}
