// Travel Log (旅行記録): which places the user has been to in real life, plus a personal note per place.
// Completely separate from learning progress. Stored in the existing 'meta' store, one entry per place:
//   "trip:<code>"     → status ('lived' | 'stayed' | 'walked' | 'passed'); no entry = 行ったことない
//   "tripnote:<code>" → note text; no entry = no note
// Per-place keys keep each write tiny, are included in Export/Import and the desktop progress file, and are
// synced like notes (newest edit of each key wins).
import { useEffect, useState } from 'react';
import type { AtlasDB } from '../data/db';
import type { Unit } from '../data/types';
import { deleteMeta, getMetaByPrefix, onWrite, setMeta, getMeta } from '../storage/store';

export type TravelStatus = 'lived' | 'stayed' | 'walked' | 'passed';
/** strongest first: a place you lived in counts above one you only passed through */
export const TRAVEL_STATUSES: TravelStatus[] = ['lived', 'stayed', 'walked', 'passed'];
export const STATUS_RANK: Record<TravelStatus, number> = { lived: 4, stayed: 3, walked: 2, passed: 1 };

/** a color per status; `none` (行ったことない) unset = the map's normal look */
export type TravelColors = Record<TravelStatus, string> & { none?: string };
export const DEFAULT_TRAVEL_COLORS: TravelColors = {
  lived: '#d4604f',
  stayed: '#eba049',
  walked: '#79b462',
  passed: '#7ea6d8',
};
/** quick choices in the color editor (mid-tones: borders and labels stay readable on all of them) */
export const TRAVEL_SWATCHES = ['#d4604f', '#e07b9a', '#eba049', '#e3c34f', '#79b462', '#4fa89a', '#7ea6d8', '#8f7ac8', '#b08a5a', '#9a9a9a'];

export const STATUS_KEY = 'trip:';
export const NOTE_KEY = 'tripnote:';
const isStatus = (v: unknown): v is TravelStatus => typeof v === 'string' && (TRAVEL_STATUSES as string[]).includes(v);

/** Places that can be tracked: every drawn municipality / ward (designated cities by their wards). */
export function trackableUnits(db: AtlasDB, includeNorthern: boolean): Unit[] {
  return db.units.filter((u) => !u.aggregate && u.kind !== 'unassigned' && (includeNorthern || !u.northern));
}

class TravelStore {
  status = new Map<string, TravelStatus>();
  noted = new Set<string>();
  version = 0;
  loaded = false;
  private listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;

  constructor() {
    // stay in step with writes from elsewhere (cloud sync, import)
    onWrite((e) => {
      if (e.store === 'all') void this.reload();
      else if (e.store === 'meta' && e.key && (e.key.startsWith(STATUS_KEY) || e.key.startsWith(NOTE_KEY))) void this.refreshKey(e.key);
    });
  }

  load(): Promise<void> {
    this.loading ??= this.reload();
    return this.loading;
  }
  async reload(): Promise<void> {
    const [st, nt] = await Promise.all([getMetaByPrefix<unknown>(STATUS_KEY), getMetaByPrefix<unknown>(NOTE_KEY)]);
    this.status = new Map(st.filter((e) => isStatus(e.value)).map((e) => [e.key.slice(STATUS_KEY.length), e.value as TravelStatus]));
    this.noted = new Set(nt.filter((e) => typeof e.value === 'string' && e.value.trim()).map((e) => e.key.slice(NOTE_KEY.length)));
    this.loaded = true;
    this.changed();
  }
  private async refreshKey(key: string) {
    const v = await getMeta<unknown>(key);
    if (key.startsWith(STATUS_KEY)) {
      const code = key.slice(STATUS_KEY.length);
      if (isStatus(v)) this.status.set(code, v);
      else this.status.delete(code);
    } else {
      const code = key.slice(NOTE_KEY.length);
      if (typeof v === 'string' && v.trim()) this.noted.add(code);
      else this.noted.delete(code);
    }
    this.changed();
  }
  get(code: string): TravelStatus | null {
    return this.status.get(code) ?? null;
  }
  async set(code: string, s: TravelStatus | null): Promise<void> {
    if (this.get(code) === s) return;
    if (s) this.status.set(code, s);
    else this.status.delete(code);
    this.changed();
    if (s) await setMeta(STATUS_KEY + code, s);
    else await deleteMeta(STATUS_KEY + code);
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private changed() {
    this.version++;
    this.listeners.forEach((f) => f());
  }
}

let store: TravelStore | null = null;
export function travelStore(): TravelStore {
  store ??= new TravelStore();
  return store;
}

/** The travel store, re-rendering on every change; the number changes with each edit (for memo deps). */
export function useTravel(): { travel: TravelStore; version: number } {
  const s = travelStore();
  const [version, setVersion] = useState(s.version);
  useEffect(() => {
    void s.load();
    setVersion(s.version);
    return s.subscribe(() => setVersion(s.version));
  }, [s]);
  return { travel: s, version };
}

// ---------------- statistics ----------------

export interface TravelSummary {
  /** municipalities (a designated city counts once: visited when any of its wards is) */
  total: number;
  visited: number;
  /** municipalities by their strongest status */
  byStatus: Record<TravelStatus, number>;
  /** prefectures with at least one visited place */
  prefsVisited: number;
}
export interface PrefTravel {
  code: string;
  visited: number;
  total: number;
  /** sum of status ranks — orders prefectures you lived/stayed in above ones you only passed */
  weight: number;
}

/** Status of a municipality: its own, or the strongest of its wards (designated cities). */
export function municipalityStatus(db: AtlasDB, u: Unit, get: (code: string) => TravelStatus | null): TravelStatus | null {
  if (!u.children) return get(u.code);
  let best: TravelStatus | null = null;
  for (const c of u.children) {
    const s = get(c);
    if (s && (!best || STATUS_RANK[s] > STATUS_RANK[best])) best = s;
  }
  return best;
}

/** Municipalities counted in the statistics: cities (designated ones once), towns, villages, Tokyo's special wards. */
export function countedMunicipalities(db: AtlasDB, includeNorthern: boolean, prefCodes?: Set<string>): Unit[] {
  return db.units.filter((u) => u.kind !== 'unassigned' && u.kind !== 'city-ward' && (includeNorthern || !u.northern) && (!prefCodes || prefCodes.has(u.pref)));
}

export function summarizeTravel(db: AtlasDB, munis: Unit[], get: (code: string) => TravelStatus | null): { summary: TravelSummary; prefs: PrefTravel[] } {
  const byStatus: Record<TravelStatus, number> = { lived: 0, stayed: 0, walked: 0, passed: 0 };
  const prefs = new Map<string, PrefTravel>();
  let visited = 0;
  for (const u of munis) {
    let p = prefs.get(u.pref);
    if (!p) prefs.set(u.pref, (p = { code: u.pref, visited: 0, total: 0, weight: 0 }));
    p.total++;
    const s = municipalityStatus(db, u, get);
    if (!s) continue;
    visited++;
    byStatus[s]++;
    p.visited++;
    p.weight += STATUS_RANK[s];
  }
  const list = [...prefs.values()];
  return { summary: { total: munis.length, visited, byStatus, prefsVisited: list.filter((p) => p.visited > 0).length }, prefs: list };
}

/** The same statuses with "passed through" treated as not visited (for counts that leave passed-through places out). */
export function withoutPassed(get: (code: string) => TravelStatus | null): (code: string) => TravelStatus | null {
  return (code) => {
    const s = get(code);
    return s === 'passed' ? null : s;
  };
}

/** Most-visited prefectures: by visited share, then by how strongly (lived > stayed > walked > passed). */
export function topPrefs(prefs: PrefTravel[], n: number): PrefTravel[] {
  return prefs
    .filter((p) => p.visited > 0)
    .sort((a, b) => b.visited / b.total - a.visited / a.total || b.weight - a.weight || a.code.localeCompare(b.code))
    .slice(0, n);
}

/** Relative luminance (0 = black … 1 = white) of a #rrggbb color. */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return 0.5;
  const [r, g, b] = m.slice(1).map((h) => {
    const c = parseInt(h, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
