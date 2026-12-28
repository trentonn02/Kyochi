// Everything the main app uses of world mode (see README.md): the way in from Study and Progress, the page itself, and
// the switch in Settings. The rest (screens, data) is loaded only when world mode is opened.
import { Component, useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { navigate, useApp } from '../app/context';
import { play } from '../sound/sound';
import { useW } from './strings';

export type WorldPart = 'study' | 'stats';

export function GlobeIcon({ size = 17 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18M4.6 7.5h14.8M4.6 16.5h14.8" />
    </svg>
  );
}

/** Study screen: the globe beside the area buttons. `on`: shown in world mode, where it leads back to Japan. */
export function WorldSwitch({ on = false }: { on?: boolean }) {
  const { settings } = useApp();
  const w = useW();
  if (!settings.worldMode) return null;
  const label = w(on ? 'toJapan' : 'toWorld');
  return (
    <button
      className="btn"
      style={{ display: 'inline-flex', alignItems: 'center', alignSelf: 'stretch', minHeight: 36, padding: '0 10px', /* as tall as the boxes beside it */ ...(on ? { background: 'var(--ai)', borderColor: 'var(--ai)', color: 'var(--card)' } : {}) }}
      aria-pressed={on}
      title={label}
      aria-label={label}
      onClick={() => (play('tap'), navigate(on ? { name: 'study' } : { name: 'world', part: 'study' }))}
    >
      <GlobeIcon />
    </button>
  );
}

/** Progress screen: beside Social and Travel log. */
export function WorldStatsButton() {
  const { settings } = useApp();
  const w = useW();
  if (!settings.worldMode) return null;
  return (
    <button className="travel-open" onClick={() => (play('tap'), navigate({ name: 'world', part: 'stats' }))} title={w('stats')}>
      <GlobeIcon size={15} />
      <span>{w('mode')}</span>
    </button>
  );
}

/** A problem inside world mode stays there: the rest of the app keeps running. */
class Guard extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error('Kyōchi: world mode', e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** `active` false: kept in the background while Settings is open, so "back" returns to the same question */
export function WorldRoute({ part, active }: { part: WorldPart; active: boolean }) {
  const { settings } = useApp();
  const w = useW();
  const [View, setView] = useState<ComponentType<{ part: WorldPart; active: boolean }> | null>(null);
  const [failed, setFailed] = useState(false);
  const enabled = settings.worldMode;
  const load = useCallback(() => {
    setFailed(false);
    import('./WorldView').then((m) => setView(() => m.WorldView)).catch((e) => (console.error(e), setFailed(true)));
  }, []);
  useEffect(() => {
    // switched off (or an old link): the matching Japanese screen
    if (enabled) load();
    else if (active) navigate({ name: part === 'stats' ? 'stats' : 'study' });
  }, [enabled, active]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!enabled) return null;
  if (failed)
    return (
      <div className="map-loading">
        <span>{w('failed')}</span>
        <button className="btn" onClick={load}>
          {w('retry')}
        </button>
      </div>
    );
  return View ? (
    <Guard fallback={<div className="map-loading">{w('failed')}</div>}>
      <View part={part} active={active} />
    </Guard>
  ) : null;
}
