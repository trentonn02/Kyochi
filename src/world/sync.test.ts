import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OPTIONS } from '../srs/scheduler';
import type { ReviewLog } from '../srs/types';
import { getAllCards, getAllLogs } from '../storage/store';
import { WorldProgress } from './progress';
import { WorldStore } from './store';
import { newState, syncWorld, type CloudWrite, type WorldCloud } from './sync';

/** the cloud collection, with Firestore's arrayUnion / arrayRemove and server times */
class FakeCloud implements WorldCloud {
  docs = new Map<string, { t: number; data: any }>();
  clock = 0;
  writes = 0;
  fail = false;
  async pull(cursor: [number, number] | null) {
    const docs = [...this.docs].filter(([, d]) => !cursor || d.t > cursor[0]).map(([id, d]) => ({ id, data: structuredClone(d.data) }));
    const t = Math.max(cursor?.[0] ?? 0, ...[...this.docs.values()].map((d) => d.t));
    return { docs, cursor: t ? ([t, 0] as [number, number]) : null };
  }
  async write(ops: CloudWrite[]) {
    if (this.fail) throw new Error('offline');
    this.clock++;
    for (const op of ops) {
      this.writes++;
      const entries = ((this.docs.get(op.id)?.data.entries as ReviewLog[]) ?? []).map((e) => JSON.stringify(e));
      const data =
        'set' in op
          ? op.set
          : { entries: ('add' in op ? [...new Set([...entries, ...op.add.map((e) => JSON.stringify(e))])] : entries.filter((e) => !op.remove.some((r) => JSON.stringify(r) === e))).map((e) => JSON.parse(e)) };
      this.docs.set(op.id, { t: this.clock, data: structuredClone(data) });
    }
  }
  async clear() {
    this.docs.clear();
  }
}

let n = 0;
const now = () => Date.now();
const tick = (ms = 1000) => vi.setSystemTime(now() + ms);
async function device(cloud: FakeCloud) {
  const name = `dev${n++}`;
  const store = new WorldStore(name);
  const p = new WorldProgress(() => 'africa', store);
  await p.load();
  const state = newState();
  const sync = async (resetAt = 0, seenBefore: number | null = 0) => {
    tick();
    await syncWorld(cloud, state, { device: name, resetAt, seenBefore }, store);
    tick();
  };
  const good = async (unit: string) => {
    tick();
    await p.answer(unit, 'recognize', 3, { responseMs: 1, scope: 'africa' }, DEFAULT_OPTIONS);
  };
  return { name, store, p, state, sync, good };
}

describe('world sync', () => {
  let cloud: FakeCloud;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T12:00:00') });
    cloud = new FakeCloud();
    return () => vi.useRealTimers();
  });

  it('combines two devices that studied offline, study time included', async () => {
    const a = await device(cloud), b = await device(cloud);
    await a.good('KEN');
    await b.good('EGY');
    await b.good('KEN'); // later than a: this one wins
    await b.good('KEN');
    a.p.addTime('africa', 1000);
    b.p.addTime('africa', 500);
    await Promise.all([a.p.saveTime(), b.p.saveTime()]);
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      expect(d.p.get('KEN', 'recognize')!.reps).toBe(2);
      expect(d.p.get('EGY', 'recognize')!.reps).toBe(1);
      expect(await d.p.logs()).toHaveLength(4);
      expect([...d.p.timeByDay('africa').values()]).toEqual([1500]);
    }
    // the same after a restart, and nothing of it in the Japanese database
    const again = new WorldProgress(() => 'africa', a.store);
    await again.load();
    expect(again.get('EGY', 'recognize')!.reps).toBe(1);
    expect([(await getAllCards()).length, (await getAllLogs()).length]).toEqual([0, 0]);
  });

  it('writes nothing when nothing changed', async () => {
    const a = await device(cloud), b = await device(cloud);
    await a.good('KEN');
    await a.sync();
    await b.sync();
    for (const d of [a, b, a, b]) await d.sync();
    const w = cloud.writes;
    for (const d of [a, b]) await d.sync();
    expect(cloud.writes).toBe(w);
  });

  it('carries a reset to the other device, and studying again afterwards', async () => {
    const a = await device(cloud), b = await device(cloud);
    await a.good('KEN');
    await a.sync();
    await b.sync();
    tick();
    await b.p.reset('africa');
    expect(b.p.newIntroducedToday()).toBe(0);
    await b.sync();
    await a.sync();
    expect(a.p.level('KEN')).toBe(0);
    expect(await a.p.logs()).toHaveLength(1); // history is kept
    tick();
    await a.p.ensureCard('KEN', 'recognize');
    expect(a.p.newIntroducedToday()).toBe(1);
    await a.good('KEN');
    await a.sync();
    await b.sync();
    expect(b.p.get('KEN', 'recognize')!.reps).toBe(1);
  });

  it('an undone answer stays undone, whether or not it was uploaded', async () => {
    const a = await device(cloud), b = await device(cloud);
    await a.good('KEN');
    await a.sync();
    await a.good('KEN');
    await a.sync(); // uploaded, then taken back
    await a.p.undoLast();
    await a.good('EGY');
    await a.p.undoLast(); // never uploaded
    await a.sync();
    await a.sync();
    await b.sync();
    for (const d of [a, b]) {
      expect(d.p.get('KEN', 'recognize')!.reps).toBe(1);
      expect(d.p.level('EGY')).toBe(0);
      expect(await d.p.logs()).toHaveLength(1);
    }
  });

  it('an erase reaches the other device and nothing comes back', async () => {
    const a = await device(cloud), b = await device(cloud);
    await a.good('KEN');
    await a.sync();
    await b.sync();
    await b.good('EGY'); // not uploaded yet when a erases
    tick();
    const resetAt = now();
    await cloud.clear();
    await a.store.erase();
    Object.assign(a.state, newState(), { resetSeen: resetAt, pushedAt: resetAt });
    await b.sync(resetAt);
    await a.sync(resetAt);
    for (const d of [a, b]) {
      expect(await d.store.cards()).toHaveLength(0);
      expect(await d.p.logs()).toHaveLength(0);
      expect(d.p.level('KEN')).toBe(0);
    }
    // studied after the erase: kept
    await b.good('MAR');
    await b.sync(resetAt);
    await a.sync(resetAt);
    expect(a.p.get('MAR', 'recognize')!.reps).toBe(1);
  });

  it('a first sync keeps progress made before signing in; an erase already missed does not', async () => {
    const a = await device(cloud);
    await a.good('KEN');
    await a.sync(500, null); // account erased long ago, this device never synced
    expect(a.p.get('KEN', 'recognize')!.reps).toBe(1);
    const b = await device(cloud);
    await b.good('EGY');
    await b.sync(now(), 0); // erased while this device was away
    expect(b.p.get('EGY', 'recognize')).toBeUndefined();
  });

  it('an exported file restores everything, and the next sync uploads it', async () => {
    const a = await device(cloud), b = await device(cloud), c = await device(cloud);
    await a.good('KEN');
    await a.good('EGY');
    a.p.addTime('africa', 1000);
    await a.p.saveTime();
    const file = JSON.parse(JSON.stringify(await a.store.backup()));
    await c.good('MAR'); // replaced by the import
    await c.sync();
    await c.store.restore(file);
    Object.assign(c.state, newState(), { resetSeen: c.state.resetSeen }); // what resyncAll does
    expect(c.p.get('KEN', 'recognize')!.reps).toBe(1); // an open world mode sees it at once
    expect(c.p.get('MAR', 'recognize')).toBeUndefined();
    expect([...c.p.timeByDay('africa').values()]).toEqual([1000]);
    expect(await c.p.logs()).toHaveLength(2);
    await c.sync();
    await b.sync();
    expect(b.p.get('EGY', 'recognize')!.reps).toBe(1);
    // a damaged file changes nothing
    await expect(c.store.restore({ ...file, log: [{}] })).rejects.toThrow('damaged');
    expect(c.p.get('KEN', 'recognize')!.reps).toBe(1);
    expect((await c.store.cards()).length).toBeGreaterThan(1);
  });

  it('a failed upload is sent again next time', async () => {
    const a = await device(cloud), b = await device(cloud);
    await a.good('KEN');
    cloud.fail = true;
    await expect(a.sync()).rejects.toThrow('offline');
    cloud.fail = false;
    await a.sync();
    await b.sync();
    expect(b.p.get('KEN', 'recognize')!.reps).toBe(1);
  });
});
