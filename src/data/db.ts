// Administrative entity database (in-memory indices over public/data/units.json).
import type { Category, GeoDB, Prefecture, Region, Scope, Unit } from './types';
import { categoryOf } from './types';
import { islandCodes } from '../geo/islands';

export class AtlasDB {
  readonly units: Unit[];
  readonly prefectures: Prefecture[];
  readonly regions: Region[];
  readonly meta: GeoDB['meta'];
  private byCode = new Map<string, Unit>();
  private prefByCode = new Map<string, Prefecture>();
  private nameCount = new Map<string, number>();

  constructor(raw: GeoDB) {
    this.units = raw.units;
    this.prefectures = raw.prefectures;
    this.regions = raw.regions;
    this.meta = raw.meta;
    for (const u of this.units) {
      this.byCode.set(u.code, u);
      if (u.kind !== 'unassigned') this.nameCount.set(u.fullName, (this.nameCount.get(u.fullName) ?? 0) + 1);
    }
    for (const p of this.prefectures) this.prefByCode.set(p.code, p);
  }

  unit(code: string): Unit | undefined {
    return this.byCode.get(code);
  }
  pref(code: string): Prefecture | undefined {
    return this.prefByCode.get(code);
  }
  region(id: string): Region | undefined {
    return this.regions.find((r) => r.id === id);
  }
  regionOfPref(prefCode: string): Region {
    return this.regions.find((r) => r.prefs.includes(prefCode))!;
  }

  /** True if another learning unit anywhere in Japan has the same full name (e.g. 伊達市 in 北海道 and 福島県). */
  isAmbiguousName(u: Unit): boolean {
    return (this.nameCount.get(u.fullName) ?? 0) > 1;
  }

  /** Units in a prefecture that are drawn on maps (everything except aggregates, which are unions of wards). */
  mapUnitsOfPref(prefCode: string): Unit[] {
    return this.units.filter((u) => u.pref === prefCode && !u.aggregate);
  }

  prefsOfScope(scope: Scope): string[] {
    if (scope.type === 'japan') return this.prefectures.map((p) => p.code);
    if (scope.type === 'region') return this.region(scope.id)?.prefs ?? [];
    return [scope.code];
  }

  /** Learning units within a scope, filtered by enabled categories. */
  learningUnits(scope: Scope, cats: Record<Category, boolean>, includeNorthern: boolean, includeTokyoIslands = true): Unit[] {
    const prefs = new Set(this.prefsOfScope(scope));
    const islands = includeTokyoIslands ? null : islandCodes(['13']);
    return this.units.filter((u) => {
      if (!prefs.has(u.pref)) return false;
      const c = categoryOf(u);
      if (!c || !cats[c]) return false;
      if (u.northern && !includeNorthern) return false;
      if (islands?.has(u.code)) return false;
      return true;
    });
  }

  /** Map-level codes that make up an entity (a designated city is drawn by its wards). */
  drawnCodes(code: string): string[] {
    const u = this.byCode.get(code);
    return u?.children ?? [code];
  }
}

let dbPromise: Promise<AtlasDB> | null = null;
export function loadDB(): Promise<AtlasDB> {
  dbPromise ??= fetch(new URL('data/units.json', document.baseURI))
    .then((r) => {
      if (!r.ok) throw new Error('units.json ' + r.status);
      return r.json();
    })
    .then((j: GeoDB) => new AtlasDB(j));
  return dbPromise;
}
