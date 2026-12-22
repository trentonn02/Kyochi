import { useEffect, useMemo, useRef, useState } from 'react';
import { navigate, useApp, useT, useProgressVersion } from '../app/context';
import { loadNationalTopo } from '../data/geometry';
import { JapanRelief, type Feature } from '../three/JapanRelief';
import { loadMountains, toHiragana } from '../geo/mountains';
import { lakePrefs } from '../geo/water';
import { PrefName } from '../components/PlaceName';
import { mix, resolveTheme } from '../theme/theme';
import { play } from '../sound/sound';
import { AppearanceControls } from '../components/AppearanceControls';
import { isTouch } from '../app/install';
import { ThemeDecor } from '../components/HomeDecor';
import { hasSea, themeStyle } from '../three/menuThemes';
import { metalTier, prefMastery, prefTiers, tierIndex, TIER_COLORS, type MetalTier } from '../srs/tiers';

/** the main menu appearance switches the 3D map takes */
const overlaysOf = (s: { menuOutlines: boolean; menuRivers: boolean; menuRiverOpacity: number }) => ({ outlines: s.menuOutlines, rivers: s.menuRivers, riverOpacity: s.menuRiverOpacity });

export function HomeView({ active = true }: { active?: boolean }) {
  const { db, settings, progress, facts } = useApp();
  const mt = settings.menuTheme;
  // night theme: every place lights up by its population (designated cities through their wards)
  const cityData = () => db.units.filter((u) => !u.children && u.kind !== 'unassigned' && !u.northern).map((u) => ({ lon: u.label[0], lat: u.label[1], pop: facts.order[u.code] ?? 0 }));
  const t = useT();
  const version = useProgressVersion();
  // mastery tier of every prefecture: tints the hovered one (or all of them, with "always show tiers")
  const tiers = useMemo(
    () => prefTiers(db, settings, progress),
    [db, progress, version, settings.categories, settings.includeNorthern, settings.includeTokyoIslands] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const tiersRef = useRef(tiers);
  tiersRef.current = tiers;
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
  // mountains & lakes mode: the map picks peaks/lakes instead of opening prefectures
  const [featureMode, setFeatureMode] = useState(false);
  const [feature, setFeature] = useState<Feature | null>(null);
  const [featureHover, setFeatureHover] = useState<{ f: Feature; x: number; y: number } | null>(null);
  const [peaksLoading, setPeaksLoading] = useState(false);
  const toggleFeatureMode = () => {
    const on = !featureMode;
    play('tap');
    setFeatureMode(on);
    setFeature(null);
    setFeatureHover(null);
    setHover(null);
    const r = reliefRef.current;
    r?.setFeatureMode(on);
    if (on && r) {
      setPeaksLoading(true);
      loadMountains()
        .then((m) => reliefRef.current?.setMountains(m))
        .catch((e) => console.error('Kyōchi: could not load mountains', e))
        .finally(() => setPeaksLoading(false));
    }
  };

  useEffect(() => {
    let relief: JapanRelief | null = null;
    let cancelled = false;
    setReady(false);
    setError(null);
    loadNationalTopo()
      .then((topo) => {
        if (cancelled) return;
        relief = new JapanRelief(hostRef.current!, topo, {
          exaggeration: settingsRef.current.terrainExaggeration,
          thickness: settingsRef.current.islandThickness,
          lush: settingsRef.current.menuTheme === 'lush',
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
          onFeatureHover: (f, c) => setFeatureHover(f && c ? { f, x: c.x, y: c.y } : null),
          onFeatureSelect: (f) => {
            if (f) play('select');
            setFeature(f);
          },
        });
        reliefRef.current = relief;
        relief.setTheme(themeStyle(settingsRef.current.menuTheme));
        relief.setCityData(cityData());
        relief.setTiers(shownTiers(tiersRef.current, settingsRef.current), settingsRef.current.menuTiers);
        relief.setOverlays(overlaysOf(settingsRef.current));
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
      if (reliefRef.current === relief) reliefRef.current = null;
      setFeatureMode(false);
      setFeature(null);
      setFeatureHover(null);
    };
    // only the animation mode needs a rebuild; relief, Lush Menu and colors are applied live below
  }, [settings.animations]); // eslint-disable-line react-hooks/exhaustive-deps
  // live relief changes (debounced while a slider is being dragged)
  useEffect(() => {
    const id = window.setTimeout(() => reliefRef.current?.setRelief(settings.terrainExaggeration, settings.islandThickness), 60);
    return () => clearTimeout(id);
  }, [settings.terrainExaggeration, settings.islandThickness]);
  useEffect(() => {
    reliefRef.current?.setLush(settings.menuTheme === 'lush');
    reliefRef.current?.setTheme(themeStyle(settings.menuTheme));
  }, [settings.menuTheme]);
  // main-menu colors (debounced: color pickers fire continuously while dragging)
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
    if (!active) {
      r?.setActive(false);
      return;
    }
    setLeaving(false);
    setHover(null);
    if (!r) return;
    r.setSelected(null);
    r.setActive(true);
    r.resetView();
  }, [active]);
  useEffect(() => {
    reliefRef.current?.setTiers(shownTiers(tiers, settings), settings.menuTiers);
  }, [tiers, settings.menuTiers, settings.menuTiersHover]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reliefRef.current?.setOverlays(overlaysOf(settings));
  }, [settings.menuOutlines, settings.menuRivers, settings.menuRiverOpacity]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reliefRef.current?.setLook(look);
  }, [look.hover, look.border]); // eslint-disable-line react-hooks/exhaustive-deps

  const hp = hover ? db.pref(hover.pref) : null;
  const region = hp ? db.regionOfPref(hp.code) : null;
  const prefUnits = hp ? db.units.filter((u) => u.pref === hp.code && u.kind !== 'unassigned' && !u.northern && u.kind !== 'designated-city') : [];
  // same figure as the study screen's prefecture boxes (and so the same tier)
  const mastery = hp ? prefMastery(db, settings, progress, hp.code) : 0;
  const hoverTier = metalTier(mastery);

  return (
    <div className={`home ${leaving ? 'leaving' : ''} theme-${mt}${hasSea(mt) ? ' sea' : ''}${mt !== 'paper' && mt !== 'lush' ? ' decor' : ''}`}>
      {/* mountains & lakes mode: bottom-left corner (its info card opens just above it) */}
      <button className={`feature-toggle ${featureMode ? 'on' : ''}`} onClick={toggleFeatureMode} aria-pressed={featureMode} title={t('featureMode')} aria-label={t('featureMode')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
            <path d="M2 20 9 7l4 6 2-3 7 10Z" />
            <path d="m7.2 10.3 1.8 1.2 1.7-1.3" />
          </svg>
        </button>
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
      </div>
      <ThemeDecor theme={mt} />
      <div className="relief-host" ref={hostRef} />
      {!ready && !error && <div className="relief-loading">{t('loadingTerrain')}</div>}
      {error && <div className="relief-loading error">WebGL: {error}</div>}
      {ready && <div className="relief-help">{featureMode ? (peaksLoading ? t('loading') : t('featureModeHint')) : isTouch() ? t('touchHint') : t('homeDrag')}</div>}
      {featureMode && featureHover && !(feature && sameFeatureRef(feature, featureHover.f)) && (
        <div className="tooltip feature-tip" style={{ left: featureHover.x + 14, top: featureHover.y + 12 }}>
          <b>{featureHover.f.kind === 'mountain' ? featureHover.f.mountain.name : featureHover.f.lake.name}</b>
          {featureHover.f.kind === 'mountain' && <span> · {fmtM(featureHover.f.mountain.elevation)}</span>}
        </div>
      )}
      {featureMode && feature && (
        <FeatureCard
          f={feature}
          onClose={() => {
            setFeature(null);
            reliefRef.current?.selectFeature(null);
          }}
        />
      )}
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
              <span style={{ width: `${Math.round(mastery * 100)}%`, ...(hoverTier ? { background: TIER_COLORS[hoverTier] } : {}) }} />
            </div>
          )}
        </div>
      )}
      <PrefIndex />
    </div>
  );
}

const tierIndices = (tiers: Record<string, MetalTier>): Record<string, number> => Object.fromEntries(Object.entries(tiers).map(([c, t]) => [c, tierIndex(t)]));
/** the tiers the 3D map may show: all of them (always / on hover), or none when both options are off */
const shownTiers = (tiers: Record<string, MetalTier>, s: { menuTiers: boolean; menuTiersHover: boolean }) => (s.menuTiers || s.menuTiersHover ? tierIndices(tiers) : {});

const sameFeatureRef =(a: Feature, b: Feature) => a.kind === b.kind && a.index === b.index;
const fmtM = (m: number) => `${m.toLocaleString(undefined, { maximumFractionDigits: 1 })} m`;

/** Details of a clicked mountain or lake (mountains & lakes mode). */
function FeatureCard({ f, onClose }: { f: Feature; onClose: () => void }) {
  const { db, settings } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const prefName = (c: string) => {
    const p = db.pref(c);
    return p ? (ja ? p.name : p.en) : '';
  };
  let body: React.ReactNode;
  if (f.kind === 'mountain') {
    const m = f.mountain;
    const u = m.muni ? db.unit(m.muni) : null;
    body = (
      <>
        <div className="label-small">{t('featureMountain')}</div>
        <h2 className="fc-name">{m.name}</h2>
        <div className="fc-reading">{toHiragana(m.name)}</div>
        <dl className="fc-facts">
          <dt>{t('featureElevation')}</dt>
          <dd>{fmtM(m.elevation)}</dd>
          <dt>{t('featureWhere')}</dt>
          <dd>{u ? `${prefName(u.pref)} ${ja ? u.fullName : u.en ?? u.fullName}` : '—'}</dd>
          <dt>{t('featureCoords')}</dt>
          <dd>
            {m.lat.toFixed(3)}°N {m.lon.toFixed(3)}°E
          </dd>
        </dl>
        <p className="fc-note muted small">{t('featureMountainNote', { y: m.year || '—' })}</p>
      </>
    );
  } else {
    const l = f.lake;
    const prefs = lakePrefs(l);
    body = (
      <>
        <div className="label-small">{t('featureLake')}</div>
        <h2 className="fc-name">{l.name}</h2>
        <dl className="fc-facts">
          <dt>{t('featureArea')}</dt>
          <dd>{l.areaKm2 >= 10 ? Math.round(l.areaKm2).toLocaleString() : l.areaKm2.toFixed(2)} km²</dd>
          {l.depth != null && (
            <>
              <dt>{t('featureDepth')}</dt>
              <dd>{fmtM(l.depth)}</dd>
            </>
          )}
          {l.elevation != null && (
            <>
              <dt>{t('featureSurface')}</dt>
              <dd>{fmtM(l.elevation)}</dd>
            </>
          )}
          <dt>{t('featureWhere')}</dt>
          <dd>{prefs.map(prefName).filter(Boolean).join('・') || '—'}</dd>
        </dl>
        <p className="fc-note muted small">{t('featureLakeNote')}</p>
      </>
    );
  }
  return (
    <aside className="feature-card" role="dialog" aria-label={f.kind === 'mountain' ? f.mountain.name : f.lake.name}>
      <button className="mini fc-close" onClick={onClose} aria-label="×">
        ×
      </button>
      {body}
    </aside>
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
