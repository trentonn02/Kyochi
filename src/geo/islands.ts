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

export function focusBoxOf(code: string): Box | null {
  for (const r of Object.values(REMOTE_ISLANDS)) if (r.focus[code]) return r.focus[code];
  return null;
}
