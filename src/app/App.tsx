import { useEffect, useRef, useState } from 'react';
import { navigate, useApp, useRoute, useT, type Route } from './context';
import { HomeView } from '../views/HomeView';
import { PrefectureView } from '../views/PrefectureView';
import { StudyView } from '../views/StudyView';
import { StatsView } from '../views/StatsView';
import { TravelLogView } from '../views/TravelLogView';
import { SettingsView } from '../views/SettingsView';
import { FriendView, SocialView } from '../views/SocialView';
import { play } from '../sound/sound';
import { useStudyIndicator } from './studyIndicator';
import { RANDOM_PER_PREF_RANGE, clampPerPref } from '../settings/settings';
import { isDesktop, openReleasesPage, toggleFullscreen } from '../desktop/desktop';
import { checkForUpdates, dismissUpdateBanner, installUpdate, useUpdates } from '../desktop/updates';

export function App() {
  const route = useRoute();
  const { progress, db, settings } = useApp();
  // Remember where Settings was opened from. Coming from Study, the study screen (and any running
  // session) stays mounted but hidden, so "back" returns to exactly the same question.
  const prevRef = useRef<Route>(route);
  const [settingsFrom, setSettingsFrom] = useState<Route | null>(null);
  const lastStudy = useRef<Route & { name: 'study' }>({ name: 'study' });
  if (route.name === 'study') lastStudy.current = route;
  useEffect(() => {
    if (route.name === 'settings') {
      if (prevRef.current.name !== 'settings') setSettingsFrom(prevRef.current);
    } else setSettingsFrom(null);
    prevRef.current = route;
  }, [route]);
  // the 3D main menu is built once and then kept (paused) while other screens are open
  const [homeBuilt, setHomeBuilt] = useState(route.name === 'home');
  useEffect(() => {
    if (route.name === 'home') setHomeBuilt(true);
  }, [route.name]);
  const keepStudy =route.name === 'study' || (route.name === 'settings' && (settingsFrom?.name === 'study' || prevRef.current.name === 'study'));
  // one mastery snapshot per day (for the history chart), over all learning units
  useEffect(() => {
    const codes = db.units.filter((u) => u.kind !== 'unassigned').map((u) => u.code);
    void progress.snapshot(codes);
    const unsub = progress.subscribe(() => void progress.snapshot(codes));
    return () => {
      unsub();
    };
  }, [progress, db]);
  // desktop app: quiet update check shortly after start (no-op in a browser)
  useEffect(() => {
    if (!isDesktop || !settings.autoCheckUpdates) return;
    const id = window.setTimeout(() => void checkForUpdates(true), 4000);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // F11 = fullscreen, on every screen
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'F11' || e.repeat) return;
      e.preventDefault();
      toggleFullscreen().catch((err) => console.warn('Kyōchi: fullscreen not available', err));
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  return (
    <div className={`app route-${route.name}`} data-lang={settings.lang}>
      <Ambient />
      <Nav route={route} back={route.name === 'settings' && settingsFrom ? settingsFrom : null} />
      <UpdateBanner />
      <main className="view">
        {(homeBuilt || route.name === 'home') && (
          <div className="view-keep" hidden={route.name !== 'home'}>
            <HomeView active={route.name === 'home'} />
          </div>
        )}
        {route.name === 'pref' && <PrefectureView code={route.code} unit={route.unit} key={route.code} />}
        {keepStudy && (
          <div className="view-keep" hidden={route.name !== 'study'}>
            <StudyView scopeParam={lastStudy.current.scope} active={route.name === 'study'} />
          </div>
        )}
        {route.name === 'stats' && <StatsView />}
        {route.name === 'travel' && <TravelLogView />}
        {route.name === 'social' && <SocialView />}
        {route.name === 'friend' && <FriendView code={route.code} part={route.part} key={route.code} />}
        {route.name === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

/** Random study, next to the prefecture's name: one map or a map per prefecture, and (per prefecture) how many
 *  questions in a row come from one prefecture before moving on. */
function RandomControls() {
  const t = useT();
  const { db, settings, setSettings } = useApp();
  const hasActive = settings.activePrefs.some((c) => db.pref(c));
  const combined = settings.randomLayout === 'combined' && hasActive;
  const n = settings.randomPerPref;
  const [lo, hi] = RANDOM_PER_PREF_RANGE;
  const set = (patch: Partial<typeof settings>) => (play('tap'), setSettings({ ...settings, ...patch }));
  return (
    <span className="nav-now-random">
      <span className="nr-seg" role="group" aria-label={t('randomLayout')}>
        <button className={combined ? '' : 'on'} aria-pressed={!combined} title={t('randomSeparateHint')} onClick={() => set({ randomLayout: 'separate' })}>
          {t('randomSeparate')}
        </button>
        <button className={combined ? 'on' : ''} aria-pressed={combined} disabled={!hasActive} title={hasActive ? t('randomCombinedHint') : t('randomCombinedNone')} onClick={() => set({ randomLayout: 'combined' })}>
          {t('randomCombined')}
        </button>
      </span>
      {!combined && (
        <span className="nr-step" role="group" aria-label={t('randomPerPrefHint')} title={t('randomPerPrefHint')}>
          <button onClick={() => set({ randomPerPref: clampPerPref(n - 1) })} disabled={n <= lo} aria-label={t('randomPerPrefLess')}>
            −
          </button>
          <span className="nr-n">{t('randomPerPref', { n })}</span>
          <button onClick={() => set({ randomPerPref: clampPerPref(n + 1) })} disabled={n >= hi} aria-label={t('randomPerPrefMore')}>
            +
          </button>
        </span>
      )}
    </span>
  );
}

function Nav({ route, back }: { route: Route; back: Route | null }) {
  const t = useT();
  const { db, settings } = useApp();
  // during a study session: the prefecture on screen, centered in the bar
  const ind = useStudyIndicator();
  const indPref = route.name === 'study' && ind ? db.pref(ind.pref) : null;
  const items: [Route['name'], string, Route][] = [
    ['home', t('navHome'), { name: 'home' }],
    ['study', t('navStudy'), { name: 'study' }],
    ['stats', t('navStats'), { name: 'stats' }],
    ['settings', t('navSettings'), { name: 'settings' }],
  ];
  const active = route.name === 'pref' ? 'home' : route.name === 'travel' || route.name === 'social' || route.name === 'friend' ? 'stats' : route.name;
  return (
    <header className={`nav${back ? ' has-back' : ''}${indPref ? ' has-now' : ''}`}>
      <a className="brand" href="#/" onClick={(e) => (e.preventDefault(), navigate({ name: 'home' }))}>
        <span className="brand-mark">郷知</span>
        <span className="brand-roman">Kyōchi</span>
      </a>
      {indPref && (
        <div className="nav-now" aria-live="polite">
          {ind!.random && <span className="nav-now-mode">{t(settings.randomLayout === 'combined' && settings.activePrefs.some((c) => db.pref(c)) ? 'randomModeActive' : 'randomMode')}</span>}
          <span className="nav-now-pref" lang={settings.lang}>{settings.lang === 'ja' ? indPref.name : indPref.en}</span>
          {ind!.random && <RandomControls />}
          {ind!.cap != null && (
            <span className="nav-now-cap" tabIndex={0} aria-describedby="nav-cap-tip">
              {Math.floor(ind!.cap * 100)}%
              <span className="nav-cap-tip" id="nav-cap-tip" role="tooltip">
                <strong>{t('dailyCapHead')}</strong>
                <span>{t('dailyCapTitle')}</span>
              </span>
            </span>
          )}
        </div>
      )}
      <nav>
        {/* Settings opened from another screen: a way back, always reachable however far down Settings is scrolled */}
        {back && (
          <button className="nav-back" onClick={() => (play('tap'), navigate(back))}>
            ← {t(back.name === 'study' ? 'backToStudy' : back.name === 'stats' ? 'backToStats' : back.name === 'pref' ? 'backToMap' : 'backToHome')}
          </button>
        )}
        {items.map(([k, label, r]) => (
          <a key={k} href={'#/' + (k === 'home' ? '' : k)} className={active === k ? 'active' : ''} onClick={(e) => (e.preventDefault(), play('tap'), navigate(r))}>
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}

/** Small notice when a new version is available (desktop app). */
function UpdateBanner() {
  const u = useUpdates();
  const t = useT();
  if (!u.dismissed && u.status === 'error' && u.manual)
    return (
      <div className="update-banner" role="status">
        <span>{t('updManualShort')}</span>
        <button className="btn primary small" onClick={() => void openReleasesPage()}>
          {t('updManualOpen')}
        </button>
        <button className="update-close" aria-label="×" onClick={dismissUpdateBanner}>
          ×
        </button>
      </div>
    );
  if (u.dismissed || !['available', 'downloading', 'installing'].includes(u.status)) return null;
  const busy = u.status !== 'available';
  return (
    <div className="update-banner" role="status">
      <span>
        {busy ? (u.status === 'installing' ? t('updInstalling') : t('updDownloading', { pct: u.progress != null ? Math.round(u.progress * 100) + '%' : '…' })) : t('updAvailable', { v: u.version ?? '' })}
      </span>
      {!busy && (
        <>
          <button className="btn primary small" onClick={() => void installUpdate()}>
            {t('updInstall')}
          </button>
          <button className="btn ghost small" onClick={() => navigate({ name: 'settings' })}>
            {t('updDetails')}
          </button>
          <button className="update-close" aria-label="×" onClick={dismissUpdateBanner}>
            ×
          </button>
        </>
      )}
    </div>
  );
}

/** Very restrained ambient background: slow drifting light + a few motes. Disabled when animations are off. */
function Ambient() {
  const { settings } = useApp();
  return (
    <div className="ambient" aria-hidden data-anim={settings.animations}>
      <div className="ambient-glow a" />
      <div className="ambient-glow b" />
      {settings.animations === 'full' && (
        <div className="motes">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${-i * 7.3}s`, animationDuration: `${38 + ((i * 13) % 25)}s` }} />
          ))}
        </div>
      )}
    </div>
  );
}
