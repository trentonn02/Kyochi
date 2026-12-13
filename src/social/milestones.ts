// Friend feed: milestones a learner reaches, published with their shared progress (ProgressShare.ms / .ev) so the
// people who follow them see them on the Social tab.
//
//   study — a prefecture added to the 学習中 (active) list
//   tier  — a prefecture reached a higher tier than ever before (1 bronze … 4 diamond)
//   pct   — overall mastery of all of Japan reached a new 5 % step (never announced twice)
//
// The events are worked out when the profile is published (after each sync), by comparing what is true now with the
// state saved in the last published document — the server's copy, so several devices don't announce the same thing
// twice. The very first publish only records a starting point: nothing that happened before is announced.
import type { AtlasDB } from '../data/db';
import type { Settings } from '../settings/settings';
import { metalTier, prefMastery, tierIndex } from '../srs/tiers';

/** what has been reached so far */
export interface Milestones {
  /** active prefectures now */
  act: string[];
  /** highest tier ever reached per prefecture (1 bronze … 4 diamond; absent = none) */
  tiers: Record<string, number>;
  /** highest 5 % step of overall mastery ever reached (0, 5, 10 …) */
  pct: number;
}

export type FeedKind = 'study' | 'tier' | 'pct';
export interface FeedEvent {
  /** when it was noticed (ms) */
  t: number;
  k: FeedKind;
  /** prefecture (study, tier) */
  p?: string;
  /** tier index (tier) or percentage (pct) */
  v?: number;
}

export const PCT_STEP = 5;
const KEEP_EVENTS = 40;
const KEEP_MS = 90 * 86_400_000;

type MilestoneSettings = Pick<Settings, 'categories' | 'includeNorthern' | 'includeTokyoIslands' | 'activePrefs'>;

/** What is true now: the active prefectures, every prefecture's tier, and the overall mastery step. */
export function currentMilestones(db: AtlasDB, settings: MilestoneSettings, progress: { level(code: string): number }): Milestones {
  const tiers: Record<string, number> = {};
  for (const p of db.prefectures) {
    const i = tierIndex(metalTier(prefMastery(db, settings, progress, p.code)));
    if (i > 0) tiers[p.code] = i;
  }
  const units = db.learningUnits({ type: 'japan' }, settings.categories, settings.includeNorthern, settings.includeTokyoIslands ?? true);
  const mastery = units.length ? units.reduce((a, u) => a + progress.level(u.code), 0) / (units.length * 5) : 0;
  return {
    act: settings.activePrefs.filter((c) => db.pref(c)),
    tiers,
    pct: Math.floor((mastery * 100 + 1e-9) / PCT_STEP) * PCT_STEP,
  };
}

/**
 * The milestones and events to publish now, from the last published ones (`prev`, null = never published) and what is
 * true now. Returns the new events first (newest first), then the older ones still kept.
 */
export function advanceMilestones(prev: { ms?: Milestones; ev?: FeedEvent[] } | null, cur: Milestones, now = Date.now()): { ms: Milestones; ev: FeedEvent[]; added: number } {
  if (!prev?.ms) return { ms: cur, ev: [], added: 0 };
  const before = prev.ms;
  const fresh: FeedEvent[] = [];
  for (const p of cur.act) if (!before.act.includes(p)) fresh.push({ t: now, k: 'study', p });
  const tiers: Record<string, number> = { ...before.tiers };
  for (const [p, i] of Object.entries(cur.tiers))
    if (i > (tiers[p] ?? 0)) {
      tiers[p] = i;
      fresh.push({ t: now, k: 'tier', p, v: i });
    }
  let pct = before.pct;
  if (cur.pct > pct) {
    pct = cur.pct;
    fresh.push({ t: now, k: 'pct', v: pct });
  }
  const ev = [...fresh, ...(prev.ev ?? []).filter((e) => now - e.t < KEEP_MS)].slice(0, KEEP_EVENTS);
  return { ms: { act: cur.act, tiers, pct }, ev, added: fresh.length };
}

// ---- your own feed: kept on this device, so it shows up even without a shared profile (and before the next sync)
const SELF_KEY = 'kyouchi.feed.self';
const SELF_EVENT = 'kyouchi-selffeed';

export function loadSelfFeed(): { ms?: Milestones; ev: FeedEvent[] } {
  try {
    const v = JSON.parse(localStorage.getItem(SELF_KEY) ?? 'null');
    if (v && typeof v === 'object') return { ms: v.ms, ev: Array.isArray(v.ev) ? v.ev : [] };
  } catch {
    /* unreadable: start over */
  }
  return { ev: [] };
}

/** Compare what is true now with this device's last state; new milestones become feed events. */
export function updateSelfFeed(cur: Milestones, now = Date.now()): void {
  const prev = loadSelfFeed();
  const next = advanceMilestones(prev.ms ? prev : null, cur, now);
  const same = prev.ms && JSON.stringify(prev.ms) === JSON.stringify(next.ms) && next.ev.length === prev.ev.length;
  if (same) return;
  localStorage.setItem(SELF_KEY, JSON.stringify({ ms: next.ms, ev: next.ev }));
  if (next.added) window.dispatchEvent(new Event(SELF_EVENT));
}

export function onSelfFeed(fn: () => void): () => void {
  window.addEventListener(SELF_EVENT, fn);
  return () => window.removeEventListener(SELF_EVENT, fn);
}

/** Events from two sources about the same person (this device, the shared profile), each milestone once (earliest). */
export function mergeFeeds(...lists: FeedEvent[][]): FeedEvent[] {
  const best = new Map<string, FeedEvent>();
  for (const e of lists.flat()) {
    // starting a prefecture can happen again after it was removed; keep those apart by day
    const key = e.k + '|' + (e.p ?? '') + '|' + (e.v ?? '') + (e.k === 'study' ? '|' + Math.floor(e.t / 86_400_000) : '');
    const b = best.get(key);
    if (!b || e.t < b.t) best.set(key, e);
  }
  return [...best.values()].sort((a, b) => b.t - a.t);
}
