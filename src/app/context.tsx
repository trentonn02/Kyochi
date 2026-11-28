import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { AtlasDB } from '../data/db';
import type { ProgressStore } from '../srs/progress';
import type { Settings } from '../settings/settings';
import { saveSettings, SIDE_WIDTH_DEFAULT, SIDE_WIDTH_RANGE } from '../settings/settings';
import { applyTheme } from '../theme/theme';
import { configureSound } from '../sound/sound';
import { fmt, STRINGS, type StringKey } from '../i18n/strings';
import type { FactsDB } from '../facts/facts';
import { onRemoteSettings } from '../sync/sync';

interface AppCtx {
  db: AtlasDB;
  progress: ProgressStore;
  facts: FactsDB;
  settings: Settings;
  setSettings: (s: Settings) => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ db, progress, facts, initialSettings, children }: { db: AtlasDB; progress: ProgressStore; facts: FactsDB; initialSettings: Settings; children: ReactNode }) {
  const [settings, setS] = useState(initialSettings);
  const setSettings = useCallback((s: Settings) => {
    setS(s);
    void saveSettings(s);
  }, []);
  // settings changed on another device (cloud sync has already saved them locally)
  useEffect(() => {
    onRemoteSettings(setS);
    return () => onRemoteSettings(null);
  }, []);
  useEffect(() => {
    document.documentElement.lang = settings.lang;
    document.documentElement.dataset.anim = settings.animations;
  }, [settings.lang, settings.animations]);
  // theme and side-panel scaling apply immediately, no restart needed
  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  useEffect(() => {
    const w = Math.max(SIDE_WIDTH_RANGE[0], Math.min(SIDE_WIDTH_RANGE[1], settings.sideWidth));
    document.documentElement.style.setProperty('--side-w', `${w}px`);
    document.documentElement.style.setProperty('--side-scale', String(w / SIDE_WIDTH_DEFAULT));
  }, [settings.sideWidth]);
  // outline widths on the study screen's map (multipliers used by the CSS)
  useEffect(() => {
    document.documentElement.style.setProperty('--pref-stroke-k', String(settings.prefStroke));
    document.documentElement.style.setProperty('--muni-stroke-k', String(settings.muniStroke));
    document.documentElement.style.setProperty('--pref-stroke-o', String(settings.prefLines ? settings.prefOpacity : 0));
    document.documentElement.style.setProperty('--muni-stroke-o', String(settings.muniLines ? settings.muniOpacity : 0));
  }, [settings.prefStroke, settings.muniStroke, settings.prefLines, settings.muniLines, settings.prefOpacity, settings.muniOpacity]);
  useEffect(() => configureSound(settings.sound, settings.soundVolume), [settings.sound, settings.soundVolume]);
  const value = useMemo(() => ({ db, progress, facts, settings, setSettings }), [db, progress, facts, settings, setSettings]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppProvider missing');
  return c;
}

export function useT() {
  const { settings } = useApp();
  return useCallback((k: StringKey, vars?: Record<string, string | number>) => fmt(STRINGS[settings.lang][k], vars), [settings.lang]);
}

/** Re-render when learning progress changes. */
export function useProgressVersion(): number {
  const { progress } = useApp();
  return useSyncExternalStore(
    (cb) => progress.subscribe(cb),
    () => progress.version
  );
}

// ---------- tiny hash router ----------
export type Route =
  | { name: 'home' }
  | { name: 'pref'; code: string; unit?: string }
  | { name: 'study'; scope?: string }
  | { name: 'stats' }
  | { name: 'settings' };

export function parseHash(h: string): Route {
  const parts = h.replace(/^#\/?/, '').split('/').filter(Boolean);
  switch (parts[0]) {
    case 'pref':
      return /^\d\d$/.test(parts[1] ?? '') ? { name: 'pref', code: parts[1], unit: parts[2] } : { name: 'home' };
    case 'study':
      return { name: 'study', scope: parts[1] };
    case 'stats':
      return { name: 'stats' };
    case 'settings':
      return { name: 'settings' };
    default:
      return { name: 'home' };
  }
}
export function routeHash(r: Route): string {
  switch (r.name) {
    case 'pref':
      return `#/pref/${r.code}${r.unit ? '/' + r.unit : ''}`;
    case 'study':
      return `#/study${r.scope ? '/' + r.scope : ''}`;
    default:
      return r.name === 'home' ? '#/' : `#/${r.name}`;
  }
}
export function navigate(r: Route) {
  const h = routeHash(r);
  if (location.hash !== h) location.hash = h;
}
export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
