// Desktop (Tauri) integration. In a normal browser every function here is a no-op.
//
// IndexedDB stays the live store; the desktop shell keeps a file copy of the full
// progress export in the user's AppData folder (see src-tauri/src/lib.rs):
//   • after any write, a debounced export is sent to the shell and written atomically;
//   • on start, if IndexedDB is empty (fresh install, cleared WebView data) and the
//     file exists, progress is restored from it before anything else loads.
import { exportAll, importAll, isEmpty, onWrite, type ExportFile } from '../storage/store';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

const SAVE_DELAY = 1500;
let timer: number | undefined;
let saving: Promise<void> | null = null;
let dirty = false;

async function saveNow(): Promise<void> {
  if (saving) {
    dirty = true; // a save is in flight; run once more after it
    return saving;
  }
  saving = (async () => {
    do {
      dirty = false;
      const data = await exportAll();
      await invoke('save_progress', { json: JSON.stringify(data) });
    } while (dirty);
  })()
    .catch((e) => console.error('Kyōchi: could not save progress file', e))
    .finally(() => {
      saving = null;
    });
  return saving;
}

function scheduleSave(): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => void saveNow(), SAVE_DELAY);
}

/** Call once before loading progress/settings. Restores from the file if needed and starts mirroring. */
export async function initDesktop(): Promise<{ restored: boolean }> {
  if (!isDesktop) return { restored: false };
  let restored = false;
  try {
    if (await isEmpty()) {
      const json = await invoke<string | null>('load_progress');
      if (json) {
        const data = JSON.parse(json) as ExportFile;
        if (data?.app === 'kyouchi') {
          await importAll(data);
          restored = true;
        }
      }
    }
  } catch (e) {
    console.error('Kyōchi: could not restore progress file', e);
  }
  onWrite(scheduleSave);
  // flush promptly when the window is hidden/minimized or closing
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      void saveNow();
    }
  });
  window.addEventListener('beforeunload', () => {
    if (timer !== undefined) void saveNow();
  });
  // make sure a file exists from the first launch on (e.g. right after importing browser progress)
  if (!restored) scheduleSave();
  return { restored };
}

export function progressFilePath(): Promise<string> {
  return invoke<string>('progress_path');
}

export function openDataFolder(): Promise<void> {
  return invoke<void>('open_data_folder');
}

/** Open the newest release's download page in the default browser. */
export function openReleasesPage(): Promise<void> {
  return invoke<void>('open_releases_page');
}

/**
 * F11: fullscreen on / off. Desktop: the native window (WebView2 has no F11 of its own); browser: the Fullscreen API
 * (where the browser hands F11 to the page at all — otherwise its own F11 fullscreen applies, which is just as good).
 */
export async function toggleFullscreen(): Promise<void> {
  if (isDesktop) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
    return;
  }
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen?.();
}

/** Save now (used by the Settings button) and resolve when the file is written. */
export function saveProgressFile(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  return saveNow();
}
