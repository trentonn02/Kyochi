// Railway overlay for the Travel Log (国土数値情報 鉄道データ, built by scripts/build-rail.mjs).
// Loaded only when the overlay is switched on; decoded once and cached.
import type { MultiLineString } from 'geojson';

/** 1 新幹線, 2 JR在来線, 3 公営, 4 民鉄, 5 第三セクター */
export type RailType = 1 | 2 | 3 | 4 | 5;
export interface RailLine {
  name: string;
  operator: string;
  type: RailType;
  geometry: MultiLineString;
  bbox: [number, number, number, number];
}
export interface RailStation {
  name: string;
  lon: number;
  lat: number;
  type: RailType;
}
export interface RailData {
  source: string;
  lines: RailLine[];
  stations: RailStation[];
}

interface RawRail {
  source: string;
  lines: { n: string; o: string; t: RailType; p: number[][] }[];
  stations: [number, number, number, RailType][];
  names: string[];
}

const Q = 1e4;

export function decodeRail(raw: RawRail): RailData {
  const lines = raw.lines.map((l) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const coordinates = l.p.map((enc) => {
      const pts: [number, number][] = [];
      let x = 0, y = 0;
      for (let i = 0; i < enc.length; i += 2) {
        x += enc[i];
        y += enc[i + 1];
        const lon = x / Q, lat = y / Q;
        pts.push([lon, lat]);
        if (lon < x0) x0 = lon;
        if (lon > x1) x1 = lon;
        if (lat < y0) y0 = lat;
        if (lat > y1) y1 = lat;
      }
      return pts;
    });
    return { name: l.n, operator: l.o, type: l.t, geometry: { type: 'MultiLineString' as const, coordinates }, bbox: [x0, y0, x1, y1] as RailLine['bbox'] };
  });
  const stations = raw.stations.map(([x, y, n, t]) => ({ name: raw.names[n], lon: x / Q, lat: y / Q, type: t }));
  return { source: raw.source, lines, stations };
}

let cache: Promise<RailData> | null = null;
export function loadRail(): Promise<RailData> {
  cache ??= fetch(new URL('data/rail.json', document.baseURI))
    .then((r) => {
      if (!r.ok) throw new Error('rail.json ' + r.status);
      return r.json() as Promise<RawRail>;
    })
    .then(decodeRail)
    .catch((e) => {
      cache = null; // allow a retry
      throw e;
    });
  return cache;
}

/** Lines (and stations) touching a lon/lat box. */
export function railIn(d: RailData, b: [number, number, number, number]): { lines: RailLine[]; stations: RailStation[] } {
  return {
    lines: d.lines.filter((l) => l.bbox[0] <= b[2] && l.bbox[2] >= b[0] && l.bbox[1] <= b[3] && l.bbox[3] >= b[1]),
    stations: d.stations.filter((s) => s.lon >= b[0] && s.lon <= b[2] && s.lat >= b[1] && s.lat <= b[3]),
  };
}

/** Drawing order: minor lines first, shinkansen on top. */
export const RAIL_ORDER: RailType[] = [4, 3, 5, 2, 1];
