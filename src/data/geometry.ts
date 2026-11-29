// Geometry access. All polygons sharing an administrative code are ONE MultiPolygon feature here, so any
// renderer that draws/highlights by feature automatically treats disconnected islands as one entity.
import { feature, merge, mesh } from 'topojson-client';
import type { Topology, GeometryCollection, MultiPolygon as TopoMultiPolygon, Polygon as TopoPolygon } from 'topojson-specification';
import type { Feature, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import type { AtlasDB } from './db';
import { subprefOf } from '../geo/subprefs';

export type AreaFeature = Feature<MultiPolygon | Polygon, { code: string }>;

export interface UnitGeometry {
  /** code → feature for every drawn unit (wards, cities, towns, villages, 所属未定地) */
  units: Map<string, AreaFeature>;
  /** designated city code → merged ward geometry */
  aggregates: Map<string, AreaFeature>;
  /** prefecture code → outline */
  prefs: Map<string, AreaFeature>;
  /** prefecture code → borders between its sub-prefectures (振興局・支庁), inland borders only */
  subprefLines?: Map<string, Feature<MultiLineString>>;
}

type UnitsTopo = Topology<{ units: GeometryCollection<{ code: string }> }>;
type NationalTopo = Topology<{ units: GeometryCollection<{ code: string }>; prefs: GeometryCollection<{ pref: string }> }>;

const url = (p: string) => new URL(p, document.baseURI).toString();
const json = <T>(p: string): Promise<T> =>
  fetch(url(p)).then((r) => {
    if (!r.ok) throw new Error(p + ' ' + r.status);
    return r.json() as Promise<T>;
  });

function toFeatures(topo: Topology, obj: GeometryCollection<{ code: string }>): Map<string, AreaFeature> {
  const fc = feature(topo, obj) as unknown as { features: AreaFeature[] };
  const m = new Map<string, AreaFeature>();
  for (const f of fc.features) if (f.geometry) m.set(f.properties.code, f);
  return m;
}

function aggregatesFor(db: AtlasDB, topo: Topology, obj: GeometryCollection<{ code: string }>, prefCodes: Set<string>) {
  const m = new Map<string, AreaFeature>();
  for (const u of db.units) {
    if (!u.aggregate || !prefCodes.has(u.pref)) continue;
    const kids = new Set(u.children);
    const geoms = obj.geometries.filter((g) => kids.has((g.properties as { code: string }).code)) as (TopoPolygon | TopoMultiPolygon)[];
    m.set(u.code, { type: 'Feature', properties: { code: u.code }, geometry: merge(topo, geoms) });
  }
  return m;
}

let national: Promise<UnitGeometry> | null = null;
/** National overview (≈250 m simplification) — 3D map, statistics map. */
export function loadNational(db: AtlasDB): Promise<UnitGeometry> {
  national ??= json<NationalTopo>('data/japan.topo.json').then((topo) => {
    const units = toFeatures(topo, topo.objects.units);
    const prefs = new Map<string, AreaFeature>();
    for (const f of (feature(topo, topo.objects.prefs) as unknown as { features: Feature<MultiPolygon | Polygon, { pref: string }>[] }).features)
      prefs.set(f.properties.pref, { ...f, properties: { code: f.properties.pref } });
    const aggregates = aggregatesFor(db, topo, topo.objects.units, new Set(db.prefectures.map((p) => p.code)));
    return { units, prefs, aggregates };
  });
  return national;
}

export function loadNationalTopo(): Promise<NationalTopo> {
  return json<NationalTopo>('data/japan.topo.json');
}

const prefCache = new Map<string, Promise<UnitGeometry>>();
/** Detailed prefecture geometry (≈15 m simplification), lazy-loaded per prefecture. */
export function loadPrefGeometry(db: AtlasDB, prefCode: string): Promise<UnitGeometry> {
  let p = prefCache.get(prefCode);
  if (!p) {
    p = json<UnitsTopo>(`data/pref/${prefCode}.topo.json`).then((topo) => {
      const units = toFeatures(topo, topo.objects.units);
      const aggregates = aggregatesFor(db, topo, topo.objects.units, new Set([prefCode]));
      const outline: AreaFeature = {
        type: 'Feature',
        properties: { code: prefCode },
        geometry: merge(topo, topo.objects.units.geometries as (TopoPolygon | TopoMultiPolygon)[]),
      };
      // borders where two municipalities of different sub-prefectures meet (none for prefectures without them)
      const sub = (g: { properties?: unknown }) => {
        const u = db.unit((g.properties as { code: string }).code);
        return u ? subprefOf(u) : null;
      };
      const lines = mesh(topo, topo.objects.units, (a, b) => a !== b && sub(a) != null && sub(b) != null && sub(a) !== sub(b));
      const subprefLines = new Map<string, Feature<MultiLineString>>();
      if (lines.coordinates.length) subprefLines.set(prefCode, { type: 'Feature', properties: {}, geometry: lines });
      return { units, aggregates, prefs: new Map([[prefCode, outline]]), subprefLines };
    });
    prefCache.set(prefCode, p);
  }
  return p;
}

/** Combined detailed geometry for several prefectures (region study maps). */
export async function loadPrefsGeometry(db: AtlasDB, prefCodes: string[]): Promise<UnitGeometry> {
  // a single prefecture: the cached object itself (same identity, so maps drawn from it can reuse their work)
  if (prefCodes.length === 1) return loadPrefGeometry(db, prefCodes[0]);
  const parts = await Promise.all(prefCodes.map((c) => loadPrefGeometry(db, c)));
  const out: UnitGeometry = { units: new Map(), aggregates: new Map(), prefs: new Map(), subprefLines: new Map() };
  for (const g of parts) {
    g.units.forEach((v, k) => out.units.set(k, v));
    g.aggregates.forEach((v, k) => out.aggregates.set(k, v));
    g.prefs.forEach((v, k) => out.prefs.set(k, v));
    g.subprefLines?.forEach((v, k) => out.subprefLines!.set(k, v));
  }
  return out;
}

/** Geometry of any entity code (unit, aggregate, prefecture). */
export function entityFeature(g: UnitGeometry, code: string): AreaFeature | undefined {
  return g.units.get(code) ?? g.aggregates.get(code) ?? g.prefs.get(code);
}
