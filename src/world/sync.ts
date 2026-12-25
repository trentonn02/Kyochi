// Cloud sync for world mode: a step of its own after the main sync (sync/sync.ts), with the same merge rules. Everything is
// in one collection, so a sync with nothing new costs a single small query:
//   users/{uid}/world/card:{cardId}      Card              — newest change wins
//   users/{uid}/world/log:{YYYY-MM-DD}   { entries }       — union
//   users/{uid}/world/time:{deviceId}    { days }          — each device's own study time; readers sum them
// No Firebase in here (that's cloud.ts), so two devices can be simulated in the tests.
import { calendarDate } from '../srs/day';
import type { Card, ReviewLog } from '../srs/types';
import { cardTime, logKey, logsByDay } from '../sync/merge';
import { worldStore, type WorldStore, type WorldTime } from './store';

export type Cursor = [number, number];
export type CloudWrite = { id: string; set: object } | { id: string; add: ReviewLog[] } | { id: string; remove: ReviewLog[] };
export interface WorldCloud {
  /** documents written after `cursor` (all without one), and the new cursor */
  pull(cursor: Cursor | null): Promise<{ docs: { id: string; data: Record<string, unknown> }[]; cursor: Cursor | null }>;
  write(ops: CloudWrite[]): Promise<void>;
  clear(): Promise<void>;
}

/** What this device has synced, per account. */
export interface WorldSyncState {
  cursor: Cursor | null;
  /** local time the last successful upload started; 0 = never */
  pushedAt: number;
  timeHash: string;
  /** the last "erase progress" applied here; null = never synced */
  resetSeen: number | null;
  /** undone answers already removed from the cloud */
  removed: string[];
}
export const newState = (): WorldSyncState => ({ cursor: null, pushedAt: 0, timeHash: '', resetSeen: null, removed: [] });

const lsKey = (uid: string) => `kyouchi.world.sync.${uid}`;
export function loadState(uid: string): WorldSyncState {
  try {
    return { ...newState(), ...JSON.parse(localStorage.getItem(lsKey(uid)) ?? '{}') };
  } catch {
    return newState();
  }
}
export function saveState(uid: string, s: WorldSyncState): void {
  try {
    localStorage.setItem(lsKey(uid), JSON.stringify(s));
  } catch {
    /* storage full / blocked: the next sync just does more work */
  }
}

/**
 * One full sync. `resetAt`: when progress was last erased on any device; `seenBefore`: the last erase the main sync had
 * applied on this device before this sync (null = its first sync, which keeps what the device has).
 */
export async function syncWorld(cloud: WorldCloud, s: WorldSyncState, o: { device: string; resetAt: number; seenBefore: number | null }, store: WorldStore = worldStore): Promise<void> {
  // 1. erased on another device
  s.resetSeen ??= o.seenBefore ?? o.resetAt;
  if (o.resetAt > s.resetSeen) {
    await store.erase();
    Object.assign(s, newState(), { resetSeen: o.resetAt, pushedAt: Date.now() });
  }

  // 2. pull + merge
  const { docs, cursor } = await cloud.pull(s.cursor);
  const cards: Card[] = [], logs: ReviewLog[] = [], times: Record<string, WorldTime> = {};
  for (const { id, data } of docs) {
    const key = id.slice(id.indexOf(':') + 1);
    if (id.startsWith('card:')) cards.push(data as unknown as Card);
    else if (id.startsWith('log:') && Array.isArray(data.entries)) logs.push(...(data.entries as ReviewLog[]));
    else if (id.startsWith('time:') && key !== o.device && data.days && typeof data.days === 'object') times[key] = data.days as WorldTime;
  }
  if (docs.length) await store.mergeRemote({ cards, logs, times });
  s.cursor = cursor;

  // 3. push what changed here since the last upload
  const startedAt = Date.now();
  const undone = await store.undone();
  const removed = new Set(s.removed);
  const toRemove = s.pushedAt ? undone.filter((l) => !removed.has(logKey(l))) : [];
  const time = await store.time();
  const timeHash = JSON.stringify(time);
  const ops: CloudWrite[] = [];
  for (const c of await store.cards()) if (cardTime(c) >= s.pushedAt) ops.push({ id: `card:${c.id}`, set: c });
  for (const [d, entries] of logsByDay((await store.logs()).filter((l) => l.ts >= s.pushedAt), calendarDate)) ops.push({ id: `log:${d}`, add: entries });
  // after the additions: an answer uploaded and then undone ends up removed
  for (const [d, entries] of logsByDay(toRemove, calendarDate)) ops.push({ id: `log:${d}`, remove: entries });
  if (timeHash !== s.timeHash && Object.keys(time).length) ops.push({ id: `time:${o.device}`, set: { days: time } });
  if (ops.length) await cloud.write(ops);
  s.pushedAt = startedAt;
  s.timeHash = timeHash;
  const still = new Set(undone.map(logKey));
  s.removed = [...removed, ...toRemove.map(logKey)].filter((k) => still.has(k));
}

/** After importing a file: the next sync compares everything again (as the main sync does), for every account used here. */
export function resyncAll(): void {
  const prefix = lsKey('');
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(prefix)) continue;
    const uid = k.slice(prefix.length);
    saveState(uid, { ...newState(), resetSeen: loadState(uid).resetSeen });
  }
}

/** After this device erased the cloud: its own erase is already applied. */
export function markErased(uid: string, resetAt: number): void {
  saveState(uid, { ...newState(), resetSeen: resetAt, pushedAt: resetAt });
}
