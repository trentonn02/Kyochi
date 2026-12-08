// Metal tiers of a prefecture's mastery (bronze > 50 %, silver > 80 %, gold > 90 %), shared by the study screen's
// prefecture boxes and the main-menu map.
import type { AtlasDB } from '../data/db';
import type { Settings } from '../settings/settings';

export type MetalTier = '' | 'bronze' | 'silver' | 'gold';

export function metalTier(mastery: number): MetalTier {
  return mastery > 0.9 ? 'gold' : mastery > 0.8 ? 'silver' : mastery > 0.5 ? 'bronze' : '';
}

/** map tint / outline color of each tier (the middle tone of the study screen's metal borders) */
export const TIER_COLORS: Record<Exclude<MetalTier, ''>, string> = {
  bronze: '#c07a45',
  silver: '#aab3bf',
  gold: '#e0ac1e',
};

/** 0 = none, 1 = bronze, 2 = silver, 3 = gold */
export const tierIndex = (t: MetalTier): number => (t === 'gold' ? 3 : t === 'silver' ? 2 : t === 'bronze' ? 1 : 0);

type TierSettings = Pick<Settings, 'categories' | 'includeNorthern' | 'includeTokyoIslands'>;

/** A prefecture's mastery 0..1: the mean learning level (0–5) of the places studied in it, as on the study screen. */
export function prefMastery(db: AtlasDB, settings: TierSettings, progress: { level(code: string): number }, code: string): number {
  const units = db.learningUnits({ type: 'pref', code }, settings.categories, settings.includeNorthern, settings.includeTokyoIslands ?? true);
  return units.length ? units.reduce((a, u) => a + progress.level(u.code), 0) / (units.length * 5) : 0;
}

/** Tier of every prefecture ('01'…'47'), for the main-menu map. */
export function prefTiers(db: AtlasDB, settings: TierSettings, progress: { level(code: string): number }): Record<string, MetalTier> {
  const out: Record<string, MetalTier> = {};
  for (const p of db.prefectures) out[p.code] = metalTier(prefMastery(db, settings, progress, p.code));
  return out;
}
