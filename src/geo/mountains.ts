// Named peaks (国土数値情報 山岳メッシュ, built by scripts/build-mountains.mjs). Loaded on demand.
// Caveats of the source: names are katakana only (old orthography, e.g. チヨウ for チョウ), positions are the
// center of a ≈1 km mesh cell, and elevations come from the 1:25,000 maps of the survey year (mostly 1964–1975).
import { cachedJson } from './codec';

export interface Mountain {
  /** katakana (several names of one summit joined with ・) */
  name: string;
  lon: number;
  lat: number;
  elevation: number; // m
  /** current municipality code ('' = none found, e.g. a tiny islet) */
  muni: string;
  /** year of the map the record comes from */
  year: number;
}

interface RawMountains {
  source: string;
  names: string[];
  peaks: [number, number, number, number, string, number][];
}

const decode = (raw: RawMountains): Mountain[] =>
  raw.peaks.map(([x, y, e, n, muni, year]) => ({ name: raw.names[n], lon: x / 1e4, lat: y / 1e4, elevation: e / 10, muni, year }));

/** Highest first. */
export const loadMountains = cachedJson('data/mountains.json', decode);

/** Katakana → hiragana (readings shown next to the name). */
export const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
