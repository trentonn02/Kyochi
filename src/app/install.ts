// Web version: "install as an app" (home-screen app on Android / desktop Chrome / Edge), plus a small
// hook for phone-sized screens. The browser fires `beforeinstallprompt` when the site can be installed;
// we keep that event so Settings can show its own Install button.
import { useEffect, useState, useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** true when running as an installed app (home-screen icon), not in a browser tab */
export const isStandalone = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
}

export type InstallState = 'available' | 'installed' | 'unavailable';
const snapshot = (): InstallState => (installed || isStandalone() ? 'installed' : deferred ? 'available' : 'unavailable');

export function useInstall(): InstallState {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    snapshot,
    snapshot
  );
}

/** Show the browser's install dialog. Returns true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  await e.prompt();
  const { outcome } = await e.userChoice;
  deferred = null;
  emit();
  return outcome === 'accepted';
}

const NARROW = '(max-width: 860px)';
const TOUCH = '(hover: none) and (pointer: coarse)';
function useMedia(q: string): boolean {
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setN(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return n;
}
/** Phone-sized screen (same breakpoint as the stacked layouts in views.css). */
export const useNarrow = (): boolean => useMedia(NARROW);
/** A phone: phone-sized AND touch-only (a narrow desktop window is not a phone). */
export const usePhone = (): boolean => useMedia(`${NARROW} and ${TOUCH}`);

/** Touch screen without a mouse (phones, tablets). */
export const isTouch = (): boolean => typeof window !== 'undefined' && window.matchMedia(TOUCH).matches;
