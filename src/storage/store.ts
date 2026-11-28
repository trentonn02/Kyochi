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

/** Called after every write (the desktop app uses it to mirror progress to a file). */
let writeHook: (() => void) | null = null;
export function setWriteHook(fn: (() => void) | null): void {
  writeHook = fn;
}
const wrote = () => writeHook?.();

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
  wrote();
}
export async function addLog(l: ReviewLog): Promise<void> {
  const { id: _omit, ...rest } = l;
  await (await db()).add('log', rest as ReviewLog);
  wrote();
}
export async function getAllLogs(): Promise<ReviewLog[]> {
  return (await db()).getAll('log');
}
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key))?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await db()).put('meta', { key, value });
  wrote();
}
export async function deleteMeta(key: string): Promise<void> {
  await (await db()).delete('meta', key);
  wrote();
}
export async function putSnapshot(s: Snapshot): Promise<void> {
  await (await db()).put('snapshots', s);
  wrote();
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
  if (f.app !== 'kyouchi') throw new Error('Not a Kyouchi export');
  const d = await db();
  const tx = d.transaction(['cards', 'log', 'meta', 'snapshots'], 'readwrite');
  await Promise.all([tx.objectStore('cards').clear(), tx.objectStore('log').clear(), tx.objectStore('meta').clear(), tx.objectStore('snapshots').clear()]);
  for (const c of f.cards) await tx.objectStore('cards').put(c);
  for (const l of f.log) await tx.objectStore('log').put(l);
  for (const m of f.meta) await tx.objectStore('meta').put(m);
  for (const s of f.snapshots) await tx.objectStore('snapshots').put(s);
  await tx.done;
  wrote();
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
  wrote();
}
