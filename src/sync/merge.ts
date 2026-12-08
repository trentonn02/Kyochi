// Pure merge rules for cloud sync (no Firebase / IndexedDB here, so they are unit-tested).
//
//   cards      — the version touched most recently wins (last review, or creation for unreviewed cards)
//   review log — union; an entry is identified by (cardId, ts)
//   snapshots  — per day, the one with the higher score wins
//   notes      — the most recent edit wins; when two devices had separate notes before their first sync,
//                both texts are kept
import type { Card, ReviewLog } from '../srs/types';
import type { Snapshot } from '../storage/store';

/** When a card last changed (a review, its creation, or an undone answer). */
export const cardTime = (c: Card): number => Math.max(c.lastReview ?? 0, c.firstSeen ?? 0, c.updatedAt ?? 0);

/** Remote cards that should replace (or add to) the local ones. */
export function cardsToApply(local: Map<string, Card>, remote: Card[]): Card[] {
  const out: Card[] = [];
  for (const r of remote) {
    if (!r || typeof r.id !== 'string') continue;
    const l = local.get(r.id);
    if (!l || cardTime(r) > cardTime(l) || (cardTime(r) === cardTime(l) && r.reps > l.reps)) out.push(r);
  }
  return out;
}

export const logKey = (l: Pick<ReviewLog, 'cardId' | 'ts'>): string => `${l.cardId}@${l.ts}`;

/** Remote log entries not yet stored locally (also de-duplicated among themselves). */
export function logsToAdd(localKeys: Set<string>, remote: ReviewLog[]): ReviewLog[] {
  const seen = new Set(localKeys);
  const out: ReviewLog[] = [];
  for (const r of remote) {
    if (!r || typeof r.cardId !== 'string' || typeof r.ts !== 'number') continue;
    const k = logKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    const { id: _omit, ...rest } = r;
    out.push(rest as ReviewLog);
  }
  return out;
}

export function snapshotsToApply(local: Snapshot[], remote: Snapshot[]): Snapshot[] {
  const byDate = new Map(local.map((s) => [s.date, s]));
  return remote.filter((r) => r && typeof r.date === 'string' && (!byDate.has(r.date) || r.score > byDate.get(r.date)!.score));
}

/** First sync on a device whose note existed before syncing: keep both texts. */
export function combineNotes(local: string, remote: string): string {
  const a = local.trim(), b = remote.trim();
  if (!a) return b;
  if (!b || b.includes(a)) return b;
  if (a.includes(b)) return a;
  return `${b}\n\n${a}`;
}

/**
 * Settings, one setting at a time: a remote value replaces the local one only when it was changed later
 * (`mine` / `theirs` = change time per setting; missing = never changed). `skip` = settings that stay per device.
 * `localNewer`: this device has a change the remote copy lacks (so it should upload its merged copy).
 */
export function mergeSettingFields<S extends object>(
  current: S,
  mine: Partial<Record<keyof S, number>>,
  remote: Partial<S>,
  theirs: Record<string, unknown>,
  skip: readonly (keyof S)[] = []
): { next: S; taken: Partial<Record<keyof S, number>>; localNewer: boolean } {
  const time = (k: PropertyKey) => (typeof theirs[k as string] === 'number' ? (theirs[k as string] as number) : 0);
  const next = { ...current };
  const taken: Partial<Record<keyof S, number>> = {};
  for (const k of Object.keys(remote) as (keyof S)[]) {
    if (skip.includes(k) || !(k in current)) continue;
    if (time(k) > (mine[k] ?? 0)) {
      next[k] = remote[k] as S[keyof S];
      taken[k] = time(k);
    }
  }
  const localNewer = (Object.keys(mine) as (keyof S)[]).some((k) => !skip.includes(k) && (mine[k] ?? 0) > time(k));
  return { next, taken, localNewer };
}

/** Group log entries by day (document per day in the cloud). */
export function logsByDay(logs: ReviewLog[], dayOf: (ts: number) => string): Map<string, ReviewLog[]> {
  const m = new Map<string, ReviewLog[]>();
  for (const l of logs) {
    const { id: _omit, ...rest } = l;
    const d = dayOf(l.ts);
    let arr = m.get(d);
    if (!arr) m.set(d, (arr = []));
    arr.push(rest as ReviewLog);
  }
  return m;
}
