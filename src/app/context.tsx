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
import { setDayConfig } from '../srs/day';

interface AppCtx {
  db: AtlasDB;
  progress: ProgressStore;
  facts: FactsDB;
  settings: Settings;
  setSettings: (s: Settings) => void;
}

export const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ db, progress, facts, initialSettings, children }: { db: AtlasDB; progress: ProgressStore; facts: FactsDB; initialSettings: Settings; children: ReactNode }) {
  const [settings, setS] = useState(initialSettings);
  // the study day (time zone + start hour) applies before anything below renders
  setDayConfig(settings.dayTimeZone, settings.dayStartHour);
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
    const root = document.documentElement.style;
    root.setProperty('--border-k', String(settings.borderStroke));
    root.setProperty('--border-o', settings.borderLines ? '1' : '0');
    root.setProperty('--context-o', String(settings.contextOpacity));
    // border colors are a setting of their own, not part of the theme
    root.setProperty('--border-c', settings.borderColor);
    root.setProperty('--border-pref-c', settings.prefBorderColor);
    root.setProperty('--border-sat-c', settings.satBorderColor);
    root.setProperty('--border-pref-sat-c', settings.satPrefBorderColor);
  }, [settings.borderStroke, settings.borderLines, settings.contextOpacity, settings.borderColor, settings.prefBorderColor, settings.satBorderColor, settings.satPrefBorderColor]);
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
  | { name: 'travel' }
  | { name: 'social' }
  | { name: 'friend'; code: string; part: 'progress' | 'travel' }
  | { name: 'world'; part: 'study' | 'stats' }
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
    case 'travel':
      return { name: 'travel' };
    case 'social':
      return { name: 'social' };
    case 'friend':
      return /^[A-Z0-9]{8}$/.test(parts[1] ?? '') ? { name: 'friend', code: parts[1], part: parts[2] === 'travel' ? 'travel' : 'progress' } : { name: 'social' };
    case 'world':
      return { name: 'world', part: parts[1] === 'stats' ? 'stats' : 'study' };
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
    case 'friend':
      return `#/friend/${r.code}${r.part === 'travel' ? '/travel' : ''}`;
    case 'world':
      return `#/world${r.part === 'stats' ? '/stats' : ''}`;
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
