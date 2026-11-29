// Lakes (国土数値情報 湖沼, built by scripts/build-water.mjs), drawn on every 2D map as plain scenery:
// never interactive there. Loaded once per session; maps draw them as soon as they arrive.
// The 3D main menu can also show a lake's details (name, area, depth, surface elevation, prefectures).
import { useEffect, useState } from 'react';
import type { Polygon } from 'geojson';
import { cachedJson, decodeRing, type LonLatBox } from './codec';

export interface Lake {
  name: string;
  geometry: Polygon; // outer ring first, islands after (even-odd fill)
  bbox: LonLatBox;
  /** municipality codes from the source (2005 codes: their first two digits are the prefecture) */
  munis: string[];
  areaKm2: number;
  /** maximum depth (m), when surveyed */
  depth?: number;
  /** surface elevation (m), when given */
  elevation?: number;
}

interface RawLake {
  n: string;
  p: number[][];
  m?: string[];
  a?: number;
  d?: number;
  e?: number;
}

const decode = (raw: { lakes: RawLake[] }): Lake[] =>
  raw.lakes.map((l) => {
    const bbox: LonLatBox = [Infinity, Infinity, -Infinity, -Infinity];
    return {
      name: l.n,
      geometry: { type: 'Polygon', coordinates: l.p.map((r) => decodeRing(r, bbox)) },
      bbox,
      munis: l.m ?? [],
      areaKm2: l.a ?? 0,
      depth: l.d,
      elevation: l.e,
    };
  });

export const loadWater = cachedJson('data/water.json', decode);

/** Prefecture codes a lake lies in (from its municipality codes). */
export const lakePrefs = (l: Lake): string[] => [...new Set(l.munis.map((m) => m.slice(0, 2)))];

let loaded: Lake[] | null = null;
/** The lakes, or null until they have loaded (a failed load just leaves the map without them). */
export function useWater(): Lake[] | null {
  const [lakes, setLakes] = useState<Lake[] | null>(loaded);
  useEffect(() => {
    if (loaded) return;
    let alive = true;
    loadWater()
      .then((l) => {
        loaded = l;
        if (alive) setLakes(l);
      })
      .catch((e) => console.warn('Kyōchi: lakes not shown', e));
    return () => {
      alive = false;
    };
  }, []);
  return lakes;
}
