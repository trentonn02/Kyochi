// Travel Log (旅行記録): a personal map of the places the user has lived in, stayed at, explored or passed
// through, with a journal note per place. Opened from a small button on the Progress page (#/travel); its data
// is independent of learning.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SharedTravel } from '../social/profile';
import { navigate, useApp, useT } from '../app/context';
import type { Scope, Unit } from '../data/types';
import { loadNational, loadPrefsGeometry, type UnitGeometry } from '../data/geometry';
import { CanvasMap } from '../components/CanvasMap';
import { AtlasMap } from '../components/AtlasMap';
import { ScopePicker } from '../components/ScopePicker';
import { EnName, PlaceName } from '../components/PlaceName';
import { PlaceNotes } from '../components/PlaceNotes';
import { kindLabel } from '../components/labels';
import { UnitTooltip } from './PrefectureView';
import { play } from '../sound/sound';
import type { GeoProjection } from 'd3-geo';
import { loadRail, railIn } from '../travel/rail';
import { highwaysIn, loadHighways } from '../travel/highways';
import { HighwaySvg, RailSvg, highwayCanvasDrawer, railCanvasDrawer } from '../travel/RailLayer';
import {
  DEFAULT_TRAVEL_COLORS,
  NOTE_KEY,
  TRAVEL_STATUSES,
  TRAVEL_SWATCHES,
  countedMunicipalities,
  luminance,
  summarizeTravel,
  withoutPassed,
  topPrefs,
  trackableUnits,
  useTravel,
  type TravelColors,
  type TravelStatus,
} from '../travel/travel';

const EXCLUDED_FILL = '#ece8df';
const SCOPE_KEY = 'kyouchi.travelScope';
type Mode = 'select' | 'erase' | TravelStatus;

function readScope(): Scope {
  try {
    const s = JSON.parse(localStorage.getItem(SCOPE_KEY) ?? 'null');
    if (s && (s.type === 'japan' || (s.type === 'region' && s.id) || (s.type === 'pref' && s.code))) return s;
  } catch {
    /* ignore */
  }
  return { type: 'japan' };
}

const kataToHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const norm = (s: string) => kataToHira(s.normalize('NFKC').toLowerCase()).replace(/[\s\-ー’'ōūāīē]/g, (c) => ({ ō: 'o', ū: 'u', ā: 'a', ī: 'i', ē: 'e' } as Record<string, string>)[c] ?? '');

/** someone else's shared travel log, shown read-only (Social) */
export interface SharedTravelView {
  travel: SharedTravel;
  /** replaces the way back (their name, back to Social, their progress) */
  header: ReactNode;
}

export function TravelLogView({ active = true, shared }: { active?: boolean; shared?: SharedTravelView }) {
  const { db, settings, setSettings } = useApp();
  const t = useT();
  const own = useTravel();
  const travel = shared ? shared.travel : own.travel;
  const version = shared ? 0 : own.version;
  const rail = useOverlayData(settings.travelRail, loadRail);
  const highways = useOverlayData(settings.travelHighways, loadHighways);
  const toggle = (k: 'travelRail' | 'travelHighways' | 'travelOutlines' | 'travelNames') => {
    play('tap');
    setSettings({ ...settings, [k]: !settings[k] });
  };
  const ja = settings.lang === 'ja';
  // a shared travel log keeps its owner's colors
  const colors: TravelColors = shared ? { ...DEFAULT_TRAVEL_COLORS, ...(shared.travel.share.colors ?? {}) } : settings.travelColors;

  const [scope, setScopeState] = useState<Scope>(readScope);
  const setScope = (s: Scope) => {
    setScopeState(s);
    setFly(null); // a zoom target belongs to the map it was made for
    // the scope <select> would otherwise keep the keyboard: arrow keys then flip prefectures and the
    // travel shortcuts (B, 1–4, 0, Esc) are ignored until something else is clicked
    setTimeout(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a && a.tagName === 'SELECT' && a.closest('.travel-bar')) a.blur();
    }, 0);
    try {
      localStorage.setItem(SCOPE_KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  };
  const [national, setNational] = useState<UnitGeometry | null>(null);
  /** detailed geometry, tagged with the prefectures it was loaded for (never draw one scope's map with another's data) */
  const [detailFor, setDetail] = useState<{ key: string; g: UnitGeometry } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const [mode, setMode] = useState<Mode>('select');
  const [shown, setShown] = useState<Record<TravelStatus, boolean>>({ lived: true, stayed: true, walked: true, passed: true });
  const [pulse, setPulse] = useState(0);
  const [drawer, setDrawer] = useState(false);
  /** a place to zoom to (search, previous/next) — clicks on the map don't move it */
  const [fly, setFly] = useState<{ code: string; key: string } | null>(null);

  useEffect(() => {
    loadNational(db).then(setNational);
  }, [db]);
  const prefCodes = useMemo(() => db.prefsOfScope(scope), [db, scope]);
  const prefSet = useMemo(() => new Set(prefCodes), [prefCodes]);
  const scopeKey = prefCodes.join();
  useEffect(() => {
    if (scope.type === 'japan') return;
    let alive = true;
    loadPrefsGeometry(db, prefCodes).then((g) => alive && setDetail({ key: prefCodes.join(), g }));
    return () => {
      alive = false;
    };
  }, [db, scope, prefCodes]);
  const detail = detailFor && detailFor.key === scopeKey ? detailFor.g : null;

  // railway / expressway overlays: what lies around the prefectures on screen (SVG), or everything (canvas)
  const areaBox = useMemo<[number, number, number, number] | null>(() => {
    if (scope.type === 'japan') return null;
    let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of prefCodes) {
      const f = db.pref(c)!.fullBbox;
      b = [Math.min(b[0], f[0]), Math.min(b[1], f[1]), Math.max(b[2], f[2]), Math.max(b[3], f[3])];
    }
    return [b[0] - 0.3, b[1] - 0.3, b[2] + 0.3, b[3] + 0.3];
  }, [scope.type, prefCodes, db]);
  const railHere = useMemo(() => (rail && areaBox ? railIn(rail, areaBox) : null), [rail, areaBox]);
  const highwaysHere = useMemo(() => (highways && areaBox ? highwaysIn(highways, areaBox) : null), [highways, areaBox]);
  const atlasOverlay = useMemo(
    () =>
      railHere || highwaysHere
        ? (proj: GeoProjection, k: number) => (
            <>
              {highwaysHere && <HighwaySvg proj={proj} k={k} lines={highwaysHere.lines} joints={highwaysHere.joints} />}
              {railHere && <RailSvg proj={proj} k={k} lines={railHere.lines} stations={railHere.stations} />}
            </>
          )
        : undefined,
    [railHere, highwaysHere]
  );
  const canvasOverlay = useMemo(() => {
    const draws = [highways && highwayCanvasDrawer(highways), rail && railCanvasDrawer(rail)].filter(Boolean) as ((ctx: CanvasRenderingContext2D, proj: GeoProjection, k: number) => void)[];
    return draws.length ? (ctx: CanvasRenderingContext2D, proj: GeoProjection, k: number) => draws.forEach((d) => d(ctx, proj, k)) : undefined;
  }, [rail, highways]);
  const overlayLoading = (settings.travelRail && !rail) || (settings.travelHighways && !highways);
  const credits = [settings.travelRail && t('railCredit'), settings.travelHighways && t('highwayCredit')].filter(Boolean).join(' / ');

  // the map's normal land color (the canvas can't use CSS variables)
  const baseFill = useMemo(
    () => getComputedStyle(document.documentElement).getPropertyValue('--map-tone-0').trim() || '#faf7ef',
    [settings.theme] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const trackable = useMemo(() => trackableUnits(db, settings.includeNorthern), [db, settings.includeNorthern]);
  const trackSet = useMemo(() => new Set(trackable.map((u) => u.code)), [trackable]);

  const colorOf = useCallback(
    (code: string): string | null => {
      const s = travel.get(code);
      return s && shown[s] ? colors[s] : null;
    },
    [travel, shown, colors, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const canvasFill = useCallback((code: string) => (trackSet.has(code) ? colorOf(code) ?? colors.none ?? baseFill : EXCLUDED_FILL), [trackSet, colorOf, colors.none, baseFill]);
  const atlasFill = useCallback((code: string) => (trackSet.has(code) ? colorOf(code) ?? colors.none ?? undefined : EXCLUDED_FILL), [trackSet, colorOf, colors.none]);
  const resolve = useCallback((code: string) => (trackSet.has(code) ? code : null), [trackSet]);
  const labelFor = useCallback(
    (c: string) => {
      const u = db.unit(c);
      if (!u || !trackSet.has(c)) return null;
      const name = ja ? u.name : u.en ?? u.name;
      return { text: travel.noted.has(c) ? '✎ ' + name : name, lon: u.label[0], lat: u.label[1] };
    },
    [db, trackSet, ja, travel, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // places with notes: a dot on the national map
  const markers = useMemo(
    () => [...travel.noted].map((c) => db.unit(c)).filter((u): u is Unit => !!u && trackSet.has(u.code)).map((u) => u.label),
    [travel, db, trackSet, version] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // everything recorded (status or note) within the current scope, in code order (≈ north → south)
  const recorded = useMemo(
    () => trackable.filter((u) => prefSet.has(u.pref) && (travel.status.has(u.code) || travel.noted.has(u.code))).map((u) => u.code).sort(),
    [trackable, prefSet, travel, version] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const setStatus = useCallback(
    (code: string, s: TravelStatus | null) => {
      if (shared || own.travel.get(code) === s) return;
      void own.travel.set(code, s);
      play('tap');
      setPulse((p) => p + 1);
    },
    [own.travel, shared]
  );
  const select = useCallback((code: string | null) => {
    setSelected(code);
    if (code) setDrawer(true);
  }, []);

  // paintbrush: pick a color (status), then every municipality clicked gets it
  const [brush, setBrush] = useState<Exclude<Mode, 'select'>>('lived');
  const toggleBrush = () => {
    play('tap');
    setMode(mode === 'select' ? brush : 'select');
  };
  const pickBrush = (b: Exclude<Mode, 'select'>) => {
    play('tap');
    setBrush(b);
    setMode(b);
  };
  const onMapSelect = (code: string | null) => {
    if (mode !== 'select') {
      // painting: the sea does nothing, a municipality takes the brush color
      if (!code) return;
      if (mode === 'erase') setStatus(code, null);
      else setStatus(code, mode);
      setSelected(code);
      return;
    }
    if (!code) return select(null);
    play('select');
    select(code);
  };

  /** jump to a place found by search: zoom to its prefecture unless it is already on the map */
  const goTo = (code: string) => {
    const u = db.unit(code);
    if (!u) return;
    if (scope.type === 'japan' || !prefSet.has(u.pref)) setScope({ type: 'pref', code: u.pref });
    play('select');
    select(code);
    setFly({ code, key: code + Date.now() });
  };
  const step = (d: 1 | -1) => {
    if (!recorded.length) return;
    const i = selected ? recorded.indexOf(selected) : -1;
    const next = i < 0 ? (d > 0 ? 0 : recorded.length - 1) : (i + d + recorded.length) % recorded.length;
    play('select');
    select(recorded[next]);
    setFly({ code: recorded[next], key: recorded[next] + Date.now() });
  };
  const flyUnit = fly ? db.unit(fly.code) : null;
  const focus = flyUnit && prefSet.has(flyUnit.pref)
    ? { codes: [flyUnit.code, ...flyUnit.neighbors.filter((n) => db.unit(n)?.pref === flyUnit.pref)], key: fly!.key, maxZoom: 12 }
    : undefined;

  // keyboard: 1–4 status, 0 clear, ←/→ previous/next record, Esc deselect
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (shared) {
        // read-only: only moving between places
        if (e.key === 'Escape') select(null);
        else if (e.key === 'ArrowRight') step(1);
        else if (e.key === 'ArrowLeft') step(-1);
        return;
      }
      if (e.key === 'b' || e.key === 'B') return void toggleBrush();
      if (e.key === 'Escape') return void (mode !== 'select' ? setMode('select') : select(null));
      if (e.key === 'ArrowRight') return void step(1);
      if (e.key === 'ArrowLeft') return void step(-1);
      // with the brush: the keys choose its color
      if (mode !== 'select') {
        if (/^[1-4]$/.test(e.key)) pickBrush(TRAVEL_STATUSES[Number(e.key) - 1]);
        else if (e.key === '0') pickBrush('erase');
        return;
      }
      if (!selected) return;
      if (/^[1-4]$/.test(e.key)) setStatus(selected, TRAVEL_STATUSES[Number(e.key) - 1]);
      else if (e.key === '0') setStatus(selected, null);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  // statistics for the current scope
  const munis = useMemo(() => countedMunicipalities(db, settings.includeNorthern, scope.type === 'japan' ? undefined : prefSet), [db, settings.includeNorthern, scope, prefSet]);
  // every status (for the per-status counts) and without "passed through" (for the most-visited ranking, and for the
  // visited share and prefecture count unless the user includes passed-through places)
  const all = useMemo(() => summarizeTravel(db, munis, (c) => travel.get(c)), [db, munis, travel, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const strong = useMemo(() => summarizeTravel(db, munis, withoutPassed((c) => travel.get(c))), [db, munis, travel, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const includePassed = !!settings.travelIncludePassed;
  const summary = includePassed ? all.summary : strong.summary;
  const top = useMemo(() => topPrefs(strong.prefs, 5), [strong]);

  const su = selected ? db.unit(selected) : null;
  const hu = hover ? db.unit(hover.code) : null;
  const prefName = (c: string) => (ja ? db.pref(c)!.name : db.pref(c)!.en);
  const scopeName = scope.type === 'pref' ? prefName(scope.code) : scope.type === 'region' ? (ja ? db.region(scope.id)!.name : db.region(scope.id)!.en) : ja ? '全国' : 'All of Japan';
  const pct = summary.total ? Math.round((summary.visited / summary.total) * 100) : 0;

  return (
    <div className={'travel-view enter' + (shared ? ' shared' : '')}>
      {shared && <div className="stats-top">{shared.header}</div>}
      <div className="travel-bar">
        {!shared && (
          <button className="back-link travel-back" onClick={() => (play('tap'), navigate({ name: 'stats' }))}>
            ← {t('backToStats')}
          </button>
        )}
        <ScopePicker scope={scope} onChange={(s) => setScope(s)} />
        <TravelSearch units={trackable} onPick={goTo} />
        {!shared && (
        <div className={'travel-brush' + (mode !== 'select' ? ' on' : '')}>
          <button className="brush-btn" aria-pressed={mode !== 'select'} onClick={() => toggleBrush()} title={`${t('travelBrush')} (B)`}>
            <BrushIcon />
            <span>{t('travelBrush')}</span>
          </button>
          {mode !== 'select' && (
            <div className="brush-colors" role="radiogroup" aria-label={t('travelBrush')} title={t('travelBrushHint')}>
              {TRAVEL_STATUSES.map((s, i) => (
                <button key={s} role="radio" aria-checked={mode === s} className={mode === s ? 'on' : ''} style={{ '--sc': colors[s] } as React.CSSProperties} onClick={() => pickBrush(s)} title={`${t(`travel_${s}`)} (${i + 1})`}>
                  <i />
                  <span>{t(`travel_${s}`).replace(/ことある$/, '')}</span>
                </button>
              ))}
              <button role="radio" aria-checked={mode === 'erase'} className={'erase' + (mode === 'erase' ? ' on' : '')} onClick={() => pickBrush('erase')} title={`${t('travelEraseMode')} (0)`}>
                <EraserIcon />
                <span>{t('travelEraseMode')}</span>
              </button>
            </div>
          )}
        </div>
        )}
        <div className="layer-btns" role="group" aria-label={t('layers')}>
          <button className={'rail-btn' + (settings.travelOutlines ? ' on' : '')} aria-pressed={settings.travelOutlines} onClick={() => toggle('travelOutlines')} title={t('outlineToggleHint')}>
            <OutlineIcon />
            <span>{t('outlineToggle')}</span>
          </button>
          <button className={'rail-btn' + (settings.travelNames ? ' on' : '')} aria-pressed={settings.travelNames} onClick={() => toggle('travelNames')} title={t('namesToggleHint')}>
            <NamesIcon />
            <span>{t('namesToggle')}</span>
          </button>
          <button className={'rail-btn' + (settings.travelRail ? ' on' : '')} aria-pressed={settings.travelRail} onClick={() => toggle('travelRail')} title={t('railToggle')}>
            <TrainIcon />
            <span>{t('railToggle')}</span>
          </button>
          <button className={'rail-btn' + (settings.travelHighways ? ' on' : '')} aria-pressed={settings.travelHighways} onClick={() => toggle('travelHighways')} title={t('highwayToggle')}>
            <RoadIcon />
            <span>{t('highwayToggle')}</span>
          </button>
        </div>
        {!shared && <TravelColorsButton />}
      </div>

      <div className="travel-main">
        <section className="travel-map-wrap">
          <div className={'stats-map travel-map' + (mode !== 'select' ? ' painting' : '') + (settings.travelOutlines ? '' : ' no-outlines')}>
            {scope.type === 'japan' ? (
              national ? (
                <CanvasMap units={national.units} prefs={national.prefs} fill={canvasFill} resolve={resolve} selected={selected} version={version} markers={markers} overlay={canvasOverlay} unitOutlines={settings.travelOutlines} labelFor={settings.travelNames ? labelFor : undefined}
                  onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)} onSelect={onMapSelect} />
              ) : <div className="map-loading">{t('loading')}</div>
            ) : detail ? (
              <AtlasMap key={scopeKey} geometry={detail} prefCodes={prefCodes} fill={atlasFill} resolve={resolve}
                highlights={selected ? [{ code: selected, kind: 'selected' }] : []}
                onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)} onSelect={onMapSelect}
                labels={settings.travelNames ? settings.mapLabels : 'none'} labelFor={labelFor} showWardBoundaries className="theme-borders" noSatellite
                focus={focus} overlay={atlasOverlay} />
            ) : <div className="map-loading">{t('loading')}</div>}
            <div className="travel-legend" role="group" aria-label={t('travelShow')}>
              {TRAVEL_STATUSES.map((s) => (
                <button key={s} className={shown[s] ? 'on' : ''} aria-pressed={shown[s]} title={t('travelShow')} onClick={() => setShown({ ...shown, [s]: !shown[s] })}>
                  <i style={{ background: colors[s] }} />
                  {t(`travel_${s}`)}
                  <span className="tl-n">{summary.byStatus[s]}</span>
                </button>
              ))}
              <span className="tl-none">
                <i style={{ background: colors.none ?? baseFill }} />
                {t('travel_none')}
              </span>
              {settings.travelRail && (
                <>
                  <span className="tl-rail">
                    <b className="shinkansen" />
                    {t('railShinkansen')}
                  </span>
                  <span className="tl-rail">
                    <b />
                    {t('railOther')}
                  </span>
                </>
              )}
              {settings.travelHighways && (
                <span className="tl-rail">
                  <b className="highway" />
                  {t('highwayToggle')}
                </span>
              )}
            </div>
            {(settings.travelRail || settings.travelHighways) && <div className="rail-credit">{overlayLoading ? t('loading') : credits}</div>}
          </div>
          {hu && hover && (
            <div className="tooltip-wrap">
              <UnitTooltip unit={hu} x={hover.x} y={hover.y}>
                <StatusChip s={travel.get(hu.code)} colors={colors} />
                {travel.noted.has(hu.code) && <div className="tip-next">✎ {t('travelHasNote')}</div>}
              </UnitTooltip>
            </div>
          )}
        </section>

        <aside className={'travel-side' + (drawer ? ' open' : '')} aria-label={t('travelPanel')}>
          <button className="travel-drawer-handle" onClick={() => setDrawer(!drawer)} aria-expanded={drawer}>
            <span>{su ? (ja ? su.fullName : su.en ?? su.fullName) : t('travelPanel')}</span>
            <span aria-hidden>{drawer ? '▾' : '▴'}</span>
          </button>
          <div className="travel-side-body">
            {su ? (
              <PlaceCard
                key={su.code}
                unit={su}
                status={travel.get(su.code)}
                pulse={pulse}
                onStatus={(s) => setStatus(su.code, s)}
                onClose={() => select(null)}
                onStep={step}
                index={recorded.indexOf(su.code)}
                count={recorded.length}
                readOnly={!!shared}
                colors={colors}
              />
            ) : (
              <div className="travel-empty">
                <p>{shared ? t('travelPickShared') : t('travelPick')}</p>
                {!shared && <p className="muted small">{t('travelKeys')}</p>}
                {recorded.length > 0 && (
                  <div className="travel-step">
                    <button className="btn ghost small" onClick={() => step(-1)} aria-label={t('travelPrev')} title={t('travelPrev')}>‹</button>
                    <span className="muted small">{recorded.length}</span>
                    <button className="btn ghost small" onClick={() => step(1)} aria-label={t('travelNext')} title={t('travelNext')}>›</button>
                  </div>
                )}
              </div>
            )}

            <section className="travel-stats">
              <div className="label-small">{scopeName}</div>
              <div className="kpis">
                <div className="kpi big">
                  <div className="kpi-n">
                    {pct === 0 && summary.visited > 0 ? '<1' : pct}%
                  </div>
                  <div className="kpi-l">
                    {t('travelVisited')} · {summary.visited.toLocaleString()} / {summary.total.toLocaleString()}
                  </div>
                  <label className="travel-passed-opt">
                    <input type="checkbox" checked={includePassed} onChange={(e) => setSettings({ ...settings, travelIncludePassed: e.target.checked })} />
                    {t('travelIncludePassed')}
                  </label>
                </div>
              </div>
              <div className="level-bar travel-bar-chart" role="img" aria-label={t('travelVisited')}>
                {TRAVEL_STATUSES.map((s) => (summary.byStatus[s] ? <span key={s} style={{ flex: summary.byStatus[s], background: colors[s] }} title={`${t(`travel_${s}`)}: ${summary.byStatus[s]}`} /> : null))}
                {summary.total - summary.visited > 0 && <span className="rest" style={{ flex: summary.total - summary.visited, background: colors.none ?? baseFill }} title={`${t('travel_none')}: ${summary.total - summary.visited}`} />}
              </div>
              <ul className="travel-counts">
                {TRAVEL_STATUSES.map((s) => (
                  <li key={s}>
                    <i style={{ background: colors[s] }} />
                    <span>{t(`travel_${s}`)}</span>
                    <b>{all.summary.byStatus[s].toLocaleString()}</b>
                  </li>
                ))}
              </ul>
              {prefCodes.length > 1 && (
                <div className="kpi travel-prefs">
                  <div className="kpi-n">
                    {summary.prefsVisited}
                    <span className="kpi-of"> / {prefCodes.length}</span>
                  </div>
                  <div className="kpi-l">{t('travelPrefsVisited')}</div>
                </div>
              )}
              {prefCodes.length > 1 && top.length > 0 && (
                <>
                  <h3 className="travel-h">{t('travelTopPrefs')}</h3>
                  <ol className="rank">
                    {top.map((p) => (
                      <li key={p.code} className="click" onClick={() => setScope({ type: 'pref', code: p.code })}>
                        <span className="rank-name">{prefName(p.code)}</span>
                        <span className="rank-bar"><span style={{ width: `${(p.visited / p.total) * 100}%` }} /></span>
                        <span className="rank-val" title={`${p.visited} / ${p.total}`}>{Math.round((p.visited / p.total) * 100)}%</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <p className="muted small">{t('travelCountNote')}</p>
            </section>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** An overlay's data while it is switched on (loaded on first use, then cached; a failed load retries next time). */
function useOverlayData<T>(on: boolean, load: () => Promise<T>): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!on || data) return;
    let alive = true;
    load()
      .then((d) => alive && setData(d))
      .catch((e) => console.error('Kyōchi: could not load map overlay', e));
    return () => {
      alive = false;
    };
  }, [on, data, load]);
  return on ? data : null;
}

function RoadIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
      <path d="M8 3 4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3" />
    </svg>
  );
}
function OutlineIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
      <path d="M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2Z" />
      <path d="M9 3v15M15 6v15" strokeDasharray="2 2" />
    </svg>
  );
}

/** a text "A" with a baseline: place names on the map */
function NamesIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d="M6 17 12 4l6 13M8.4 12h7.2" />
      <path d="M4 21h16" />
    </svg>
  );
}

function TrainIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="5" y="3" width="14" height="13" rx="3" />
      <path d="M5 10h14M9 13h.01M15 13h.01M8 20l2-4M16 20l-2-4" />
    </svg>
  );
}

function BrushIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.5 3.5 11 13" />
      <path d="M11 13l-1.6-1.6a1 1 0 0 0-1.4 0C5.5 13.9 7.6 16 4 18.5c3.8 1.6 7.3.9 8.6-1.4a1 1 0 0 0-.1-1.2L11 13Z" />
    </svg>
  );
}
function EraserIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden>
      <path d="m14.5 4 6 6-9.5 9.5H6L3 16.5a1.5 1.5 0 0 1 0-2.1L14.5 4Z" />
      <path d="m9 9.5 6 6M11 19.5h9" />
    </svg>
  );
}

function StatusChip({ s, colors }: { s: TravelStatus | null; colors: TravelColors }) {
  const t = useT();
  return (
    <span className="travel-chip">
      <span className="swatch" style={{ background: s ? colors[s] : colors.none ?? 'var(--map-tone-0)' }} /> {t(s ? `travel_${s}` : 'travel_none')}
    </span>
  );
}

/** The selected place: name, status buttons and its journal note. */
function PlaceCard({ unit, status, pulse, onStatus, onClose, onStep, index, count, readOnly, colors: colorsIn }: {
  unit: Unit;
  status: TravelStatus | null;
  pulse: number;
  onStatus: (s: TravelStatus | null) => void;
  onClose: () => void;
  onStep: (d: 1 | -1) => void;
  index: number;
  count: number;
  /** someone else's travel log: the status is shown, not edited, and there are no notes */
  readOnly?: boolean;
  colors?: TravelColors;
}) {
  const { db, settings } = useApp();
  const t = useT();
  const colors = colorsIn ?? settings.travelColors;
  const pref = db.pref(unit.pref)!;
  const parent = unit.parent ? db.unit(unit.parent) : null;
  const accent = status ? colors[status] : 'transparent';
  // replay the little "stamp" animation on each status change
  const [stampKey, setStampKey] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    setStampKey((k) => k + 1);
  }, [pulse]);

  return (
    <div className="travel-card" style={{ '--tc': accent } as React.CSSProperties}>
      <div className="tc-top">
        <div className="tc-nav">
          <button className="mini" onClick={() => onStep(-1)} disabled={!count} title={t('travelPrev')} aria-label={t('travelPrev')}>‹</button>
          {index >= 0 && <span className="muted small">{t('travelRecorded', { i: index + 1, n: count })}</span>}
          <button className="mini" onClick={() => onStep(1)} disabled={!count} title={t('travelNext')} aria-label={t('travelNext')}>›</button>
        </div>
        <button className="mini" onClick={onClose} title={t('travelDeselect')} aria-label={t('travelDeselect')}>×</button>
      </div>
      <div className="tc-head">
        <div className="label-small">
          {settings.lang === 'ja' ? pref.name : pref.en} · {kindLabel(unit, t)}
          {parent && <> · {t('parentCity', { city: parent.name })}</>}
        </div>
        <h2 className="tc-name">
          <PlaceName unit={unit} full={false} />
          {status && <span key={stampKey} className="tc-stamp" style={{ background: colors[status] }} aria-hidden />}
        </h2>
        {(settings.showEnglish || settings.lang === 'en') && <div className="tc-en"><EnName unit={unit} /></div>}
      </div>
      {readOnly ? (
        <div className="tc-readonly">
          <StatusChip s={status} colors={colors} />
        </div>
      ) : (
      <>
      <div className="tc-status" role="radiogroup" aria-label={t('travelVisited')}>
        {TRAVEL_STATUSES.map((s, i) => (
          <button key={s} role="radio" aria-checked={status === s} className={status === s ? 'on' : ''} style={{ '--sc': colors[s] } as React.CSSProperties} onClick={() => onStatus(status === s ? null : s)}>
            <i />
            <span>{t(`travel_${s}`)}</span>
            <kbd>{i + 1}</kbd>
          </button>
        ))}
        <button role="radio" aria-checked={status == null} className={'none' + (status == null ? ' on' : '')} onClick={() => onStatus(null)}>
          <i style={{ background: colors.none ?? 'var(--map-tone-0)' }} />
          <span>{t('travel_none')}</span>
          <kbd>0</kbd>
        </button>
      </div>
      <PlaceNotes code={unit.code} prefix={NOTE_KEY} label={t('travelNotes')} placeholder={t('travelNotesPlaceholder')} minHeight={150} maxHeight={460} className="travel-notes" />
      </>
      )}
    </div>
  );
}

/** Find a municipality by name (kanji, kana, romaji or English). */
function TravelSearch({ units, onPick }: { units: Unit[]; onPick: (code: string) => void }) {
  const { db, settings } = useApp();
  const t = useT();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const index = useMemo(
    () =>
      units.map((u) => {
        const keys = [u.name, u.fullName, u.kana ?? '', u.romaji ?? '', u.en ?? ''];
        // a ward can also be found with its city's name (さっぽろしちゅうおうく, sapporo chuo, Sapporo-shi Chuo)
        const p = u.parent ? db.unit(u.parent) : null;
        if (p) keys.push((p.kana ?? '') + (u.kana ?? ''), (p.romaji ?? '') + (u.romaji ?? ''), (p.romaji ?? '') + 'shi' + (u.romaji ?? ''), (p.en ?? '') + (u.en ?? ''));
        return { u, keys: keys.map(norm) };
      }),
    [units, db]
  );
  const results = useMemo(() => {
    const n = norm(q.trim());
    if (!n) return [];
    const starts: Unit[] = [], has: Unit[] = [];
    for (const { u, keys } of index) {
      if (keys.some((k) => k.startsWith(n))) starts.push(u);
      else if (keys.some((k) => k.includes(n))) has.push(u);
      if (starts.length >= 10) break;
    }
    return [...starts, ...has].slice(0, 10);
  }, [q, index]);
  useEffect(() => setHi(0), [q]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const pick = (u: Unit) => {
    onPick(u.code);
    setQ('');
    setOpen(false);
    // hand the keyboard back to the map (1–4 then set the status right away)
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const ja = settings.lang === 'ja';
  return (
    <div className="travel-search" ref={ref}>
      <input
        type="search"
        className="select"
        value={q}
        placeholder={t('travelSearch')}
        aria-label={t('travelSearch')}
        onChange={(e) => (setQ(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'ArrowDown') (e.preventDefault(), setHi((h) => Math.min(results.length - 1, h + 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setHi((h) => Math.max(0, h - 1)));
          else if (e.key === 'Enter' && results[hi]) pick(results[hi]);
          else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && q.trim() && (
        <ul className="travel-results" role="listbox">
          {results.length ? (
            results.map((u, i) => (
              <li key={u.code} role="option" aria-selected={i === hi} className={i === hi ? 'hi' : ''} onPointerEnter={() => setHi(i)} onPointerDown={(e) => (e.preventDefault(), pick(u))}>
                <span>{ja ? u.fullName : u.en ?? u.fullName}</span>
                <span className="muted small">{ja ? db.pref(u.pref)!.name : db.pref(u.pref)!.en}</span>
              </li>
            ))
          ) : (
            <li className="muted small none">{t('travelNoMatch')}</li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Palette button + popover: a color per status, quick swatches, restore defaults. */
function TravelColorsButton() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const colors = settings.travelColors;
  const setColor = (k: keyof TravelColors, v: string | undefined) => {
    const next = { ...colors, [k]: v };
    if (v === undefined) delete next[k];
    setSettings({ ...settings, travelColors: next as TravelColors });
  };
  const isDefault = TRAVEL_STATUSES.every((s) => colors[s].toLowerCase() === DEFAULT_TRAVEL_COLORS[s].toLowerCase()) && !colors.none;
  const rows: (TravelStatus | 'none')[] = [...TRAVEL_STATUSES, 'none'];
  return (
    <div className="travel-colors" ref={ref}>
      <button className={'btn ghost small tc-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)} aria-expanded={open} title={t('travelColors')}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.6 1.7-1.6h2A4.6 4.6 0 0 0 21 10.8C21 6.5 17 3 12 3Z" />
          <circle cx="7.5" cy="11" r="1.2" fill="currentColor" />
          <circle cx="10.5" cy="7.2" r="1.2" fill="currentColor" />
          <circle cx="15" cy="7.4" r="1.2" fill="currentColor" />
        </svg>
        {t('travelColors')}
      </button>
      {open && (
        <div className="travel-colors-pop" role="dialog" aria-label={t('travelColors')}>
          {rows.map((k) => {
            const v = k === 'none' ? colors.none : colors[k];
            const dark = v != null && luminance(v) < 0.07;
            return (
              <div key={k} className="tcp-row">
                <div className="tcp-head">
                  <input type="color" value={v ?? '#faf7ef'} onChange={(e) => setColor(k, e.target.value)} aria-label={t(`travel_${k}`)} />
                  <span>{t(`travel_${k}`)}</span>
                  {k === 'none' && (
                    <button className={'mini tcp-default' + (v == null ? ' on' : '')} onClick={() => setColor('none', undefined)}>
                      {t('travelNoneDefault')}
                    </button>
                  )}
                </div>
                {k !== 'none' && (
                  <div className="tcp-swatches">
                    {TRAVEL_SWATCHES.map((c) => (
                      <button key={c} className={c.toLowerCase() === v?.toLowerCase() ? 'on' : ''} style={{ background: c }} onClick={() => setColor(k, c)} aria-label={c} />
                    ))}
                  </div>
                )}
                {dark && <div className="tcp-warn small">{t('travelColorDark')}</div>}
              </div>
            );
          })}
          <button className="btn ghost small" disabled={isDefault} onClick={() => setSettings({ ...settings, travelColors: { ...DEFAULT_TRAVEL_COLORS } })}>
            {t('travelColorsReset')}
          </button>
        </div>
      )}
    </div>
  );
}
