import { useEffect, useRef, useState } from 'react';
import { navigate, useApp, useT, useProgressVersion } from '../app/context';
import { loadNationalTopo } from '../data/geometry';
import { JapanRelief } from '../three/JapanRelief';
import { PrefName } from '../components/PlaceName';
import { mix, resolveTheme } from '../theme/theme';
import { play } from '../sound/sound';
import { AppearanceControls } from '../components/AppearanceControls';
import { isTouch } from '../app/install';

export function HomeView({ active = true }: { active?: boolean }) {
  const { db, settings, progress } = useApp();
  const t = useT();
  useProgressVersion();
  const hostRef = useRef<HTMLDivElement>(null);
  const reliefRef = useRef<JapanRelief | null>(null);
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<{ pref: string; x: number; y: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const theme = resolveTheme(settings.theme);
  const look = { hover: theme.colors.accent, border: mix(theme.colors.text, theme.colors.background, 0.3), dark: theme.dark };
  const lookRef = useRef(look);
  lookRef.current = look;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [panel, setPanel] = useState(false);

  useEffect(() => {
    let relief: JapanRelief | null = null;
    let cancelled = false;
    loadNationalTopo()
      .then((topo) => {
        if (cancelled) return;
        relief = new JapanRelief(hostRef.current!, topo, {
          exaggeration: settingsRef.current.terrainExaggeration,
          thickness: settingsRef.current.islandThickness,
          lush: settingsRef.current.lushMenu,
          animations: settings.animations,
          look: lookRef.current,
          colors: settingsRef.current.menuLook,
          onHover: (pref, c) => setHover(pref && c ? { pref, x: c.x, y: c.y } : null),
          onSelect: (pref) => {
            setHover(null);
            setLeaving(true);
            play('select');
            relief!.setSelected(pref);
            relief!.flyTo(pref, () => navigate({ name: 'pref', code: pref }));
          },
          onReady: () => setReady(true),
        });
        reliefRef.current = relief;
        // rebuilt while hidden (e.g. the animation setting changed elsewhere): start paused
        return relief.init().then(() => {
          if (!wasActive.current) relief?.setActive(false);
        });
      })
      .catch((e) => {
        console.error(e);
        setError(String(e?.message ?? e));
      });
    return () => {
      cancelled = true;
      relief?.dispose();
    };
    // only the animation mode needs a rebuild; relief, Lush Menu and colours are applied live below
  }, [settings.animations]); // eslint-disable-line react-hooks/exhaustive-deps
  // live relief changes (debounced while a slider is being dragged)
  useEffect(() => {
    const id = window.setTimeout(() => reliefRef.current?.setRelief(settings.terrainExaggeration, settings.islandThickness), 60);
    return () => clearTimeout(id);
  }, [settings.terrainExaggeration, settings.islandThickness]);
  useEffect(() => {
    reliefRef.current?.setLush(settings.lushMenu);
  }, [settings.lushMenu]);
  // main-menu colours (debounced: colour pickers fire continuously while dragging)
  useEffect(() => {
    const id = window.setTimeout(() => reliefRef.current?.setColors(settings.menuLook), 50);
    return () => clearTimeout(id);
  }, [settings.menuLook]);
  // The menu stays mounted while other screens are open (no rebuild/loading when coming back):
  // pause rendering while hidden; on return, clear the selection and glide back out to the overview.
  const wasActive = useRef(active);
  useEffect(() => {
    const r = reliefRef.current;
    if (active === wasActive.current) return;
    wasActive.current = active;
    if (!r) return;
    if (!active) {
      r.setActive(false);
      return;
    }
    setLeaving(false);
    setHover(null);
    r.setSelected(null);
    r.setActive(true);
    r.resetView();
  }, [active]);
  useEffect(() => {
    reliefRef.current?.setLook(look);
  }, [look.hover, look.border]); // eslint-disable-line react-hooks/exhaustive-deps

  const hp = hover ? db.pref(hover.pref) : null;
  const region = hp ? db.regionOfPref(hp.code) : null;
  const prefUnits = hp ? db.units.filter((u) => u.pref === hp.code && u.kind !== 'unassigned' && !u.northern && u.kind !== 'designated-city') : [];
  const mastery = hp && prefUnits.length ? prefUnits.reduce((s, u) => s + progress.level(u.code), 0) / (prefUnits.length * 5) : 0;

  return (
    <div className={`home ${leaving ? 'leaving' : ''} ${settings.lushMenu ? 'lush' : ''}`}>
      <div className="appearance-pop">
        <button className={`pref-index-toggle appearance-toggle ${panel ? 'open' : ''}`} onClick={() => setPanel(!panel)} aria-expanded={panel}>
          {t('appearance')} <span>{panel ? '−' : '+'}</span>
        </button>
        {panel && (
          <div className="appearance-panel">
            <AppearanceControls compact />
          </div>
        )}
      </div>
      <div className="home-intro">
        <h1 className="home-title">
          <span className="ja">郷知</span>
          <span className="en">{settings.lang === 'ja' ? '日本の市区町村を覚える地図帳' : 'An atlas of Japan’s municipalities'}</span>
        </h1>
        <p className="home-hint">{t('homeHint')}</p>
      </div>
      <div className="relief-host" ref={hostRef} />
      {!ready && !error && <div className="relief-loading">{t('loadingTerrain')}</div>}
      {error && <div className="relief-loading error">WebGL: {error}</div>}
      {ready && <div className="relief-help">{isTouch() ? t('touchHint') : t('homeDrag')}</div>}
      {hp && hover && (
        <div className="tooltip pref-tooltip" style={{ left: hover.x + 16, top: hover.y + 14 }}>
          <div className="tt-name">
            <PrefName pref={hp} />
          </div>
          <div className="tt-en">{hp.en} Prefecture{hp.type === '道' ? '' : ''}</div>
          <div className="tt-meta">
            {settings.lang === 'ja' ? `${region!.name}地方` : `${region!.en} region`} · {t('unitsCount', { n: prefUnits.length })}
          </div>
          {mastery > 0 && (
            <div className="tt-bar">
              <span style={{ width: `${Math.round(mastery * 100)}%` }} />
            </div>
          )}
        </div>
      )}
      <PrefIndex />
    </div>
  );
}

/** Compact list of all prefectures by region (keyboard-accessible alternative to the 3D map). */
function PrefIndex() {
  const { db, settings } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
    <button className={`pref-index-toggle ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
      {settings.lang === 'ja' ? '都道府県一覧' : 'All prefectures'} <span>{open ? '−' : '+'}</span>
    </button>
    {open && (
    <aside className="pref-index">
      {db.regions.map((r) => (
        <div key={r.id} className="pref-index-region">
          <div className="pref-index-head">{settings.lang === 'ja' ? r.name : r.en}</div>
          <div className="pref-index-list">
            {r.prefs.map((c) => {
              const p = db.pref(c)!;
              return (
                <a key={c} href={`#/pref/${c}`} onClick={(e) => (e.preventDefault(), navigate({ name: 'pref', code: c }))}>
                  {settings.lang === 'ja' ? p.name.replace(/[都府県]$/, '') : p.en}
                </a>
              );
            })}
          </div>
        </div>
      ))}
    </aside>
    )}
    </>
  );
}
