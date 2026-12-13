// Tiers of a prefecture's mastery (bronze > 50 %, silver > 75 %, gold > 90 %, diamond = 100 %), shared by the study
// screen's prefecture boxes, the main-menu map and the Progress tab.
import type { AtlasDB } from '../data/db';
import type { Settings } from '../settings/settings';

export type MetalTier = '' | 'bronze' | 'silver' | 'gold' | 'diamond';
/** the tiers from lowest to highest, with the mastery each needs to exceed (diamond: reach — everything at the top level) */
export const TIERS: Exclude<MetalTier, ''>[] = ['bronze', 'silver', 'gold', 'diamond'];
export const TIER_MIN: Record<Exclude<MetalTier, ''>, number> = { bronze: 0.5, silver: 0.75, gold: 0.9, diamond: 1 };

export function metalTier(mastery: number): MetalTier {
  for (let i = TIERS.length - 1; i >= 0; i--) {
    const min = TIER_MIN[TIERS[i]];
    if (min >= 1 ? mastery >= 1 - 1e-9 : mastery > min) return TIERS[i];
  }
  return '';
}

/** map tint / outline color of each tier (the middle tone of the study screen's metal borders) */
export const TIER_COLORS: Record<Exclude<MetalTier, ''>, string> = {
  bronze: '#c07a45',
  silver: '#aab3bf',
  gold: '#e0ac1e',
  diamond: '#2fc6da',
};

/** 0 = none, 1 = bronze, 2 = silver, 3 = gold, 4 = diamond */
export const tierIndex = (t: MetalTier): number => (t ? TIERS.indexOf(t) + 1 : 0);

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
