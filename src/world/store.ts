// World mode's own IndexedDB database ("kyouchi-world"). Used by the progress store (study) and by the sync step, which
// also runs when world mode isn't open; `onRemote` tells an open world mode what arrived from other devices.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Card, ReviewLog } from '../srs/types';
import { cardsToApply, logKey, logsToAdd } from '../sync/merge';

/** study time in ms: continent → study day → ms */
export type WorldTime = Record<string, Record<string, number>>;

interface Schema extends DBSchema {
  cards: { key: string; value: Card };
  log: { key: number; value: ReviewLog };
  /** time: this device's study time · others: other devices' (device id → time) · undone: answers taken back */
  meta: { key: string; value: unknown };
}
export type RemoteChange = { cards?: Card[]; time?: WorldTime; others?: Record<string, WorldTime>; erased?: boolean };
/** world mode's part of an exported file */
export interface WorldBackup {
  cards: Card[];
  log: ReviewLog[];
  time: WorldTime;
  others: Record<string, WorldTime>;
}

/** answers taken back are remembered this long, so sync can remove them in the cloud and never brings them back */
const UNDONE_MS = 30 * 86_400_000;

export class WorldStore {
  private dbp: Promise<IDBPDatabase<Schema>> | null = null;
  private listeners = new Set<(c: RemoteChange) => void>();
  constructor(private name = 'kyouchi-world') {}

  private db() {
    return (this.dbp ??= openDB<Schema>(this.name, 1, {
      upgrade(d) {
        d.createObjectStore('cards', { keyPath: 'id' });
        d.createObjectStore('log', { keyPath: 'id', autoIncrement: true });
        d.createObjectStore('meta');
      },
    }));
  }
  onRemote(fn: (c: RemoteChange) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private emit(c: RemoteChange) {
    this.listeners.forEach((l) => l(c));
  }

  async cards(): Promise<Card[]> {
    return (await this.db()).getAll('cards');
  }
  async logs(): Promise<ReviewLog[]> {
    return (await this.db()).getAll('log');
  }
  async time(): Promise<WorldTime> {
    return ((await (await this.db()).get('meta', 'time')) as WorldTime | undefined) ?? {};
  }
  async others(): Promise<Record<string, WorldTime>> {
    return ((await (await this.db()).get('meta', 'others')) as Record<string, WorldTime> | undefined) ?? {};
  }
  async undone(): Promise<ReviewLog[]> {
    return ((await (await this.db()).get('meta', 'undone')) as ReviewLog[] | undefined) ?? [];
  }

  async putCards(cards: Card[]): Promise<void> {
    const tx = (await this.db()).transaction('cards', 'readwrite');
    await Promise.all([...cards.map((c) => tx.store.put(c)), tx.done]);
  }
  /** a graded answer; returns the log entry's id */
  async putAnswer(card: Card, log: ReviewLog): Promise<number> {
    const tx = (await this.db()).transaction(['cards', 'log'], 'readwrite');
    const [, id] = await Promise.all([tx.objectStore('cards').put(card), tx.objectStore('log').add(log), tx.done]);
    return id;
  }
  /** an answer taken back: the restored card, the log entry removed and remembered as undone */
  async undoAnswer(card: Card, log: ReviewLog, now: number): Promise<void> {
    const { id, ...entry } = log;
    const tx = (await this.db()).transaction(['cards', 'log', 'meta'], 'readwrite');
    const meta = tx.objectStore('meta');
    const list = (((await meta.get('undone')) as ReviewLog[] | undefined) ?? []).filter((x) => now - x.ts < UNDONE_MS);
    await Promise.all([tx.objectStore('cards').put(card), tx.objectStore('log').delete(id!), meta.put([...list, entry].slice(-500), 'undone'), tx.done]);
  }
  async saveTime(t: WorldTime): Promise<void> {
    await (await this.db()).put('meta', t, 'time');
  }

  /**
   * Merge what other devices uploaded, with the main mode's rules: the card changed last wins, answers are combined.
   * One transaction, so an answer given meanwhile is never overwritten by an older card.
   */
  async mergeRemote(remote: { cards: Card[]; logs: ReviewLog[]; times: Record<string, WorldTime> }): Promise<void> {
    const tx = (await this.db()).transaction(['cards', 'log', 'meta'], 'readwrite');
    const cards = tx.objectStore('cards'), log = tx.objectStore('log'), meta = tx.objectStore('meta');
    const apply = cardsToApply(new Map((await cards.getAll()).map((c) => [c.id, c])), remote.cards);
    for (const c of apply) void cards.put(c);
    if (remote.logs.length) {
      const undone = ((await meta.get('undone')) as ReviewLog[] | undefined) ?? [];
      const known = new Set([...(await log.getAll()), ...undone].map(logKey));
      for (const l of logsToAdd(known, remote.logs)) void log.add(l);
    }
    let others: Record<string, WorldTime> | undefined;
    if (Object.keys(remote.times).length) {
      others = { ...((await meta.get('others')) as Record<string, WorldTime> | undefined), ...remote.times };
      void meta.put(others, 'others');
    }
    await tx.done;
    if (apply.length || remote.logs.length || others) this.emit({ cards: apply, others });
  }

  /** everything for an exported file */
  async backup(): Promise<WorldBackup> {
    const [cards, log, time, others] = await Promise.all([this.cards(), this.logs(), this.time(), this.others()]);
    return { cards, log, time, others };
  }
  /** Replace everything with an exported file's (all of it, or nothing if the file is damaged). */
  async restore(b: WorldBackup): Promise<void> {
    const ok = Array.isArray(b?.cards) && Array.isArray(b.log) && b.cards.every((c) => typeof c?.id === 'string') && b.log.every((l) => typeof l?.cardId === 'string' && typeof l.ts === 'number');
    if (!ok) throw new Error('The world mode data in this file is damaged');
    const time = b.time ?? {}, others = b.others ?? {};
    const tx = (await this.db()).transaction(['cards', 'log', 'meta'], 'readwrite');
    const cards = tx.objectStore('cards'), log = tx.objectStore('log'), meta = tx.objectStore('meta');
    await Promise.all([
      cards.clear(),
      log.clear(),
      meta.clear(),
      ...b.cards.map((c) => cards.put(c)),
      ...b.log.map(({ id: _omit, ...l }) => log.add(l as ReviewLog)),
      meta.put(time, 'time'),
      meta.put(others, 'others'),
      tx.done,
    ]);
    this.emit({ erased: true, cards: b.cards, time, others });
  }

  /** "Erase progress": everything, study time and history included. */
  async erase(): Promise<void> {
    const tx = (await this.db()).transaction(['cards', 'log', 'meta'], 'readwrite');
    await Promise.all([tx.objectStore('cards').clear(), tx.objectStore('log').clear(), tx.objectStore('meta').clear(), tx.done]);
    this.emit({ erased: true });
  }
}

export const worldStore = new WorldStore();
