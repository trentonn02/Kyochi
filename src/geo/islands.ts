// Prefectures whose territory includes remote islands far from the mainland (東京都: 伊豆諸島 and 小笠原諸島, up to
// ~1,800 km away). They are drawn at their TRUE positions on the same map as everything else. The default view
// ("home") fits only the mainland; the map can be zoomed out and panned down to the islands, and a question about
// an island zooms out by itself.

type Box = [number, number, number, number]; // lon0, lat0, lon1, lat1

export interface IslandGroup {
  id: string;
  ja: string;
  en: string;
  /** lon/lat box shown when a question is about one of these islands */
  bbox: Box;
  codes: string[];
}
export interface RemoteIslands {
  groups: IslandGroup[];
  /** focus box for units whose full extent is far larger than the part worth showing (小笠原村 spans 18° of longitude) */
  focus: Record<string, Box>;
}

export const REMOTE_ISLANDS: Record<string, RemoteIslands> = {
  '13': {
    groups: [
      { id: 'izu', ja: '伊豆諸島', en: 'Izu Islands', bbox: [138.95, 32.4, 139.9, 34.85], codes: ['13361', '13362', '13363', '13364', '13381', '13382', '13401', '13402'] },
      { id: 'ogasawara', ja: '小笠原諸島', en: 'Ogasawara Islands', bbox: [142.03, 26.5, 142.3, 27.75], codes: ['13421'] },
    ],
    focus: { '13421': [142.03, 26.5, 142.3, 27.75] },
  },
};

/** Island municipality codes of the given prefectures (not used to fit the home view). */
export function islandCodes(prefs: string[]): Set<string> {
  const out = new Set<string>();
  for (const p of prefs) for (const g of REMOTE_ISLANDS[p]?.groups ?? []) g.codes.forEach((c) => out.add(c));
  return out;
}

/** The island group a unit belongs to, if any. */
export function islandGroupOf(code: string): IslandGroup | null {
  for (const r of Object.values(REMOTE_ISLANDS)) for (const g of r.groups) if (g.codes.includes(code)) return g;
  return null;
}

/** latitude south of which Tokyo's land is island territory (伊豆大島 tops out at ~34.8°N; the mainland starts ~35.5°N) */
const TOKYO_ISLANDS_LAT = 35.1;
type Poly = number[][][];
type Feat = { type: 'Feature'; properties: { code: string }; geometry: { type: 'Polygon'; coordinates: Poly } | { type: 'MultiPolygon'; coordinates: Poly[] } };
/** Tokyo's outline without its remote islands (other features are returned unchanged). */
export function mainlandOnly<F extends Feat>(f: F): F {
  if (f.properties.code !== '13' || f.geometry.type !== 'MultiPolygon') return f;
  const keep = f.geometry.coordinates.filter((poly) => poly[0].some(([, lat]) => lat > TOKYO_ISLANDS_LAT));
  return { ...f, geometry: { type: 'MultiPolygon', coordinates: keep } };
}
/** A map geometry with Tokyo's remote islands removed (units, ward aggregates and the prefecture outline). */
export function withoutTokyoIslands<G extends { units: Map<string, Feat>; aggregates: Map<string, Feat>; prefs: Map<string, Feat> }>(g: G): G {
  const drop = islandCodes(['13']);
  const units = new Map([...g.units].filter(([c]) => !drop.has(c)));
  const prefs = new Map([...g.prefs].map(([c, f]) => [c, mainlandOnly(f)] as const));
  return { ...g, units, prefs };
}

export function focusBoxOf(code: string): Box | null {
  for (const r of Object.values(REMOTE_ISLANDS)) if (r.focus[code]) return r.focus[code];
  return null;
}
