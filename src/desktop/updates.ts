// In-app updates for the desktop app (Tauri updater plugin).
//
// Releases are published to GitHub Releases by scripts/release.ps1. Each release carries the
// signed installer and a latest.json manifest; the app only accepts updates signed with the
// project's update key (public key in src-tauri/tauri.conf.json).
// In a normal browser every function here is a no-op.
import { useEffect, useState } from 'react';
import { isDesktop, saveProgressFile } from './desktop';

export type UpdateStatus = 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'installing' | 'error';
export interface UpdateState {
  status: UpdateStatus;
  current?: string;
  version?: string;
  notes?: string;
  date?: string;
  progress?: number; // 0..1 while downloading (undefined if the size is unknown)
  error?: string;
  checkedAt?: number;
  dismissed?: boolean; // banner closed for this session
  manual?: boolean; // the update couldn't be verified: reinstall by hand from the releases page
}

type Update = Awaited<ReturnType<typeof import('@tauri-apps/plugin-updater').check>>;

let state: UpdateState = { status: 'idle' };
let pending: Update = null;
const subs = new Set<() => void>();
function set(p: Partial<UpdateState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}

export function useUpdates(): UpdateState {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => void subs.delete(f);
  }, []);
  return state;
}

export async function currentVersion(): Promise<string | undefined> {
  if (!isDesktop) return undefined;
  if (!state.current) {
    const { getVersion } = await import('@tauri-apps/api/app');
    set({ current: await getVersion() });
  }
  return state.current;
}

/** Ask GitHub whether a newer signed release exists. `quiet` = don't surface network errors (startup check). */
export async function checkForUpdates(quiet = false): Promise<void> {
  if (!isDesktop || state.status === 'checking' || state.status === 'downloading' || state.status === 'installing') return;
  set({ status: 'checking', error: undefined, manual: false });
  try {
    await currentVersion();
    const { check } = await import('@tauri-apps/plugin-updater');
    pending = await check();
    if (pending) set({ status: 'available', version: pending.version, notes: pending.body ?? undefined, date: pending.date ?? undefined, checkedAt: Date.now() });
    else set({ status: 'none', checkedAt: Date.now() });
  } catch (e) {
    set(quiet ? { status: 'idle' } : { status: 'error', error: String((e as Error)?.message ?? e) });
  }
}

/** Download, verify and install the pending update, then restart into the new version. Progress is kept. */
export async function installUpdate(): Promise<void> {
  if (!pending) return;
  try {
    await saveProgressFile().catch(() => {}); // make sure the progress file is current before the app closes
    let total = 0, got = 0;
    set({ status: 'downloading', progress: undefined });
    await pending.downloadAndInstall((ev) => {
      if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
      else if (ev.event === 'Progress') {
        got += ev.data.chunkLength;
        if (total) set({ progress: Math.min(1, got / total) });
      } else if (ev.event === 'Finished') set({ status: 'installing', progress: 1 });
    });
    // Windows closes the app to run the installer, which reopens it; elsewhere restart explicitly
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (e) {
    const error = String((e as Error)?.message ?? e);
    // a release signed with a different key than this copy trusts can only be installed by hand
    set({ status: 'error', error, manual: /signature|verify|pubkey|public key/i.test(error), dismissed: false });
  }
}

export function dismissUpdateBanner(): void {
  set({ dismissed: true });
}

/** The release notes in one language: they're written Japanese first, then "■ What's new" in English. */
export function notesFor(notes: string | undefined, lang: string): string[] {
  if (!notes) return [];
  const i = notes.search(/■\s*What's new/i);
  const part = i < 0 ? notes : lang === 'en' ? notes.slice(i) : notes.slice(0, i);
  return part
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('■'))
    .map((l) => l.replace(/^[・\-*]\s*/, ''));
}

// development only: preview the update popup in a browser (window.__kyouchiFakeUpdate('9.9.9', notes))
if (import.meta.env.DEV)
  (window as unknown as Record<string, unknown>).__kyouchiFakeUpdate = (version: string, notes?: string) =>
    set({ status: 'available', version, notes, dismissed: false, checkedAt: Date.now() });
