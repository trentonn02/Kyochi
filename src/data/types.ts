// Administrative entity model. Identity is ALWAYS the official 5-digit 全国地方公共団体コード (without check digit),
// never a name: names repeat across prefectures (e.g. 4 different 池田町).

export type UnitKind =
  | 'city' // 市 (non-designated)
  | 'designated-city' // 政令指定都市 — aggregate of its wards
  | 'town' // 町
  | 'village' // 村
  | 'special-ward' // 東京23区 (特別区) — municipality-level
  | 'city-ward' // 政令指定都市の行政区 — NOT an independent municipality
  | 'unassigned'; // 所属未定地 — not a learning unit

export interface Unit {
  code: string;
  code6: string | null;
  pref: string;
  kind: UnitKind;
  name: string; // e.g. 中央区
  fullName: string; // e.g. 札幌市中央区
  kana: string | null; // hiragana, official reading (総務省)
  stemKana: string | null;
  suffixKana: string | null;
  en: string | null;
  enSource?: 'wikidata' | 'hepburn';
  romaji: string | null;
  gun: string | null; // 郡 metadata (towns/villages)
  subpref: string | null; // 振興局 etc.
  parent: string | null; // wards → designated city code
  children?: string[]; // designated city → ward codes
  northern?: boolean; // 北方領土
  parts: number; // polygon count in the source data
  areaKm2: number;
  label: [number, number]; // lon/lat interior point
  bbox: [number, number, number, number];
  neighbors: string[];
  aggregate?: boolean; // geometry is the union of children
  qid?: string;
}

export interface Prefecture {
  code: string;
  name: string;
  kana: string;
  stemKana: string;
  suffixKana: string;
  en: string;
  type: '都' | '道' | '府' | '県';
  region: string;
  bbox: [number, number, number, number];
  fullBbox: [number, number, number, number];
  counts: Partial<Record<UnitKind, number>>;
}

export interface Region {
  id: string;
  name: string;
  kana: string;
  en: string;
  prefs: string[];
}

export interface GeoDB {
  meta: { source: string; sourceDate: string; readingsSource: string; builtAt: string };
  regions: Region[];
  prefectures: Prefecture[];
  units: Unit[];
}

/** Learning categories the user can toggle (settings). */
export type Category = 'city' | 'town' | 'village' | 'specialWard' | 'cityWard';

export function categoryOf(u: Unit): Category | null {
  switch (u.kind) {
    case 'city':
    case 'designated-city':
      return 'city';
    case 'town':
      return 'town';
    case 'village':
      return 'village';
    case 'special-ward':
      return 'specialWard';
    case 'city-ward':
      return 'cityWard';
    default:
      return null;
  }
}

export type Scope = { type: 'japan' } | { type: 'region'; id: string } | { type: 'pref'; code: string };

export function scopeKey(s: Scope): string {
  return s.type === 'japan' ? 'japan' : s.type === 'region' ? `region:${s.id}` : `pref:${s.code}`;
}
