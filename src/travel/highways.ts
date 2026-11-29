// Expressway overlay for the Travel Log (国土数値情報 高速道路時系列, built by scripts/build-highways.mjs).
// Only the current network; loaded when the overlay is switched on.
import type { MultiLineString } from 'geojson';
import { cachedJson, decodePolylines, inBox } from '../geo/codec';

/** 1 高速自動車国道, 2–3 一般国道の自動車専用道路・有料道路, 4 本州四国連絡道路, 5 都市高速, 6 other */
export type HighwayKind = 1 | 2 | 3 | 4 | 5 | 6;
/** 1 IC, 2 スマートIC, 3 JCT, 4 SA・PA・接続部 */
export type JointKind = 1 | 2 | 3 | 4;

export interface Highway {
  name: string;
  kind: HighwayKind;
  geometry: MultiLineString;
  bbox: [number, number, number, number];
}
export interface HighwayJoint {
  name: string;
  lon: number;
  lat: number;
  kind: JointKind;
}
export interface HighwayData {
  source: string;
  lines: Highway[];
  joints: HighwayJoint[];
}

interface RawHighways {
  source: string;
  lines: { n: string; t: HighwayKind; p: number[][] }[];
  joints: [number, number, number, JointKind][];
  names: string[];
}

const decode = (raw: RawHighways): HighwayData => ({
  source: raw.source,
  lines: raw.lines.map((l) => ({ name: l.n, kind: l.t, ...decodePolylines(l.p) })),
  joints: raw.joints.map(([x, y, n, k]) => ({ name: raw.names[n], lon: x / 1e4, lat: y / 1e4, kind: k })),
});

export const loadHighways = cachedJson('data/highways.json', decode);

export function highwaysIn(d: HighwayData, b: [number, number, number, number]): { lines: Highway[]; joints: HighwayJoint[] } {
  return {
    lines: d.lines.filter((l) => inBox(b, l.bbox)),
    joints: d.joints.filter((j) => j.lon >= b[0] && j.lon <= b[2] && j.lat >= b[1] && j.lat <= b[3]),
  };
}
