// The maps' two projections. The map data is stored flat and equal-area (scripts/world/build-world.mjs), in "map degrees"
// that the app's Mercator map turns back into exactly that flat map. For the Mercator option the flat coordinates are
// turned back into real latitudes and longitudes (counted from the map's middle, so the Pacific isn't torn).
//
// Lengths are worked out on the drawn plane: one unit is a degree of longitude, the same distance on screen everywhere.
import { geoAzimuthalEqualArea, geoEqualEarthRaw } from 'd3-geo';
import type { AreaFeature } from '../data/geometry';

export type WorldProjection = 'equal' | 'mercator';
export type Point = [number, number];
export type Box = [number, number, number, number];

/** kilometers per degree of the flat maps (see scripts/world/build-world.mjs) */
export const KM_PER_DEG = 500;
const EARTH_KM = 6371;
// (its type leaves out the inverse)
const equalEarth = geoEqualEarthRaw as unknown as { invert: (x: number, y: number) => Point };
const RAD = Math.PI / 180;
/** middle of each continent's flat map (as in the build script) */
const CENTERS: Record<string, Point> = { africa: [18, 2], asia: [90, 28], europe: [14, 53], 'north-america': [-92, 42], 'south-america': [-60, -20], oceania: [165, -15] };

/** latitude ↔ height on the plane */
export const toPlane = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD;
export const fromPlane = (y: number) => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD;

/** kilometers per unit of the plane, at a latitude */
export const kmPerUnit = (p: WorldProjection, lat: number) => (p === 'mercator' ? EARTH_KM * RAD * Math.cos(lat * RAD) : KM_PER_DEG);
/** nothing lies beyond the map's own edges (the map would take such a point to the other side) */
const onMap = (lon: number) => Math.max(-179.99, Math.min(179.99, lon));
/** a point so many kilometers east and north */
export function moved(p: WorldProjection, [lon, lat]: Point, east: number, north: number): Point {
  const k = kmPerUnit(p, lat);
  return [onMap(lon + east / k), fromPlane(toPlane(lat) + north / k)];
}
/** a circle's radius the way the map's circles count it: 111 km to a degree of latitude upwards */
export const circleKm = (p: WorldProjection, at: Point, km: number) => (moved(p, at, 0, km)[1] - at[1]) * 111;
/** a box widened on every side by `units` of the plane */
export const padded = ([x0, y0, x1, y1]: Box, units: number): Box => [onMap(x0 - units), fromPlane(toPlane(y0) - units), onMap(x1 + units), fromPlane(toPlane(y1) + units)];
/** the longer side of a box on the plane */
export const longSide = ([x0, y0, x1, y1]: Box) => Math.max(x1 - x0, toPlane(y1) - toPlane(y0));

/** flat coordinates of a continent's map (or, for any other id, the whole world's) → degrees from its middle, latitude */
export function unflatten(map: string): (p: Point) => Point {
  const km = ([x, y]: Point): Point => [x * KM_PER_DEG, toPlane(y) * KM_PER_DEG];
  const c = CENTERS[map];
  if (!c) {
    return (p) => {
      const [x, y] = km(p);
      const [lon, lat] = equalEarth.invert(x / EARTH_KM, y / EARTH_KM);
      return [lon / RAD, lat / RAD];
    };
  }
  const flat = geoAzimuthalEqualArea().rotate([-c[0], -c[1]]).scale(EARTH_KM).translate([0, 0]);
  return (p) => {
    const [x, y] = km(p);
    const [lon, lat] = flat.invert!([x, -y])!;
    return [((((lon - c[0] + 180) % 360) + 360) % 360) - 180, lat];
  };
}

type Ring = Point[];
const polygons = (f: AreaFeature) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as unknown as Ring[][];

/** an outline in real coordinates; long straight edges get points in between, as they curve in the other projection */
export function convertArea(f: AreaFeature, real: (p: Point) => Point): AreaFeature {
  const STEP = 0.1;
  const ring = (r: Ring) => {
    const out: Ring = [];
    r.forEach((p, i) => {
      if (i) {
        const q = r[i - 1];
        const n = Math.ceil(Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) / STEP);
        for (let s = 1; s < n; s++) out.push(real([q[0] + ((p[0] - q[0]) * s) / n, q[1] + ((p[1] - q[1]) * s) / n]));
      }
      out.push(real(p));
    });
    return out;
  };
  return { ...f, geometry: { type: 'MultiPolygon', coordinates: polygons(f).map((poly) => poly.map(ring)) } } as unknown as AreaFeature;
}

/** the box around what an area has inside a flat box (that box already leaves out far-off parts); null: nothing */
export function convertBox(f: AreaFeature | undefined, [x0, y0, x1, y1]: Box, real: (p: Point) => Point): Box | null {
  const e = 1e-3;
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of f ? polygons(f) : [])
    for (const p of poly[0]) {
      if (p[0] < x0 - e || p[0] > x1 + e || p[1] < y0 - e || p[1] > y1 + e) continue;
      const [lon, lat] = real(p);
      b[0] = Math.min(b[0], lon);
      b[1] = Math.min(b[1], lat);
      b[2] = Math.max(b[2], lon);
      b[3] = Math.max(b[3], lat);
    }
  return isFinite(b[0]) ? b : null;
}
