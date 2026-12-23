// Cloud sync — sign-in state, when to sync, and local bookkeeping.
//
// Local-first: IndexedDB stays the live store and the app works fully offline. When signed in, changes are
// pulled from / pushed to Firestore (users/{uid}/…): at start, ~1 min after studying, ~15 s after editing a
// note or setting, every 5 minutes while the app is open, when it is hidden/closed and when coming back online.
// The Firebase SDK and the sync engine are loaded only once someone signs in (see engine.ts).
import { useSyncExternalStore } from 'react';
import type { ProgressStore } from '../srs/progress';
import { getMeta, onWrite, setMeta, type WriteEvent } from '../storage/store';
import type { Settings } from '../settings/settings';
import { isDesktop } from '../desktop/desktop';

export type SyncPhase = 'signedOut' | 'loading' | 'signingIn' | 'syncing' | 'idle' | 'error';
export interface SyncUser {
  uid: string;
  email: string | null;
  name: string | null;
}
export interface SyncState {
  phase: SyncPhase;
  user: SyncUser | null;
  lastSync: number | null;
  error: string | null;
  /** the shared profile couldn't be published (Social) */
  profileError?: string | null;
}

/** Persistent per-account sync progress (localStorage). */
export interface AccountState {
  cursors: Record<string, [number, number]>; // collection → last pulled server time [seconds, nanos]
  pushedAt: number; // local time of the last successful upload start
  timeHash: string; // own study-time record as last uploaded
  resetSeen: number | null; // last "erase everything" (resetAt) this device has applied; null = never synced
  lastSync: number | null;
  /** undone answers already removed from the cloud review log (logKey) */
  removedLogs?: string[];
}

const LS_USER = 'kyouchi.sync.user';
const LS_STAMPS = 'kyouchi.sync.stamps';
const lsAccount = (uid: string) => `kyouchi.sync.account.${uid}`;

let state: SyncState = { phase: 'signedOut', user: null, lastSync: null, error: null };
const subs = new Set<() => void>();
function setState(p: Partial<SyncState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}
export function useSync(): SyncState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => state
  );
}
export const syncState = () => state;

// ---------- local bookkeeping ----------
const readJSON = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const writeJSON = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full / blocked */
  }
};

/** Notes, settings and the travel log are synced; everything else in 'meta' is device-local (or synced differently). */
export const isSyncedMetaKey = (k?: string): k is string => !!k && (k === 'settings' || k.startsWith('note:') || k.startsWith('trip:') || k.startsWith('tripnote:'));

/** When each synced note/setting was last edited on this device (or received). */
export const stamps: Record<string, number> = readJSON(LS_STAMPS, {});
export const saveStamps = () => writeJSON(LS_STAMPS, stamps);

export function loadAccount(uid: string): AccountState {
  return { cursors: {}, pushedAt: 0, timeHash: '', resetSeen: null, lastSync: null, ...readJSON<Partial<AccountState>>(lsAccount(uid), {}) };
}
export const saveAccount = (uid: string, a: AccountState) => writeJSON(lsAccount(uid), a);

/** A random id for this installation (kept in IndexedDB so the desktop progress file restores it). */
export async function deviceId(): Promise<string> {
  let id = await getMeta<string>('sync:device');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    await setMeta('sync:device', id);
  }
  return id;
}

// writes made while applying data from the cloud must not be treated as local edits
let quietDepth = 0;
export async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  quietDepth++;
  try {
    return await fn();
  } finally {
    quietDepth--;
  }
}

// settings received from another device → the React app (context.tsx subscribes)
let settingsListener: ((s: Settings) => void) | null = null;
export function onRemoteSettings(fn: ((s: Settings) => void) | null) {
  settingsListener = fn;
}
export const emitRemoteSettings = (s: Settings) => settingsListener?.(s);

// ---------- lifecycle ----------
let progressRef: ProgressStore | null = null;
export const progressStore = () => progressRef!;
let authStarted: Promise<void> | null = null;

/** Call once after progress has loaded. Loads Firebase only if this device was signed in before. */
export function initSync(progress: ProgressStore): void {
  progressRef = progress;
  onWrite(onLocalWrite);
  window.addEventListener('online', () => requestSync(1000));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') requestSync(0);
    else if (state.lastSync && Date.now() - state.lastSync > 60_000) requestSync(500);
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') requestSync(0);
  }, 5 * 60_000);
  if (localStorage.getItem(LS_USER)) void startAuth();
}

function startAuth(): Promise<void> {
  authStarted ??= (async () => {
    setState({ phase: 'loading', error: null });
    const eng = await import('./engine');
    await eng.watchAuth((u) => {
      if (u) {
        writeJSON(LS_USER, u.uid);
        setState({ user: u, phase: 'idle', error: null, lastSync: loadAccount(u.uid).lastSync });
        requestSync(0);
      } else {
        setState({ user: null, phase: 'signedOut' });
      }
    });
  })().catch((e) => {
    authStarted = null;
    setState({ phase: 'error', error: String(e?.message ?? e) });
  });
  return authStarted;
}

let cancelSignIn: (() => void) | null = null;

export async function signIn(): Promise<void> {
  setState({ phase: 'signingIn', error: null });
  try {
    await startAuth();
    const eng = await import('./engine');
    if (isDesktop) {
      const { desktopSignIn } = await import('./desktopAuth');
      const pending = desktopSignIn();
      cancelSignIn = pending.cancel;
      const tok = await pending.result;
      await eng.signInWithTokens(tok.idToken, tok.accessToken);
    } else {
      await eng.signInWithPopup();
    }
    // watchAuth's callback moves on to 'idle' and the first sync
  } catch (e: any) {
    const cancelled = e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request' || e?.message === 'cancelled';
    setState({ phase: state.user ? 'idle' : 'signedOut', error: cancelled ? null : String(e?.message ?? e) });
  } finally {
    cancelSignIn = null;
  }
}

export function cancelDesktopSignIn() {
  cancelSignIn?.();
}

export async function signOut(): Promise<void> {
  await syncNow().catch(() => {}); // upload anything pending first
  const eng = await import('./engine');
  await eng.signOut();
  localStorage.removeItem(LS_USER);
  setState({ user: null, phase: 'signedOut', lastSync: null, error: null });
}

// ---------- running syncs ----------
let timer: number | undefined;
let running: Promise<void> | null = null;
let again = false;

export function requestSync(delayMs: number): void {
  if (!state.user) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), delayMs);
}

export function syncNow(): Promise<void> {
  if (!state.user) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  clearTimeout(timer);
  const user = state.user;
  running = (async () => {
    setState({ phase: 'syncing', error: null });
    try {
      const eng = await import('./engine');
      const acc = loadAccount(user.uid);
      const seenBefore = acc.resetSeen;
      await eng.syncOnce(user.uid, acc);
      acc.lastSync = Date.now();
      saveAccount(user.uid, acc);
      // world mode (src/world) syncs apart: a problem there is reported, but leaves everything above done
      const worldError = await import('../world/cloud').then((w) => w.syncWorldNow(user.uid, acc.resetSeen ?? 0, seenBefore)).then(() => null, (e) => e ?? new Error('world'));
      if (state.user?.uid === user.uid) setState({ phase: 'idle', lastSync: acc.lastSync });
      await publishProfileNow(user.uid);
      if (worldError) throw worldError;
    } catch (e: any) {
      console.warn('Kyōchi sync failed', e);
      if (state.user) setState({ phase: 'error', error: navigator.onLine ? String(e?.message ?? e) : 'offline' });
    }
  })().finally(() => {
    running = null;
    if (again) {
      again = false;
      requestSync(2000);
    }
  });
  return running;
}

/** Social: bring the shared profile up to date with the settings (after each sync; failures don't fail the sync). */
async function publishProfileNow(uid: string): Promise<void> {
  try {
    const [{ publishProfile }, { normalizeSettings, bootSettings }] = await Promise.all([import('../social/cloud'), import('../settings/settings')]);
    const settings = normalizeSettings((await getMeta<Partial<Settings>>('settings')) ?? bootSettings());
    await publishProfile(uid, settings, progressRef!);
    if (state.profileError) setState({ profileError: null });
  } catch (e: any) {
    console.warn('Kyōchi: could not publish the shared profile', e);
    setState({ profileError: e?.code === 'permission-denied' ? 'permission' : String(e?.message ?? e) });
  }
}

/** "Erase progress" while signed in: also erase it in the cloud and on the other devices. */
export async function eraseCloudProgress(): Promise<void> {
  if (!state.user) return;
  const eng = await import('./engine');
  const uid = state.user.uid;
  const acc = loadAccount(uid);
  // world mode first: the main erase is what tells the other devices
  const [{ firestoreWorld }, { markErased }] = await Promise.all([import('../world/cloud'), import('../world/sync')]);
  await firestoreWorld(uid).clear();
  await eng.eraseCloud(uid, acc);
  saveAccount(uid, acc);
  markErased(uid, acc.resetSeen!);
}

function onLocalWrite(e: WriteEvent) {
  if (quietDepth > 0) return;
  if (e.store === 'meta') {
    if (isSyncedMetaKey(e.key)) {
      stamps[e.key] = Date.now();
      saveStamps();
      requestSync(15_000);
    }
  } else if (e.store === 'cards' || e.store === 'log') {
    requestSync(60_000);
  } else if (e.store === 'all' && e.key === 'import') {
    // a progress file was imported: upload all of it and re-read the cloud
    if (state.user) {
      const acc = loadAccount(state.user.uid);
      saveAccount(state.user.uid, { ...acc, cursors: {}, pushedAt: 0, timeHash: '' });
      requestSync(2000);
    }
  }
}
