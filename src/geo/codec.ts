// Decoding for the compact map overlays built by scripts/lib/geopack.mjs (railways, expressways, lakes):
// delta-encoded integer coordinates in 1e-4°.
import type { MultiLineString, Position } from 'geojson';

export const Q = 1e4;
export type LonLatBox = [number, number, number, number];

/** One encoded line/ring → positions, growing the given box. */
export function decodeRing(enc: number[], box: LonLatBox): Position[] {
  const pts: Position[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < enc.length; i += 2) {
    x += enc[i];
    y += enc[i + 1];
    const lon = x / Q, lat = y / Q;
    pts.push([lon, lat]);
    if (lon < box[0]) box[0] = lon;
    if (lat < box[1]) box[1] = lat;
    if (lon > box[2]) box[2] = lon;
    if (lat > box[3]) box[3] = lat;
  }
  return pts;
}

/** Encoded polylines → a MultiLineString and its lon/lat box. */
export function decodePolylines(p: number[][]): { geometry: MultiLineString; bbox: LonLatBox } {
  const bbox: LonLatBox = [Infinity, Infinity, -Infinity, -Infinity];
  return { geometry: { type: 'MultiLineString', coordinates: p.map((e) => decodeRing(e, bbox)) }, bbox };
}

/** Fetch a data file once (a failed load can be retried). */
export function cachedJson<T>(file: string, decode: (raw: any) => T): () => Promise<T> {
  let cache: Promise<T> | null = null;
  return () =>
    (cache ??= fetch(new URL(file, document.baseURI))
      .then((r) => {
        if (!r.ok) throw new Error(file + ' ' + r.status);
        return r.json();
      })
      .then(decode)
      .catch((e) => {
        cache = null;
        throw e;
      }));
}

export const inBox = (b: LonLatBox, o: LonLatBox) => o[0] <= b[2] && o[2] >= b[0] && o[1] <= b[3] && o[3] >= b[1];
