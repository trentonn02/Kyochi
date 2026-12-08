// Persistent storage (IndexedDB). Learning progress lives here — never only in React state.
// Schema is versioned; upgrades must migrate, never drop, existing stores.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Card, ReviewLog } from '../srs/types';

export interface Snapshot {
  date: string; // YYYY-MM-DD (local)
  introduced: number;
  familiar: number;
  mastered: number;
  score: number; // sum of unit levels
}

interface KyouchiSchema extends DBSchema {
  cards: { key: string; value: Card; indexes: { unit: string } };
  log: { key: number; value: ReviewLog; indexes: { ts: number } };
  meta: { key: string; value: { key: string; value: unknown } };
  snapshots: { key: string; value: Snapshot };
}

const DB_NAME = 'kyouchi';
const DB_VERSION = 1;
let dbp: Promise<IDBPDatabase<KyouchiSchema>> | null = null;

/** What was written: a store (and for meta, the key). 'all' = bulk import/erase. */
export type WriteEvent = { store: 'cards' | 'log' | 'meta' | 'snapshots' | 'all'; key?: string };
type WriteListener = (e: WriteEvent) => void;
const writeListeners = new Set<WriteListener>();
/** Called after every write (desktop: mirror to the progress file; sync: note changed notes/settings). */
export function onWrite(fn: WriteListener): () => void {
  writeListeners.add(fn);
  return () => void writeListeners.delete(fn);
}
const wrote = (e: WriteEvent) => writeListeners.forEach((f) => f(e));

export function db(): Promise<IDBPDatabase<KyouchiSchema>> {
  dbp ??= openDB<KyouchiSchema>(DB_NAME, DB_VERSION, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        const cards = d.createObjectStore('cards', { keyPath: 'id' });
        cards.createIndex('unit', 'unit');
        const log = d.createObjectStore('log', { keyPath: 'id', autoIncrement: true });
        log.createIndex('ts', 'ts');
        d.createObjectStore('meta', { keyPath: 'key' });
        d.createObjectStore('snapshots', { keyPath: 'date' });
      }
      // future versions: add stores/indexes here, keep data
    },
  });
  return dbp;
}

export async function getAllCards(): Promise<Card[]> {
  return (await db()).getAll('cards');
}
export async function putCard(c: Card): Promise<void> {
  await (await db()).put('cards', c);
  wrote({ store: 'cards' });
}
/** Adds a review log entry; returns its local id. */
export async function addLog(l: ReviewLog): Promise<number> {
  const { id: _omit, ...rest } = l;
  const id = await (await db()).add('log', rest as ReviewLog);
  wrote({ store: 'log' });
  return id;
}
/**
 * Review log entries removed by "undo", kept so cloud sync can remove them there too (if they were already
 * uploaded) and never pulls them back. Device-local; old entries are dropped after a month.
 */
export const UNDONE_LOGS_KEY = 'sync:undoneLogs';
export async function noteUndoneLog(l: ReviewLog, now = Date.now()): Promise<void> {
  const { id: _omit, ...rest } = l;
  const list = ((await getMeta<ReviewLog[]>(UNDONE_LOGS_KEY)) ?? []).filter((x) => now - x.ts < 30 * 86_400_000);
  list.push(rest as ReviewLog);
  await setMeta(UNDONE_LOGS_KEY, list.slice(-500));
}
/** Removes one review log entry (an undone answer). */
export async function deleteLog(id: number): Promise<void> {
  await (await db()).delete('log', id);
  wrote({ store: 'log' });
}
export async function getAllLogs(): Promise<ReviewLog[]> {
  return (await db()).getAll('log');
}
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key))?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await db()).put('meta', { key, value });
  wrote({ store: 'meta', key });
}
/** All meta entries whose key starts with `prefix` (e.g. every "trip:<code>"). */
export async function getMetaByPrefix<T>(prefix: string): Promise<{ key: string; value: T }[]> {
  return (await (await db()).getAll('meta', IDBKeyRange.bound(prefix, prefix + '￿'))) as { key: string; value: T }[];
}
export async function getMetaKeys(): Promise<string[]> {
  return (await db()).getAllKeys('meta');
}
export async function deleteMeta(key: string): Promise<void> {
  await (await db()).delete('meta', key);
  wrote({ store: 'meta', key });
}
export async function putSnapshot(s: Snapshot): Promise<void> {
  await (await db()).put('snapshots', s);
  wrote({ store: 'snapshots' });
}
export async function getSnapshots(): Promise<Snapshot[]> {
  return (await db()).getAll('snapshots');
}

/** Ask the browser not to evict our storage under pressure. */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported */
  }
}

export interface ExportFile {
  app: 'kyouchi';
  version: 1;
  exportedAt: string;
  cards: Card[];
  log: ReviewLog[];
  meta: { key: string; value: unknown }[];
  snapshots: Snapshot[];
}

export async function exportAll(): Promise<ExportFile> {
  const d = await db();
  return {
    app: 'kyouchi',
    version: 1,
    exportedAt: new Date().toISOString(),
    cards: await d.getAll('cards'),
    log: await d.getAll('log'),
    meta: await d.getAll('meta'),
    snapshots: await d.getAll('snapshots'),
  };
}

export async function importAll(f: ExportFile): Promise<void> {
  if (f.app !== 'kyouchi') throw new Error('Not a Kyōchi export');
  const d = await db();
  const tx = d.transaction(['cards', 'log', 'meta', 'snapshots'], 'readwrite');
  await Promise.all([tx.objectStore('cards').clear(), tx.objectStore('log').clear(), tx.objectStore('meta').clear(), tx.objectStore('snapshots').clear()]);
  for (const c of f.cards) await tx.objectStore('cards').put(c);
  for (const l of f.log) await tx.objectStore('log').put(l);
  for (const m of f.meta) await tx.objectStore('meta').put(m);
  for (const s of f.snapshots) await tx.objectStore('snapshots').put(s);
  await tx.done;
  wrote({ store: 'all', key: 'import' });
}

/** True when nothing has been stored yet (no cards, no review log, no settings). */
export async function isEmpty(): Promise<boolean> {
  const d = await db();
  const [c, l, m] = await Promise.all([d.count('cards'), d.count('log'), d.count('meta')]);
  return c === 0 && l === 0 && m === 0;
}

export async function clearAll(): Promise<void> {
  const d = await db();
  const tx = d.transaction(['cards', 'log', 'snapshots'], 'readwrite');
  await Promise.all([tx.objectStore('cards').clear(), tx.objectStore('log').clear(), tx.objectStore('snapshots').clear()]);
  await tx.done;
  wrote({ store: 'all', key: 'erase' });
}

// ---- bulk writes used by cloud sync (merged-in data from other devices) ----
export async function putCards(cards: Card[]): Promise<void> {
  if (!cards.length) return;
  const tx = (await db()).transaction('cards', 'readwrite');
  for (const c of cards) void tx.store.put(c);
  await tx.done;
  wrote({ store: 'cards' });
}
export async function addLogs(logs: ReviewLog[]): Promise<void> {
  if (!logs.length) return;
  const tx = (await db()).transaction('log', 'readwrite');
  for (const l of logs) {
    const { id: _omit, ...rest } = l;
    void tx.store.add(rest as ReviewLog);
  }
  await tx.done;
  wrote({ store: 'log' });
}
export async function putSnapshots(snaps: Snapshot[]): Promise<void> {
  if (!snaps.length) return;
  const tx = (await db()).transaction('snapshots', 'readwrite');
  for (const s of snaps) void tx.store.put(s);
  await tx.done;
  wrote({ store: 'snapshots' });
}
