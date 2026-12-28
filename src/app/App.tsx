import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { navigate, routeHash, useApp, useProgressVersion, useRoute, useT, type Route } from './context';
import { HomeView } from '../views/HomeView';
import { PrefectureView } from '../views/PrefectureView';
import { StudyView } from '../views/StudyView';
import { StatsView } from '../views/StatsView';
import { TravelLogView } from '../views/TravelLogView';
import { SettingsView } from '../views/SettingsView';
import { FriendView, SocialView } from '../views/SocialView';
import { WorldRoute } from '../world/entry';
import { play } from '../sound/sound';
import { useStudyIndicator } from './studyIndicator';
import { RANDOM_PER_PREF_RANGE, clampPerPref } from '../settings/settings';
import { RANDOM_FORMATS } from '../quiz/planner';
import { isDesktop, openReleasesPage, toggleFullscreen } from '../desktop/desktop';
import { checkForUpdates, dismissUpdateBanner, installUpdate, notesFor, useUpdates } from '../desktop/updates';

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
  // the same for a session in world mode
  const cameFrom = settingsFrom ?? prevRef.current;
  const keepWorld = route.name === 'settings' && cameFrom.name === 'world' && cameFrom.part === 'study';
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
    // and again every few hours, for an app left open for days
    const again = window.setInterval(() => void checkForUpdates(true), 6 * 3_600_000);
    return () => {
      clearTimeout(id);
      clearInterval(again);
    };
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
      <SelfMilestones />
      <Nav route={route} back={route.name === 'settings' && settingsFrom ? settingsFrom : null} />
      {route.name === 'home' ? <UpdatePopup /> : <UpdateBanner />}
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
        {(route.name === 'world' || keepWorld) && (
          <div className="view-keep" hidden={route.name !== 'world'}>
            <WorldRoute part={route.name === 'world' ? route.part : 'study'} active={route.name === 'world'} />
          </div>
        )}
        {route.name === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

/** Random study: a cog next to the prefecture's name opens its settings — the map (all of Japan or each question's
 *  prefecture), questions in a row per prefecture, and which studied prefectures may come up. `menu`: world mode's own. */
function RandomControls({ menu }: { menu?: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  return (
    <span className="nav-now-random" ref={ref}>
      <button className={'nr-cog' + (open ? ' on' : '')} aria-expanded={open} aria-haspopup="dialog" title={t('randomSettings')} aria-label={t('randomSettings')} onClick={() => (play('tap'), setOpen((o) => !o))}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
          <path
            fill="currentColor"
            d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.4 7.4 0 0 0-1.7-1L14.4 2.4a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5a.5.5 0 0 0 .6.2l2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7a.5.5 0 0 0 .5.4h4a.5.5 0 0 0 .5-.4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1a.5.5 0 0 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"
          />
        </svg>
      </button>
      {open && (menu ?? <RandomMenu />)}
    </span>
  );
}

function RandomMenu() {
  const t = useT();
  const { db, settings, setSettings, progress } = useApp();
  const version = useProgressVersion();
  const ja = settings.lang === 'ja';
  const combined = settings.randomLayout === 'combined';
  const n = settings.randomPerPref;
  const [lo, hi] = RANDOM_PER_PREF_RANGE;
  const set = (patch: Partial<typeof settings>) => (play('tap'), setSettings({ ...settings, ...patch }));
  // prefectures with at least one completed review (in prefecture-code order)
  const studied = useMemo(() => {
    const has = new Set<string>();
    for (const u of db.units) if (!has.has(u.pref) && ((progress.get(u.code, 'recognize')?.reps ?? 0) > 0 || (progress.get(u.code, 'locate')?.reps ?? 0) > 0)) has.add(u.pref);
    return db.prefectures.filter((p) => has.has(p.code));
  }, [db, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const off = new Set(settings.randomOff);
  const fOff = new Set(settings.randomFormatsOff);
  const onCount = studied.filter((p) => !off.has(p.code)).length;
  const toggle = (code: string) => {
    if (off.has(code)) set({ randomOff: settings.randomOff.filter((c) => c !== code) });
    else if (onCount > 1) set({ randomOff: [...settings.randomOff, code] });
  };
  return (
    <div className="nr-menu" role="dialog" aria-label={t('randomSettings')}>
      <div className="nr-row">
        <span className="nr-label">{t('randomLayout')}</span>
        <span className="nr-seg" role="group" aria-label={t('randomLayout')}>
          <button className={combined ? 'on' : ''} aria-pressed={combined} title={t('randomCombinedHint')} onClick={() => set({ randomLayout: 'combined' })}>
            {t('randomCombined')}
          </button>
          <button className={combined ? '' : 'on'} aria-pressed={!combined} title={t('randomSeparateHint')} onClick={() => set({ randomLayout: 'separate' })}>
            {t('randomSeparate')}
          </button>
        </span>
      </div>
      <div className="nr-row">
        <span className="nr-label" title={t('randomPerPrefHint')}>
          {t('randomPerPrefLabel')}
        </span>
        <span className="nr-step" role="group" aria-label={t('randomPerPrefHint')}>
          <button onClick={() => set({ randomPerPref: clampPerPref(n - 1) })} disabled={n <= lo} aria-label={t('randomPerPrefLess')}>
            −
          </button>
          <span className="nr-n">{t('randomPerPref', { n })}</span>
          <button onClick={() => set({ randomPerPref: clampPerPref(n + 1) })} disabled={n >= hi} aria-label={t('randomPerPrefMore')}>
            +
          </button>
        </span>
      </div>
      <div className="nr-pool">
        <div className="nr-pool-head">
          <span className="nr-label">{t('randomFormats')}</span>
        </div>
        <div className="nr-prefs">
          {RANDOM_FORMATS.map((f) => {
            const on = !fOff.has(f);
            const last = on && fOff.size >= RANDOM_FORMATS.length - 1;
            return (
              <button key={f} className={on ? 'on' : ''} aria-pressed={on} disabled={last} title={last ? t('randomLastOn') : t(`randomFormatHint_${f}`)} onClick={() => set({ randomFormatsOff: on ? [...settings.randomFormatsOff, f] : settings.randomFormatsOff.filter((x) => x !== f) })}>
                {t(`randomFormat_${f}`)}
              </button>
            );
          })}
        </div>
      </div>
      <div className="nr-pool">
        <div className="nr-pool-head">
          <span className="nr-label">{t('randomPrefs')}</span>
          {settings.randomOff.some((c) => studied.some((p) => p.code === c)) && (
            <button className="nr-all" onClick={() => set({ randomOff: [] })}>
              {t('randomAllOn')}
            </button>
          )}
        </div>
        <p className="nr-note">{t('randomPrefsNote')}</p>
        <div className="nr-prefs">
          {studied.map((p) => {
            const on = !off.has(p.code);
            const last = on && onCount <= 1;
            return (
              <button key={p.code} className={on ? 'on' : ''} aria-pressed={on} disabled={last} title={last ? t('randomLastOn') : undefined} onClick={() => toggle(p.code)}>
                {ja ? p.name : p.en}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Nav({ route, back }: { route: Route; back: Route | null }) {
  const t = useT();
  const { db, settings } = useApp();
  // during a study session: the prefecture on screen, centered in the bar
  const ind = useStudyIndicator();
  const indPref = !ind ? null : ind.name ? (route.name === 'world' ? { name: ind.name, en: ind.name } : null) : route.name === 'study' ? db.pref(ind.pref) : null;
  // in world mode (also from Settings opened there) the progress tab stays in world mode
  const inWorld = settings.worldMode && (route.name === 'world' || back?.name === 'world');
  const items: [Route['name'], string, Route][] = [
    ['home', t('navHome'), { name: 'home' }],
    ['study', t('navStudy'), { name: 'study' }],
    ['stats', t('navStats'), inWorld ? { name: 'world', part: 'stats' } : { name: 'stats' }],
    ['settings', t('navSettings'), { name: 'settings' }],
  ];
  const active = route.name === 'pref' ? 'home' : route.name === 'travel' || route.name === 'social' || route.name === 'friend' ? 'stats' : route.name === 'world' ? route.part : route.name;
  return (
    <header className={`nav${back ? ' has-back' : ''}${indPref ? ' has-now' : ''}`}>
      <a className="brand" href="#/" onClick={(e) => (e.preventDefault(), navigate({ name: 'home' }))}>
        <span className="brand-mark">郷知</span>
        <span className="brand-roman">Kyōchi</span>
      </a>
      {indPref && (
        <div className="nav-now" aria-live="polite">
          <span className={`nav-now-pref${ind!.name ? ' world' : ''}`} lang={settings.lang}>{settings.lang === 'ja' ? indPref.name : indPref.en}</span>
          {ind!.random && <RandomControls menu={ind!.menu} />}
          {ind!.cap != null && (
            <span className="nav-now-cap" tabIndex={0} aria-describedby="nav-cap-tip">
              {Math.floor(ind!.cap * 100)}%
              <span className="nav-cap-tip" id="nav-cap-tip" role="tooltip">
                <strong>{t('dailyCapHead')}</strong>
                <span>{ind!.capNote ?? t('dailyCapTitle')}</span>
              </span>
            </span>
          )}
        </div>
      )}
      <nav>
        {/* Settings opened from another screen: a way back, always reachable however far down Settings is scrolled */}
        {back && (
          <button className="nav-back" onClick={() => (play('tap'), navigate(back))}>
            ← {t(back.name === 'study' || (back.name === 'world' && back.part === 'study') ? 'backToStudy' : back.name === 'stats' || back.name === 'world' ? 'backToStats' : back.name === 'pref' ? 'backToMap' : 'backToHome')}
          </button>
        )}
        {items.map(([k, label, r]) => (
          <a key={k} href={routeHash(r)} className={active === k ? 'active' : ''} onClick={(e) => (e.preventDefault(), play('tap'), navigate(r))}>
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}

/** On the main menu: a popup when a new version is available (desktop app) — what's new, update now or later.
 *  "Later" closes it (and the small banner on the other screens) until the next start. */
function UpdatePopup() {
  const u = useUpdates();
  const t = useT();
  const { settings } = useApp();
  useEffect(() => {
    if (u.dismissed || u.status !== 'available') return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && dismissUpdateBanner();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [u.dismissed, u.status]);
  // a failed verification keeps its own small notice
  if (!u.dismissed && u.status === 'error' && u.manual) return <UpdateBanner />;
  if (u.dismissed || !['available', 'downloading', 'installing'].includes(u.status)) return null;
  const busy = u.status !== 'available';
  const notes = notesFor(u.notes, settings.lang);
  return (
    <div className="upd-overlay" onPointerDown={(e) => !busy && e.target === e.currentTarget && dismissUpdateBanner()}>
      <div className="upd-dialog" role="dialog" aria-modal="true" aria-labelledby="upd-title">
        <div className="upd-badge" aria-hidden>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5" />
            <path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" />
          </svg>
        </div>
        <h2 id="upd-title">{t('updPopupTitle')}</h2>
        <p className="upd-ver">
          {u.current ? <span>{u.current}</span> : null}
          {u.current ? ' → ' : ''}
          <b>{u.version}</b>
        </p>
        {notes.length > 0 && (
          <>
            <div className="label-small">{t('updWhatsNew')}</div>
            <ul className="upd-notes">
              {notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </>
        )}
        {busy ? (
          <div className="upd-progress" role="status">
            <span>{u.status === 'installing' ? t('updInstalling') : t('updDownloading', { pct: u.progress != null ? Math.round(u.progress * 100) + '%' : '…' })}</span>
            <div className="upd-bar">
              <i style={{ width: `${Math.round((u.progress ?? 0.1) * 100)}%` }} />
            </div>
          </div>
        ) : (
          <div className="upd-actions">
            <button className="btn ghost" onClick={dismissUpdateBanner}>
              {t('updLater')}
            </button>
            <button className="btn primary" autoFocus onClick={() => void installUpdate()}>
              {t('updInstall')}
            </button>
          </div>
        )}
        {!busy && <p className="upd-keep muted small">{t('updKeepsProgress')}</p>}
      </div>
    </div>
  );
}

/** Friend feed, your own part: notice new milestones as you study (a moment after the progress settles). */
function SelfMilestones() {
  const { db, settings, progress } = useApp();
  const version = useProgressVersion();
  useEffect(() => {
    const id = window.setTimeout(() => {
      void import('../social/milestones').then(({ currentMilestones, updateSelfFeed }) => updateSelfFeed(currentMilestones(db, settings, progress)));
    }, 2500);
    return () => clearTimeout(id);
  }, [db, progress, version, settings.activePrefs, settings.categories, settings.includeNorthern, settings.includeTokyoIslands]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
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
