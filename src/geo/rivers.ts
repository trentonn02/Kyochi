// Rivers (国土数値情報 河川: 一級・二級河川, built by scripts/build-rivers.mjs), drawn on the 2D maps as scenery
// (setting: 河川を表示) and always on the 3D main menu. Loaded once per session.
import { useEffect, useState } from 'react';
import type { MultiLineString } from 'geojson';
import { cachedJson, decodePolylines, type LonLatBox } from './codec';

export interface River {
  name: string;
  /** 1 一級河川 (国の直轄区間がある), 2 一級河川 (都道府県の管理), 3 二級河川, 5 その他 */
  cls: number;
  /** length of the drawn river in km */
  km: number;
  geometry: MultiLineString;
  bbox: LonLatBox;
}

interface RawRiver {
  n: string;
  c: number;
  l: number;
  p: number[][];
}

const decode = (raw: { rivers: RawRiver[] }): River[] => raw.rivers.map((r) => ({ name: r.n, cls: r.c, km: r.l, ...decodePolylines(r.p) }));

export const loadRivers = cachedJson('data/rivers.json', decode);

let loaded: River[] | null = null;
/** The rivers once loaded, while `on` (null until then; a failed load just leaves the map without them). */
export function useRivers(on: boolean): River[] | null {
  const [rivers, setRivers] = useState<River[] | null>(loaded);
  useEffect(() => {
    if (!on || loaded) return;
    let alive = true;
    loadRivers()
      .then((r) => {
        loaded = r;
        if (alive) setRivers(r);
      })
      .catch((e) => console.warn('Kyōchi: rivers not shown', e));
    return () => {
      alive = false;
    };
  }, [on]);
  return on ? rivers : null;
}
