// World mode's cloud collection (Firestore), covered by the existing security rules: users/{uid}/… is private to its owner.
// Loaded only when signed in.
import { arrayRemove, arrayUnion, collection, doc, getDocsFromServer, orderBy, query, serverTimestamp, Timestamp, where, writeBatch, type WriteBatch } from 'firebase/firestore';
import { fb } from '../sync/firebase';
import { deviceId } from '../sync/sync';
import { loadState, saveState, syncWorld, type Cursor, type WorldCloud } from './sync';

export function firestoreWorld(uid: string): WorldCloud {
  const { fs } = fb();
  const col = collection(fs, 'users', uid, 'world');
  const batched = async (ops: ((b: WriteBatch) => void)[]) => {
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(fs);
      ops.slice(i, i + 400).forEach((op) => op(b));
      await b.commit();
    }
  };
  return {
    async pull(cursor) {
      const snap = await getDocsFromServer(cursor ? query(col, where('_t', '>', new Timestamp(cursor[0], cursor[1])), orderBy('_t')) : query(col));
      let next: Cursor | null = cursor;
      const docs = snap.docs.map((d) => {
        const { _t, ...data } = d.data();
        const t = _t as Timestamp | undefined;
        if (t && (!next || t.seconds > next[0] || (t.seconds === next[0] && t.nanoseconds > next[1]))) next = [t.seconds, t.nanoseconds];
        return { id: d.id, data };
      });
      return { docs, cursor: next };
    },
    write: (ops) =>
      batched(
        ops.map((op) => (b) => {
          const ref = doc(col, op.id);
          const _t = serverTimestamp();
          if ('set' in op) b.set(ref, { ...op.set, _t });
          else b.set(ref, { entries: 'add' in op ? arrayUnion(...op.add) : arrayRemove(...op.remove), _t }, { merge: true });
        })
      ),
    async clear() {
      const snap = await getDocsFromServer(query(col));
      await batched(snap.docs.map((d) => (b) => b.delete(d.ref)));
    },
  };
}

export async function syncWorldNow(uid: string, resetAt: number, seenBefore: number | null): Promise<void> {
  const s = loadState(uid);
  await syncWorld(firestoreWorld(uid), s, { device: await deviceId(), resetAt, seenBefore });
  saveState(uid, s);
}
