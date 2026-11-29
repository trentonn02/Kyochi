// Lakes (国土数値情報 湖沼, built by scripts/build-water.mjs), drawn on every 2D map as plain scenery:
// never interactive. Loaded once per session; maps draw them as soon as they arrive.
import { useEffect, useState } from 'react';
import type { Polygon } from 'geojson';
import { cachedJson, decodeRing, type LonLatBox } from './codec';

export interface Lake {
  name: string;
  geometry: Polygon; // outer ring first, islands after (even-odd fill)
  bbox: LonLatBox;
}

const decode = (raw: { lakes: { n: string; p: number[][] }[] }): Lake[] =>
  raw.lakes.map((l) => {
    const bbox: LonLatBox = [Infinity, Infinity, -Infinity, -Infinity];
    return { name: l.n, geometry: { type: 'Polygon', coordinates: l.p.map((r) => decodeRing(r, bbox)) }, bbox };
  });

export const loadWater = cachedJson('data/water.json', decode);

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
