// Sync engine: Firebase Auth + Firestore pull/merge/push. Loaded on demand by sync.ts.
//
// Cloud layout (security rules: a user can only read/write users/{their uid}/…):
//   users/{uid}                    { resetAt }            — set when progress is erased (other devices follow)
//   users/{uid}/cards/{cardId}     Card                   — newest change wins
//   users/{uid}/logs/{YYYY-MM-DD}  { entries: [...] }     — union (arrayUnion)
//   users/{uid}/snaps/{YYYY-MM-DD} Snapshot               — higher score wins
//   users/{uid}/meta/{key}         { key, value, deleted, updatedAt } — notes + settings, newest edit wins
//   users/{uid}/time/{deviceId}    { days: StudyTime }    — each device's own study time; readers sum them
// Every document carries _t (server time of its last write); a pull fetches only documents newer than the
// last one seen per collection.
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup as fbSignInWithPopup,
  signOut as fbSignOut,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { fb } from './firebase';
import { cardTime, cardsToApply, combineNotes, logKey, logsByDay, logsToAdd, snapshotsToApply } from './merge';
import { deviceId, emitRemoteSettings, isSyncedMetaKey, progressStore, quietly, saveStamps, stamps, type AccountState, type SyncUser } from './sync';
import { addLogs, clearAll, deleteMeta, getAllCards, getAllLogs, getMeta, getMetaKeys, getSnapshots, putCards, putSnapshots, setMeta, type Snapshot } from '../storage/store';
import { localDate } from '../srs/progress';
import type { Card, ReviewLog } from '../srs/types';
import { OTHERS_KEY, ownStudyTime, reloadStudyTime, setOtherStudyTime, type StudyTime } from '../stats/studyTime';
import { bootSettings, LOCAL_ONLY_SETTINGS, normalizeSettings, saveSettings, type Settings } from '../settings/settings';

const COLLS = ['cards', 'logs', 'snaps', 'meta', 'time'] as const;
type Coll = (typeof COLLS)[number];

// ---------- auth ----------
export function watchAuth(cb: (u: SyncUser | null) => void): Promise<void> {
  const { auth } = fb();
  return new Promise((resolve) => {
    onAuthStateChanged(auth, (u) => {
      cb(u ? { uid: u.uid, email: u.email, name: u.displayName } : null);
      resolve();
    });
  });
}

export async function signInWithPopup(): Promise<void> {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  await fbSignInWithPopup(fb().auth, p);
}

export async function signInWithTokens(idToken: string, accessToken?: string): Promise<void> {
  await signInWithCredential(fb().auth, GoogleAuthProvider.credential(idToken, accessToken || null));
}

export async function signOut(): Promise<void> {
  await fbSignOut(fb().auth);
}

// ---------- helpers ----------
const col = (fs: Firestore, uid: string, c: Coll) => collection(fs, 'users', uid, c);
function strip<T>(d: DocumentData): T {
  const { _t, ...rest } = d;
  return rest as T;
}

type Op = (b: ReturnType<typeof writeBatch>) => void;
async function commit(fs: Firestore, ops: Op[]): Promise<void> {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(fs);
    ops.slice(i, i + 400).forEach((op) => op(b));
    await b.commit();
  }
}

function syncedSettings(s: Settings): Partial<Settings> {
  const out: Partial<Settings> = { ...s };
  for (const k of LOCAL_ONLY_SETTINGS) delete out[k];
  return out;
}

async function applyRemoteSettings(remote: Partial<Settings>): Promise<void> {
  const current = (await getMeta<Settings>('settings')) ?? bootSettings();
  const keep: Partial<Settings> = {};
  for (const k of LOCAL_ONLY_SETTINGS) (keep as any)[k] = (current as any)[k];
  const merged = normalizeSettings({ ...current, ...remote, ...keep });
  await saveSettings(merged);
  emitRemoteSettings(merged);
}

async function eraseLocal(): Promise<void> {
  await clearAll();
  await deleteMeta('studyTime');
  await deleteMeta(OTHERS_KEY);
  reloadStudyTime();
  await progressStore().reload();
}

// ---------- one full sync: (erase check) → pull + merge → push ----------
export async function syncOnce(uid: string, acc: AccountState): Promise<void> {
  if (!navigator.onLine) throw new Error('offline');
  const { fs } = fb();
  const me = await deviceId();

  // 1. progress erased on another device?
  const root = await getDocFromServer(doc(fs, 'users', uid));
  const resetAt = (root.exists() ? (root.data().resetAt as number | undefined) : undefined) ?? 0;
  if (acc.resetSeen == null) acc.resetSeen = resetAt; // first sync here: keep what this device has
  else if (resetAt > acc.resetSeen) {
    await quietly(eraseLocal);
    acc.resetSeen = resetAt;
    acc.pushedAt = Date.now();
    acc.timeHash = '';
  }

  // 2. pull everything newer than last time
  const pulled = {} as Record<Coll, { id: string; data: DocumentData }[]>;
  const newCursors = { ...acc.cursors };
  for (const c of COLLS) {
    const cur = acc.cursors[c];
    const q = cur ? query(col(fs, uid, c), where('_t', '>', new Timestamp(cur[0], cur[1])), orderBy('_t')) : query(col(fs, uid, c));
    const snap = await getDocsFromServer(q);
    pulled[c] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    for (const d of pulled[c]) {
      const t = d.data._t as Timestamp | undefined;
      if (t && (!newCursors[c] || t.seconds > newCursors[c][0] || (t.seconds === newCursors[c][0] && t.nanoseconds > newCursors[c][1])))
        newCursors[c] = [t.seconds, t.nanoseconds];
    }
  }

  // 3. merge into IndexedDB
  let progressChanged = false;
  if (pulled.cards.length) {
    const local = new Map((await getAllCards()).map((c) => [c.id, c] as const));
    const apply = cardsToApply(local, pulled.cards.map((d) => strip<Card>(d.data)));
    if (apply.length) {
      await quietly(() => putCards(apply));
      progressChanged = true;
    }
  }
  if (pulled.logs.length) {
    const localKeys = new Set((await getAllLogs()).map(logKey));
    const remote = pulled.logs.flatMap((d) => (Array.isArray(d.data.entries) ? (d.data.entries as ReviewLog[]) : []));
    const add = logsToAdd(localKeys, remote);
    if (add.length) {
      await quietly(() => addLogs(add));
      progressChanged = true;
    }
  }
  if (pulled.snaps.length) {
    const apply = snapshotsToApply(await getSnapshots(), pulled.snaps.map((d) => strip<Snapshot>(d.data)));
    await quietly(() => putSnapshots(apply));
  }
  if (pulled.time.length) {
    const others = { ...((await getMeta<Record<string, StudyTime>>(OTHERS_KEY)) ?? {}) };
    let changed = false;
    for (const d of pulled.time) {
      if (d.id === me || !d.data.days || typeof d.data.days !== 'object') continue;
      others[d.id] = d.data.days as StudyTime;
      changed = true;
    }
    if (changed) await quietly(() => setOtherStudyTime(others));
  }
  const fullPush = acc.pushedAt === 0; // first sync on this device (or after importing a file)
  for (const d of pulled.meta) {
    const m = d.data as { key?: string; value?: unknown; deleted?: boolean; updatedAt?: number };
    if (!isSyncedMetaKey(m.key) || typeof m.updatedAt !== 'number') continue;
    const key = m.key;
    const mine = stamps[key];
    if (mine != null && m.updatedAt <= mine) continue; // our edit is newer (it gets uploaded below)
    if (key === 'settings') {
      if (!m.deleted && m.value && typeof m.value === 'object') await quietly(() => applyRemoteSettings(m.value as Partial<Settings>));
      stamps[key] = m.updatedAt;
    } else {
      const local = await getMeta<string>(key);
      // (travel statuses are single values, not texts: those simply take the newest)
      if (mine == null && fullPush && !key.startsWith('trip:') && typeof local === 'string' && local.trim() && !m.deleted && typeof m.value === 'string' && m.value !== local) {
        // this device had its own note before it was ever synced: keep both texts (and upload the result)
        const both = combineNotes(local, m.value);
        await quietly(() => setMeta(key, both));
        stamps[key] = Date.now();
      } else {
        if (m.deleted || typeof m.value !== 'string') await quietly(() => deleteMeta(key));
        else await quietly(() => setMeta(key, m.value));
        stamps[key] = m.updatedAt;
      }
    }
  }
  if (fullPush) {
    // notes/settings made before this device ever synced: upload them unless the cloud already had newer ones
    const now = Date.now();
    for (const k of await getMetaKeys()) if (isSyncedMetaKey(k) && stamps[k] == null) stamps[k] = now;
  }
  saveStamps();
  if (progressChanged) await progressStore().reload();
  acc.cursors = newCursors;

  // 4. push what changed here since the last upload
  const since = acc.pushedAt;
  const startedAt = Date.now();
  const ops: Op[] = [];
  const t = serverTimestamp();
  for (const c of await getAllCards()) if (cardTime(c) >= since) ops.push((b) => b.set(doc(fs, 'users', uid, 'cards', c.id), { ...c, _t: t }));
  const logs = (await getAllLogs()).filter((l) => l.ts >= since);
  for (const [day, entries] of logsByDay(logs, localDate))
    ops.push((b) => b.set(doc(fs, 'users', uid, 'logs', day), { entries: arrayUnion(...entries), _t: t }, { merge: true }));
  const fromDay = since ? localDate(since) : '';
  for (const s of await getSnapshots()) if (s.date >= fromDay) ops.push((b) => b.set(doc(fs, 'users', uid, 'snaps', s.date), { ...s, _t: t }));
  const own = await ownStudyTime();
  const ownHash = JSON.stringify(own);
  if (ownHash !== acc.timeHash && Object.keys(own).length) ops.push((b) => b.set(doc(fs, 'users', uid, 'time', me), { days: own, _t: t }));
  for (const [key, at] of Object.entries(stamps)) {
    if (!isSyncedMetaKey(key) || at < since) continue;
    let value = await getMeta<unknown>(key);
    if (key === 'settings' && value && typeof value === 'object') value = syncedSettings(value as Settings);
    ops.push((b) => b.set(doc(fs, 'users', uid, 'meta', key), { key, value: value ?? null, deleted: value === undefined, updatedAt: at, _t: t }));
  }
  await commit(fs, ops);
  acc.pushedAt = startedAt;
  acc.timeHash = ownHash;
}

/** Erase all learning progress in the cloud and tell the other devices to do the same. Notes/settings stay. */
export async function eraseCloud(uid: string, acc: AccountState): Promise<void> {
  const { fs } = fb();
  for (const c of ['cards', 'logs', 'snaps', 'time'] as const) {
    const snap = await getDocsFromServer(query(col(fs, uid, c)));
    await commit(
      fs,
      snap.docs.map((d) => (b) => b.delete(d.ref))
    );
  }
  const resetAt = Date.now();
  await setDoc(doc(fs, 'users', uid), { resetAt }, { merge: true });
  acc.resetSeen = resetAt;
  acc.pushedAt = resetAt;
  acc.timeHash = '';
}
