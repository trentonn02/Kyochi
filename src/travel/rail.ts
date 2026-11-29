// Railway overlay for the Travel Log (国土数値情報 鉄道データ, built by scripts/build-rail.mjs).
// Loaded only when the overlay is switched on; decoded once and cached.
import type { MultiLineString } from 'geojson';
import { Q, cachedJson, decodePolylines, inBox } from '../geo/codec';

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

export function decodeRail(raw: RawRail): RailData {
  const lines = raw.lines.map((l) => ({ name: l.n, operator: l.o, type: l.t, ...decodePolylines(l.p) }));
  const stations = raw.stations.map(([x, y, n, t]) => ({ name: raw.names[n], lon: x / Q, lat: y / Q, type: t }));
  return { source: raw.source, lines, stations };
}

export const loadRail = cachedJson('data/rail.json', decodeRail);

/** Lines (and stations) touching a lon/lat box. */
export function railIn(d: RailData, b: [number, number, number, number]): { lines: RailLine[]; stations: RailStation[] } {
  return {
    lines: d.lines.filter((l) => inBox(b, l.bbox)),
    stations: d.stations.filter((s) => s.lon >= b[0] && s.lon <= b[2] && s.lat >= b[1] && s.lat <= b[3]),
  };
}

/** Drawing order: minor lines first, shinkansen on top. */
export const RAIL_ORDER: RailType[] = [4, 3, 5, 2, 1];
