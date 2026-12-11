// Interactive 2D atlas map (prefecture / region scale).
//
// Identity rule: every SVG path is ONE administrative code (a MultiPolygon including all its islands). Hover and
// selection operate on *entities*: a hit path's code is passed through `resolve` (e.g. ward → designated city in a
// city-level question) and the highlight layer redraws the whole entity geometry — so every disconnected polygon of
// that unit lights up together.
//
// Remote islands (Tokyo's 伊豆諸島 / 小笠原諸島, see geo/islands.ts) are drawn at their true positions. The home view
// fits the mainland only; the zoom range and pan area extend to every island, and the map can be panned freely over the
// whole range of the islands.
//
// Zoom: the d3-zoom behavior is created once per *layout* (size + prefectures), never on ordinary re-renders, and the
// current transform is kept in a ref, so hovering (which re-renders parents for tooltips) can never reset the zoom.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWater, type Lake } from '../geo/water';
import { useRivers, type River } from '../geo/rivers';
import { inBox, type LonLatBox } from '../geo/codec';
import { geoMercator, geoPath, type GeoProjection } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import 'd3-transition';
import type { UnitGeometry, AreaFeature } from '../data/geometry';
import { entityFeature } from '../data/geometry';
import { REMOTE_ISLANDS, focusBoxOf, islandCodes, mainlandOnly, withoutTokyoIslands } from '../geo/islands';
import { useApp } from '../app/context';
import { layoutLabels, textWidth, type LabelInput, type PlacedLabel } from '../geo/labels';

export type HighlightKind = 'hover' | 'selected' | 'target' | 'correct' | 'wrong' | 'reveal';
export interface Highlight {
  code: string;
  kind: HighlightKind;
}

type Box = [number, number, number, number];

export interface AtlasMapProps {
  geometry: UnitGeometry;
  prefCodes: string[];
  /** map-level codes to draw (default: all units in geometry) */
  drawCodes?: string[];
  resolve?: (mapCode: string) => string | null;
  fill?: (mapCode: string) => string | undefined;
  highlights?: Highlight[];
  hover?: boolean;
  onHover?: (entity: string | null, client?: { x: number; y: number }) => void;
  onSelect?: (entity: string | null) => void;
  labels?: 'auto' | 'all' | 'none';
  /** label for a drawn map code; `code` = entity whose area sets label priority (defaults to the map code) */
  labelFor?: (code: string) => { text: string; lon: number; lat: number; code?: string } | null;
  /**
   * 'fit' (default) zooms to the codes (plus any lon/lat `boxes`, plus the home view when `withHome`);
   * 'pan' keeps the zoom level and only recenters when off-screen. No codes/boxes/home = the home view.
   */
  focus?: { codes: string[]; key: string; maxZoom?: number; mode?: 'fit' | 'pan'; boxes?: Box[]; withHome?: boolean };
  hint?: { lon: number; lat: number; rKm: number } | null;
  /** a ring marking a small place (e.g. a remote island) — never smaller than ~30 screen px */
  ring?: { lon: number; lat: number; rKm: number } | null;
  showWardBoundaries?: boolean;
  className?: string;
  /** smallest zoom factor (default 1 = the fitted view); below 1 lets the user zoom out past the fit */
  minZoom?: number;
  /** surrounding prefectures drawn darkened under the map for context (not clickable) */
  context?: Map<string, AreaFeature> | null;
  /** never show aerial photos here (and no toggle button) — e.g. the progress page and travel log */
  noSatellite?: boolean;
  /** extra drawing above the municipalities (in projected map coordinates; never catches the pointer) */
  overlay?: (proj: GeoProjection, k: number) => React.ReactNode;
}

interface Panel {
  rect: Box; // x, y, w, h
  proj: GeoProjection;
  codes: string[];
  /** screen box (zoom 1) of the home view, and of everything drawn (wider when remote islands exist) */
  home: Box; // x0, y0, x1, y1
  extent: Box;
  /** island municipality codes drawn far from the mainland */
  islands: Set<string>;
}

const bboxFeature = (b: Box) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'MultiPoint' as const, coordinates: [[b[0], b[1]], [b[2], b[3]], [b[0], b[3]], [b[2], b[1]]] },
});
const EMPTY: Box = [Infinity, Infinity, -Infinity, -Infinity];
const union = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
/** lon/lat box → screen box at zoom 1 */
const projBox = (proj: GeoProjection, b: Box): Box => {
  const p = proj([b[0], b[3]])!, q = proj([b[2], b[1]])!;
  return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
};

/**
 * Path generator at screen resolution: points closer than ~0.3 px (at the zoom level `detail`) are dropped and
 * coordinates rounded. The detailed prefecture data has far more points than a screen can show, so this cuts the
 * SVG several times over (Hokkaido: 4.4 M → 0.9 M characters) with no visible change; zooming in raises the detail.
 */
function screenPath(proj: GeoProjection, detail: number) {
  const d2 = (0.3 / detail) ** 2;
  const thin = (out: any) => {
    let n = 0, lx = 0, ly = 0, line = false;
    let pend: [number, number] | null = null;
    return {
      point(x: number, y: number) {
        if (!line) return out.point(x, y);
        if (n === 0 || (x - lx) * (x - lx) + (y - ly) * (y - ly) >= d2) {
          out.point(x, y);
          lx = x;
          ly = y;
          n++;
          pend = null;
        } else pend = [x, y];
      },
      lineStart() {
        line = true;
        n = 0;
        pend = null;
        out.lineStart();
      },
      lineEnd() {
        if (pend) out.point(pend[0], pend[1]); // keep each ring's last point
        line = false;
        out.lineEnd();
      },
      polygonStart: () => out.polygonStart(),
      polygonEnd: () => out.polygonEnd(),
      sphere: () => out.sphere?.(),
    };
  };
  return geoPath({ stream: (out: any) => proj.stream(thin(out)) } as any).digits(detail >= 16 ? 3 : detail >= 4 ? 2 : 1);
}
/** detail level for a zoom factor (re-drawn only when this changes) */
/** px a pointer may move between press and release and still count as a click (not a pan) */
export const CLICK_SLOP = 6;

const detailFor = (k: number) => (k < 2.5 ? 1 : k < 8 ? 4 : k < 24 ? 16 : 48);

export function AtlasMap(props: AtlasMapProps) {
  const { db, settings, setSettings } = useApp();
  const lakes = useWater();
  const rivers = useRivers(settings.showRivers);
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const mainRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const tRef = useRef<ZoomTransform>(zoomIdentity);
  const layoutKeyRef = useRef<string>('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [zooming, setZooming] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const animMs = settings.animations === 'off' ? 0 : settings.animations === 'reduced' ? 250 : 700;

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const apply = (width: number, height: number) => {
      if (width > 10 && height > 10) setSize((s) => (s && s.w === Math.round(width) && s.h === Math.round(height) ? s : { w: Math.round(width), h: Math.round(height) }));
    };
    // measure right away too: the map must never depend on a resize notification arriving to be drawn
    const r = el.getBoundingClientRect();
    apply(el.clientWidth || r.width, el.clientHeight || r.height);
    const ro = new ResizeObserver(([e]) => apply(e.contentRect.width, e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // stable keys: callers may pass fresh arrays every render
  const prefKey = props.prefCodes.join(',');
  const drawKey = props.drawCodes?.join(',') ?? '';
  // Tokyo's remote islands can be switched off (Settings): then they are neither drawn nor clickable
  const noIslands = !settings.includeTokyoIslands;
  const geometry = useMemo(() => (noIslands && props.geometry.prefs.has('13') ? withoutTokyoIslands(props.geometry as any) as UnitGeometry : props.geometry), [noIslands, props.geometry]);
  const context = useMemo(() => (noIslands && props.context?.has('13') ? new Map([...props.context].map(([c, f]) => [c, mainlandOnly(f as any) as AreaFeature] as const)) : props.context), [noIslands, props.context]);
  const dropIslands = noIslands ? islandCodes(['13']) : null;
  const drawCodes = useMemo(() => (props.drawCodes ?? [...geometry.units.keys()]).filter((c) => !dropIslands?.has(c)), [drawKey, geometry, noIslands]); // eslint-disable-line react-hooks/exhaustive-deps
  const prefList = useMemo(() => prefKey.split(','), [prefKey]);
  const hasIslands = prefList.some((p) => REMOTE_ISLANDS[p] && !(noIslands && p === '13'));

  // ---------- projection: the home view fits the mainland; the extent covers every island ----------
  const panel = useMemo<Panel | null>(() => {
    if (!size) return null;
    const { w, h } = size;
    const islands = islandCodes(prefList);
    let homeLL = EMPTY, allLL = EMPTY;
    for (const c of drawCodes) {
      const u = db.unit(c);
      if (!u) continue;
      allLL = union(allLL, u.bbox as Box);
      if (islands.has(c) || u.kind === 'unassigned') continue;
      homeLL = union(homeLL, u.bbox as Box);
    }
    if (!isFinite(homeLL[0])) homeLL = allLL;
    const pad = Math.min(36, Math.min(w, h) * 0.06);
    const proj = geoMercator().fitExtent(
      [
        [pad, pad],
        [w - pad, h - pad],
      ],
      bboxFeature(homeLL) as any
    );
    const home = projBox(proj, homeLL);
    const extent = isFinite(allLL[0]) ? union(projBox(proj, allLL), home) : home;
    return { rect: [0, 0, w, h], proj, codes: drawCodes, home, extent, islands };
  }, [size, drawCodes, prefList, db]);

  // zoom limits: maps with remote islands can zoom out until every island fits
  const minK = useMemo(() => {
    const base = props.minZoom ?? 1;
    if (!panel || !hasIslands) return base;
    const [x0, y0, x1, y1] = panel.extent;
    return Math.min(base, 0.9 * Math.min(panel.rect[2] / (x1 - x0), panel.rect[3] / (y1 - y0)));
  }, [panel, hasIslands, props.minZoom]);

  // ---------- zoom (re-created only when the layout itself changes) ----------
  const layoutKey = panel ? `${size!.w}x${size!.h}|${prefKey}|${drawKey}` : '';
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !panel) return;
    const [, , w, h] = panel.rect;
    // when zooming out past the fit is allowed, give the pan area matching slack (never less than the islands' extent)
    const baseK = props.minZoom ?? 1;
    const slack = baseK < 1 ? 0.25 + (1 / baseK - 1) / 2 : 0.25;
    const ex = panel.extent;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([minK, 60])
      .translateExtent([
        [Math.min(-w * slack, ex[0] - w * 0.15), Math.min(-h * slack, ex[1] - h * 0.15)],
        [Math.max(w * (1 + slack), ex[2] + w * 0.15), Math.max(h * (1 + slack), ex[3] + h * 0.15)],
      ])
      // maps with remote islands pan freely: any island can be brought to any side of the screen, as long as some
      // part of the whole island range stays in view
      .constrain(
        hasIslands
          ? (t, vp) => {
              const [[vx0, vy0], [vx1, vy1]] = vp;
              const m = 60;
              const x0 = t.applyX(ex[0]), x1 = t.applyX(ex[2]), y0 = t.applyY(ex[1]), y1 = t.applyY(ex[3]);
              const dx = x1 < vx0 + m ? vx0 + m - x1 : x0 > vx1 - m ? vx1 - m - x0 : 0;
              const dy = y1 < vy0 + m ? vy0 + m - y1 : y0 > vy1 - m ? vy1 - m - y0 : 0;
              return dx || dy ? t.translate(dx / t.k, dy / t.k) : t;
            }
          : (t, vp, te) => {
              // d3's default: keep the view inside the translate extent
              const dx0 = t.invertX(vp[0][0]) - te[0][0], dx1 = t.invertX(vp[1][0]) - te[1][0];
              const dy0 = t.invertY(vp[0][1]) - te[0][1], dy1 = t.invertY(vp[1][1]) - te[1][1];
              return t.translate(dx1 > dx0 ? (dx0 + dx1) / 2 : Math.min(0, dx0) || Math.max(0, dx1), dy1 > dy0 ? (dy0 + dy1) / 2 : Math.min(0, dy0) || Math.max(0, dy1));
            }
      )
      // Only real gestures zoom: wheel, primary-button drag, touch. Never pointer moves, never other buttons.
      .filter((ev: any) => {
        if (ev.type === 'dblclick') return false; // double-click is used for selecting, not zooming
        return (!ev.ctrlKey || ev.type === 'wheel') && !ev.button;
      })
      // d3's default (0) treats ANY pointer movement between press and release as a drag and swallows the click,
      // so clicks made with a slightly moving mouse/trackpad were silently lost. Allow a few px of jitter.
      .clickDistance(CLICK_SLOP)
      .on('start', () => setZooming(true))
      .on('zoom', (ev) => {
        tRef.current = ev.transform;
        mainRef.current?.setAttribute('transform', ev.transform.toString());
      })
      .on('end', (ev) => {
        tRef.current = ev.transform;
        setTransform(ev.transform);
        setZooming(false);
      });
    zoomRef.current = z;
    select(svg).call(z).on('dblclick.zoom', null);
    // a new layout (resize / different prefectures) starts from the home view; anything else keeps the zoom
    const fresh = layoutKeyRef.current.split('|').slice(1).join('|') !== layoutKey.split('|').slice(1).join('|');
    const start = fresh ? zoomIdentity : tRef.current;
    layoutKeyRef.current = layoutKey;
    select(svg).call(z.transform, start);
    return () => {
      select(svg).on('.zoom', null);
    };
  }, [layoutKey, minK]); // eslint-disable-line react-hooks/exhaustive-deps

  const flyTo = (t: ZoomTransform, ms = animMs) => {
    const svg = svgRef.current;
    if (svg && zoomRef.current) select(svg).transition().duration(ms).call(zoomRef.current.transform, t);
  };
  const zoomBy = (f: number) => {
    const svg = svgRef.current;
    if (svg && zoomRef.current) select(svg).transition().duration(animMs / 2).call(zoomRef.current.scaleBy, f);
  };
  /** transform that fits a screen box (zoom-1 coordinates) */
  const fitBox = (b: Box, maxZoom: number, floor: number) => {
    const [mx, my, mw, mh] = panel!.rect;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const bw = Math.max(b[2] - b[0], 4), bh = Math.max(b[3] - b[1], 4);
    const k = Math.max(floor, Math.min(maxZoom, 0.8 / Math.max(bw / mw, bh / mh)));
    return zoomIdentity.translate(mx + mw / 2 - k * cx, my + mh / 2 - k * cy).scale(k);
  };
  // the islands overview: mainland and every island chain
  const showIslands = () => {
    if (!panel) return;
    let b = panel.home;
    for (const p of prefList) for (const g of REMOTE_ISLANDS[p]?.groups ?? []) b = union(b, projBox(panel.proj, g.bbox));
    flyTo(fitBox(b, 1, minK), animMs * 1.4);
  };

  // focus on codes — only when the focus key changes (never as a side effect of hover re-renders)
  useEffect(() => {
    if (!props.focus || !panel || !svgRef.current || !zoomRef.current) return;
    const f = props.focus;
    const path = geoPath(panel.proj);
    let b = f.withHome ? panel.home : EMPTY;
    for (const c of f.codes) {
      const fb = focusBoxOf(c);
      if (fb) {
        b = union(b, projBox(panel.proj, fb));
        continue;
      }
      const feat = entityFeature(geometry, c);
      if (!feat) continue;
      const [[x0, y0], [x1, y1]] = path.bounds(feat as any);
      if (isFinite(x0)) b = union(b, [x0, y0, x1, y1]);
    }
    for (const box of f.boxes ?? []) b = union(b, projBox(panel.proj, box));
    // nothing to focus on = the home view
    if (!isFinite(b[0])) {
      if (f.codes.length === 0) flyTo(zoomIdentity);
      return;
    }
    const [mx, my, mw, mh] = panel.rect;
    if (f.mode === 'pan') {
      // selection: keep the user's zoom level; only pan if the unit's center is outside the view
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      const cur = tRef.current;
      const sx = cur.applyX(cx), sy = cur.applyY(cy);
      if (sx > mx + 20 && sx < mx + mw - 20 && sy > my + 20 && sy < my + mh - 20) return;
      flyTo(zoomIdentity.translate(mx + mw / 2 - cur.k * cx, my + mh / 2 - cur.k * cy).scale(cur.k));
      return;
    }
    // maps with remote islands may zoom out past the home view to fit; others never go below it
    flyTo(fitBox(b, f.maxZoom ?? 12, hasIslands ? minK : 1), b[3] - b[1] > panel.home[3] - panel.home[1] ? animMs * 1.4 : animMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.key, layoutKey]);

  // ---------- interaction ----------
  const resolve = props.resolve;
  const codeFromEvent = useCallback(
    (e: React.PointerEvent | React.MouseEvent): string | null => {
      const code = (e.target as SVGElement).dataset?.code;
      if (!code) return null;
      return resolve ? resolve(code) : code;
    },
    [resolve]
  );
  const onMove = (e: React.PointerEvent) => {
    if (props.hover === false) return;
    if (e.buttons) return;
    const c = codeFromEvent(e);
    if (c !== hovered) setHovered(c);
    props.onHover?.(c, { x: e.clientX, y: e.clientY });
  };
  const onLeave = () => {
    setHovered(null);
    props.onHover?.(null);
  };
  const onDown = (e: React.PointerEvent) => {
    downRef.current = { x: e.clientX, y: e.clientY };
  };
  const onClick = (e: React.MouseEvent) => {
    const d = downRef.current;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP) return; // was a drag
    props.onSelect?.(codeFromEvent(e));
  };

  // ---------- highlights ----------
  const highlights = useMemo(() => {
    const list = [...(props.highlights ?? [])];
    if (hovered && props.hover !== false && !list.some((h) => h.code === hovered && h.kind !== 'hover')) list.push({ code: hovered, kind: 'hover' });
    return list;
  }, [props.highlights, hovered, props.hover]);

  if (!panel) return <div ref={wrapRef} className={'atlas-map ' + (props.className ?? '')} />;
  const showLabels = props.labels !== 'none' && !!props.labelFor;
  const detail = detailFor(transform.k);

  const satellite = settings.satellite && !props.noSatellite;
  return (
    <div
      ref={wrapRef}
      className={'atlas-map ' + (satellite ? 'satellite ' : '') + (props.className ?? '')}
      style={satellite ? ({ '--sat-fill': settings.satelliteFill } as React.CSSProperties) : undefined}
    >
      <svg
        ref={svgRef}
        width={size!.w}
        height={size!.h}
        viewBox={`0 0 ${size!.w} ${size!.h}`}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        onPointerDown={onDown}
        onClick={onClick}
      >
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--map-unassigned-bg)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--map-unassigned)" strokeWidth="1.5" />
          </pattern>
        </defs>
        <g className="panel main">
          <g ref={mainRef} transform={tRef.current.toString()}>
            {satellite && <SatelliteLayer panel={panel} t={settings.satelliteFixed ? zoomIdentity : transform} fixed={settings.satelliteFixed} dim={settings.satelliteDim} />}
            {context && <ContextLayer panel={panel} context={context} exclude={prefKey} detail={detail} />}
            <BaseLayer panel={panel} detail={detail} geometry={geometry} fill={props.fill} showWardBoundaries={props.showWardBoundaries !== false} outlineAlways={!!props.context} subprefBorders={settings.subprefBorders} />
            {rivers && !satellite && <RiverLayer panel={panel} rivers={rivers} prefs={geometry.prefs} opacity={settings.riverOpacity} />}
            {lakes && !satellite && <WaterLayer panel={panel} lakes={lakes} />}
            <HighlightLayer panel={panel} detail={detail} geometry={geometry} highlights={highlights} />
            {props.overlay && (
              <g className="map-overlay" pointerEvents="none">
                {props.overlay(panel.proj, transform.k)}
              </g>
            )}
            {props.hint && <HintCircle proj={panel.proj} {...props.hint} />}
            {props.ring && <RingMarker proj={panel.proj} k={transform.k} {...props.ring} />}
          </g>
          {showLabels && !zooming && <MainLabels panel={panel} t={transform} labelFor={props.labelFor!} geometry={geometry} scale={settings.mapLabelScale} />}
        </g>
      </svg>
      {satellite && (
        <a className="sat-credit" href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noreferrer">
          {settings.lang === 'ja' ? '出典：国土地理院' : 'Source: GSI Japan'}
        </a>
      )}
      <div className="map-zoom">
        <button onClick={() => zoomBy(1.6)} aria-label="zoom in">＋</button>
        <button onClick={() => zoomBy(1 / 1.6)} aria-label="zoom out">－</button>
        <button onClick={() => flyTo(zoomIdentity)} aria-label="reset" title={hasIslands ? (settings.lang === 'ja' ? '本土に戻る' : 'Back to the mainland') : undefined}>
          ⟲
        </button>
        {hasIslands && (
          <button className="islands-btn" onClick={showIslands} title={settings.lang === 'ja' ? '島しょ部まで表示' : 'Show the islands'} aria-label={settings.lang === 'ja' ? '島しょ部まで表示' : 'Show the islands'}>
            島
          </button>
        )}
        {!props.noSatellite && <button
          className={'sat-btn' + (satellite ? ' on' : '')}
          onClick={() => setSettings({ ...settings, satellite: !satellite })}
          title={settings.lang === 'ja' ? '航空写真の表示を切り替え' : 'Toggle aerial photos'}
          aria-label={settings.lang === 'ja' ? '航空写真の表示を切り替え' : 'Toggle aerial photos'}
          aria-pressed={satellite}
        >
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <circle cx="12" cy="12" r="9" />
            <ellipse cx="12" cy="12" rx="4" ry="9" />
            <path d="M3 12h18M4.6 7.5h14.8M4.6 16.5h14.8" />
          </svg>
        </button>}
      </div>
    </div>
  );
}

// ---------- layers ----------
/**
 * GSI aerial photos (地理院タイル「全国最新写真（シームレス）」, Web Mercator XYZ tiles) under the map. The map's own
 * projection is d3's geoMercator, so a tile is an axis-aligned rectangle in map coordinates and needs no warping:
 * x = 2πs·X + (tx − πs), where X ∈ [0,1] is the Web Mercator coordinate and s / tx the projection's scale / translate.
 * Tiles are picked for the settled zoom (≈256 screen px each), with a coarser level underneath so the view is never
 * blank while sharper tiles load. Missing tiles (open sea) simply don't render.
 */
const SAT_URL = (z: number, x: number, y: number) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`;
/** tiles that don't exist (open sea → 404) are remembered for the session and never requested again */
const missingTiles = new Set<string>();
const MAX_TILES = 160; // per level: never flood the tile server
type SatTile = { key: string; href: string; x: number; y: number; size: number };
type SatSet = { tiles: SatTile[]; box: Box; seam: number };
/** the tiles needed for a view (pure; see SatelliteLayer) */
function satTiles(panel: Panel, t: ZoomTransform, fixed: boolean): SatSet | null {
  const s = panel.proj.scale();
  const [tx, ty] = panel.proj.translate();
  const world = 2 * Math.PI * s;
  const ox = tx - Math.PI * s, oy = ty - Math.PI * s;
  const [, , w, h] = panel.rect;
  // area to cover in map coordinates: the map's own extent plus a margin for the surroundings;
  // when following the zoom, only the visible part of it
  const ex = panel.extent;
  const m = Math.max(ex[2] - ex[0], ex[3] - ex[1]) * 0.35;
  let vx0 = ex[0] - m, vx1 = ex[2] + m, vy0 = ex[1] - m, vy1 = ex[3] + m;
  if (!fixed) {
    vx0 = Math.max(vx0, t.invertX(0)); vx1 = Math.min(vx1, t.invertX(w));
    vy0 = Math.max(vy0, t.invertY(0)); vy1 = Math.min(vy1, t.invertY(h));
  }
  if (vx1 <= vx0 || vy1 <= vy0) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const clampZ = (z: number) => Math.max(2, Math.min(18, z));
  const range = (z: number, b: Box = [vx0, vy0, vx1, vy1]) => {
    const n = 2 ** z, size = world / n;
    const i0 = Math.max(0, Math.floor((b[0] - ox) / size)), i1 = Math.min(n - 1, Math.floor((b[2] - ox) / size));
    const j0 = Math.max(0, Math.floor((b[1] - oy) / size)), j1 = Math.min(n - 1, Math.floor((b[3] - oy) / size));
    return { z, size, i0, i1, j0, j1, count: (i1 - i0 + 1) * (j1 - j0 + 1) };
  };
  let levels: ReturnType<typeof range>[];
  if (fixed) {
    // overview photos that never change with the zoom: the main area (home view + margin) one level sharper than the
    // home view needs, and the whole extent (e.g. Tokyo's remote islands) at a coarse level underneath
    const hb = panel.home, hm = Math.max(hb[2] - hb[0], hb[3] - hb[1]) * 0.35;
    const home: Box = [Math.max(vx0, hb[0] - hm), Math.max(vy0, hb[1] - hm), Math.min(vx1, hb[2] + hm), Math.min(vy1, hb[3] + hm)];
    let z = clampZ(Math.round(Math.log2((world * dpr) / 256)) + 1);
    while (z > 2 && range(z, home).count > MAX_TILES) z--;
    let zc = Math.min(z - 1, clampZ(z - 3));
    while (zc > 2 && range(zc).count > 60) zc--;
    levels = zc < z ? [range(zc), range(z, home)] : [range(z, home)];
  } else {
    const zf = Math.round(Math.log2((world * t.k * dpr) / 256));
    levels = [...new Set([clampZ(zf - 3), clampZ(zf)])].map((z) => range(z)).filter((r) => r.count <= MAX_TILES);
  }
  const tiles: SatTile[] = [];
  for (const r of levels)
    for (let i = r.i0; i <= r.i1; i++)
      for (let j = r.j0; j <= r.j1; j++) {
        const key = `${r.z}/${i}/${j}`;
        if (!missingTiles.has(key)) tiles.push({ key, href: SAT_URL(r.z, i, j), x: ox + i * r.size, y: oy + j * r.size, size: r.size });
      }
  // overlap by ~half a screen pixel so tile edges never show hairline gaps
  return { tiles, box: [vx0, vy0, vx1, vy1], seam: 0.6 / (fixed ? 1 : t.k) };
}

/** tiles already downloaded and decoded this session (shown at once, no waiting) */
const readyTiles = new Set<string>();
/**
 * Flicker-free tile swapping: after a zoom or pan the photos on screen stay put while the next set downloads and
 * decodes in the background; the new set is swapped in only when it is complete (or after a timeout on a slow
 * connection), and the old set stays underneath for a moment so no gap can show while the browser paints the new one.
 */
const SatelliteLayer = memo(function SatelliteLayer({ panel, t, fixed, dim }: { panel: Panel; t: ZoomTransform; fixed: boolean; dim: number }) {
  const target = useMemo(() => satTiles(panel, t, fixed), [panel, t, fixed]);
  const [view, setView] = useState<{ cur: SatSet | null; prev: SatSet | null }>({ cur: target, prev: null });
  useEffect(() => {
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const commit = () => {
      if (!alive) return;
      alive = false;
      setView((v) => (v.cur === target ? v : { cur: target, prev: v.cur }));
      timers.push(setTimeout(() => setView((v) => (v.cur === target ? { cur: target, prev: null } : v)), 700));
    };
    const pending = (target?.tiles ?? []).filter((p) => !readyTiles.has(p.key));
    if (!pending.length) commit();
    else {
      let left = pending.length;
      for (const p of pending) {
        const img = new Image();
        img.src = p.href;
        img
          .decode()
          .then(() => readyTiles.add(p.key), () => missingTiles.add(p.key))
          .finally(() => --left === 0 && commit());
      }
      timers.push(setTimeout(commit, 3000)); // slow connection: show what has arrived
    }
    return () => {
      // a newer view supersedes this one; keep the timers that clear an already committed `prev`
      alive = false;
    };
  }, [target]);
  const layer = (s: SatSet | null, cls: string) =>
    s && (
      <g className={cls}>
        {s.tiles
          .filter((p) => !missingTiles.has(p.key))
          .map((p) => (
            <image
              key={p.key}
              href={p.href}
              x={p.x}
              y={p.y}
              width={p.size + s.seam}
              height={p.size + s.seam}
              preserveAspectRatio="none"
              onError={(e) => {
                missingTiles.add(p.key);
                e.currentTarget.style.display = 'none';
              }}
            />
          ))}
      </g>
    );
  const box = view.cur?.box ?? target?.box;
  return (
    <g className="satellite-tiles" aria-hidden>
      {layer(view.prev, 'sat-prev')}
      {layer(view.cur, 'sat-cur')}
      {dim > 0 && box && <rect x={box[0] - (box[2] - box[0])} y={box[1] - (box[3] - box[1])} width={(box[2] - box[0]) * 3} height={(box[3] - box[1]) * 3} fill="#000" fillOpacity={dim} />}
    </g>
  );
});

/** Darkened neighboring prefectures around the studied area (context only: no hover, no clicks). */
const ContextLayer = memo(function ContextLayer({ panel, context, exclude, detail }: { panel: Panel; context: Map<string, AreaFeature>; exclude: string; detail: number }) {
  const path = useMemo(() => screenPath(panel.proj, detail), [panel.proj, detail]);
  const paths = useMemo(() => {
    const skip = new Set(exclude.split(','));
    const out: { c: string; d: string }[] = [];
    context.forEach((f, c) => {
      if (skip.has(c)) return;
      const d = path(f as any);
      if (d) out.push({ c, d });
    });
    return out;
  }, [context, exclude, path]);
  return (
    <g className="context" aria-hidden>
      {paths.map(({ c, d }) => (
        <path key={c} d={d} className="context-pref" />
      ))}
    </g>
  );
});

const BaseLayer = memo(function BaseLayer({ panel, detail, geometry, fill, showWardBoundaries, outlineAlways, subprefBorders }: { panel: Panel; detail: number; geometry: UnitGeometry; fill?: (c: string) => string | undefined; showWardBoundaries: boolean; outlineAlways?: boolean; subprefBorders?: boolean }) {
  const { db } = useApp();
  const path = useMemo(() => screenPath(panel.proj, detail), [panel.proj, detail]);
  const paths = useMemo(
    () =>
      panel.codes
        .map((c) => {
          const f = geometry.units.get(c);
          const u = db.unit(c);
          if (!f || !u) return null;
          const d = path(f as any);
          if (!d) return null;
          return { c, d, u };
        })
        .filter(Boolean) as { c: string; d: string; u: NonNullable<ReturnType<typeof db.unit>> }[],
    [panel.codes, geometry, path, db]
  );
  const aggregates = useMemo(() => {
    const out: { c: string; d: string }[] = [];
    geometry.aggregates.forEach((f, c) => {
      const d = path(f as any);
      if (d) out.push({ c, d });
    });
    return out;
  }, [geometry, path]);
  const prefOutlines = useMemo(() => {
    const out: { c: string; d: string }[] = [];
    geometry.prefs.forEach((f, c) => {
      const d = path(f as any);
      if (d) out.push({ c, d });
    });
    return out;
  }, [geometry, path]);
  // borders between sub-prefectures (振興局・支庁), drawn like prefecture borders when enabled in Settings
  const subprefs = useMemo(() => {
    if (!subprefBorders || !geometry.subprefLines) return [];
    const out: { c: string; d: string }[] = [];
    geometry.subprefLines.forEach((f, c) => {
      const d = path(f as any);
      if (d) out.push({ c, d });
    });
    return out;
  }, [geometry, path, subprefBorders]);
  return (
    <g className="base">
      {paths.map(({ c, d, u }) => (
        <path key={c} d={d} data-code={c} className={`unit kind-${u.kind}${u.northern ? ' northern' : ''}`} style={{ fill: u.kind === 'unassigned' ? 'url(#hatch)' : fill?.(c) ?? toneFor(c) }} />
      ))}
      {showWardBoundaries && aggregates.map(({ c, d }) => <path key={'a' + c} d={d} className="aggregate-outline" />)}
      {subprefs.map(({ c, d }) => <path key={'s' + c} d={d} className="subpref-outline" />)}
      {(prefOutlines.length > 1 || outlineAlways) && prefOutlines.map(({ c, d }) => <path key={'p' + c} d={d} className="pref-outline" />)}
    </g>
  );
});

/** Subtle paper tones so neighboring units read as separate areas without strong color. */
function toneFor(code: string): string {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) >>> 0;
  return `var(--map-tone-${h % 4})`;
}

/** Rivers on screen (scenery, under the lakes): the shorter ones only on maps small enough for them to matter —
 *  about 1/80 of the map's width, so a prefecture map shows its small rivers and the map of Japan only the long ones. */
const RiverLayer = memo(function RiverLayer({ panel, rivers, prefs, opacity }: { panel: Panel; rivers: River[]; prefs: UnitGeometry['prefs']; opacity: number }) {
  const clipId = 'rivclip' + useId().replace(/:/g, '');
  // masked to the prefectures on this map (with a few pixels to spare, so a river along the border stays whole),
  // so rivers don't run on through the empty sea-colored surroundings
  const clip = useMemo(() => {
    const gp = geoPath(panel.proj);
    return [...prefs.values()].map((f) => gp(f) ?? '').join('');
  }, [panel, prefs]);
  const paths = useMemo(() => {
    const lonLatBox = ([ex0, ey0, ex1, ey1]: Box): LonLatBox | null => {
      const corners = [
        [ex0, ey0],
        [ex1, ey0],
        [ex0, ey1],
        [ex1, ey1],
      ].map((c) => panel.proj.invert?.(c as [number, number]));
      if (corners.some((c) => !c)) return null;
      const lons = corners.map((c) => c![0]), lats = corners.map((c) => c![1]);
      return [Math.min(...lons) - 0.05, Math.min(...lats) - 0.05, Math.max(...lons) + 0.05, Math.max(...lats) + 0.05];
    };
    // everything drawn (for culling) and the home view (for the size: remote islands don't make it a bigger map)
    const box = lonLatBox(panel.extent), home = lonLatBox(panel.home);
    if (!box || !home) return [];
    const midLat = ((home[1] + home[3]) / 2) * (Math.PI / 180);
    const spanKm = Math.max((home[2] - home[0]) * 111 * Math.cos(midLat), (home[3] - home[1]) * 111);
    const minKm = spanKm / 80;
    const gp = geoPath(panel.proj);
    const out: { key: string; d: string; cls: number }[] = [];
    rivers.forEach((r, i) => {
      if (r.km < minKm || !inBox(box, r.bbox)) return;
      const d = gp(r.geometry);
      if (d) out.push({ key: i + r.name, d, cls: r.cls });
    });
    return out;
  }, [panel, rivers]);
  return (
    <g className="river-layer" pointerEvents="none" aria-hidden opacity={opacity} mask={clip ? `url(#${clipId})` : undefined}>
      {clip && (
        <mask id={clipId} maskUnits="userSpaceOnUse" x={-1e5} y={-1e5} width={2e5} height={2e5}>
          <path d={clip} className="river-mask" />
        </mask>
      )}
      {paths.map((p) => (
        <path key={p.key} d={p.d} className={p.cls === 1 ? 'river major' : 'river'} />
      ))}
    </g>
  );
});

/** Lakes on screen: scenery only (pointer events pass through to the municipalities underneath). */
const WaterLayer = memo(function WaterLayer({ panel, lakes }: { panel: Panel; lakes: Lake[] }) {
  const paths = useMemo(() => {
    const gp = geoPath(panel.proj);
    const [ex0, ey0, ex1, ey1] = panel.extent;
    const out: { key: string; d: string }[] = [];
    lakes.forEach((l, i) => {
      const [[x0, y0], [x1, y1]] = gp.bounds(l.geometry);
      if (x1 < ex0 || x0 > ex1 || y1 < ey0 || y0 > ey1) return; // off this map
      const d = gp(l.geometry);
      if (d) out.push({ key: i + l.name, d });
    });
    return out;
  }, [panel, lakes]);
  return (
    <g className="water-layer" pointerEvents="none" aria-hidden>
      {paths.map((p) => (
        <path key={p.key} d={p.d} className="lake" />
      ))}
    </g>
  );
});

function HighlightLayer({ panel, detail, geometry, highlights }: { panel: Panel; detail: number; geometry: UnitGeometry; highlights: Highlight[] }) {
  const path = useMemo(() => screenPath(panel.proj, detail), [panel.proj, detail]);
  const order: HighlightKind[] = ['hover', 'reveal', 'selected', 'target', 'wrong', 'correct'];
  const sorted = [...highlights].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return (
    <g className="highlights">
      {sorted.map((h) => {
        const f: AreaFeature | undefined = entityFeature(geometry, h.code);
        if (!f) return null;
        const d = path(f as any);
        if (!d) return null;
        return <path key={h.kind + h.code} d={d} className={`hl hl-${h.kind}`} />;
      })}
    </g>
  );
}

function HintCircle({ proj, lon, lat, rKm }: { proj: GeoProjection; lon: number; lat: number; rKm: number }) {
  const c = proj([lon, lat]);
  const e = proj([lon, lat + rKm / 111]);
  if (!c || !e) return null;
  const r = Math.abs(c[1] - e[1]);
  return <circle className="hint-circle" cx={c[0]} cy={c[1]} r={r} />;
}

function RingMarker({ proj, k, lon, lat, rKm }: { proj: GeoProjection; k: number; lon: number; lat: number; rKm: number }) {
  const c = proj([lon, lat]);
  const e = proj([lon, lat + rKm / 111]);
  if (!c || !e) return null;
  const r = Math.max(Math.abs(c[1] - e[1]), 30 / k);
  return (
    <g className="target-ring" aria-hidden>
      <circle cx={c[0]} cy={c[1]} r={r} className="ring-halo" />
      <circle cx={c[0]} cy={c[1]} r={r} className="ring-line" />
    </g>
  );
}

/** Name size grows with the zoom (dampened, so a close-up never shows giant text). 1.1 = 10% larger than before. */
const LABEL_SCALE = 1.1;
const zoomFactor = (k: number) => (k <= 1 ? 1 : Math.min(2.4, Math.pow(k, 0.4)));

/**
 * Labels for the map, laid out in SCREEN space after each zoom so every name is shown at every zoom level.
 * Dense areas get offset labels with leader lines (see geo/labels.ts). Zoomed out past the home view, names in
 * a crowded cluster (e.g. the whole mainland shrunk to a speck) are left out.
 */
function MainLabels({ panel, t, labelFor, geometry, scale = 1 }: { panel: Panel; t: ZoomTransform; labelFor: NonNullable<AtlasMapProps['labelFor']>; geometry: UnitGeometry; scale?: number }) {
  const base = useMemo(() => {
    const path = geoPath(panel.proj);
    const out: { c: string; x: number; y: number; text: string; area: number }[] = [];
    for (const c of panel.codes) {
      const l = labelFor(c);
      if (!l) continue;
      const p = panel.proj([l.lon, l.lat]);
      if (!p) continue;
      const f = entityFeature(geometry, l.code ?? c);
      out.push({ c, x: p[0], y: p[1], text: l.text, area: f ? path.area(f as any) : 0 });
    }
    return out;
  }, [panel, labelFor, geometry]);
  const placed = useMemo<PlacedLabel[]>(() => {
    const [rx, ry, rw, rh] = panel.rect;
    let inputs: LabelInput[] = [];
    for (const b of base) {
      const sx = t.applyX(b.x), sy = t.applyY(b.y);
      if (sx < rx - 40 || sy < ry - 20 || sx > rx + rw + 40 || sy > ry + rh + 20) continue;
      inputs.push({ id: b.c, x: sx, y: sy, text: b.text, area: b.area * t.k * t.k });
    }
    if (t.k < 0.95 && inputs.length > 1) {
      const all = inputs;
      inputs = all.filter((a) => all.filter((o) => o !== a && Math.hypot(o.x - a.x, o.y - a.y) < 26).length < 4);
    }
    // font size adapts to how much land is on screen vs. how much text must fit (every label is still shown)
    const land = Math.min(rw * rh, inputs.reduce((s, i) => s + i.area, 0));
    const textArea1 = inputs.reduce((s, i) => s + textWidth(i.text, 1) * 1.3, 0); // px² per (font px)²
    const fs = Math.max(7.5, Math.min(12.5, Math.sqrt((land * 0.5) / Math.max(1, textArea1)))) * LABEL_SCALE * scale * zoomFactor(t.k);
    return layoutLabels(inputs, { fontSize: fs, bounds: [rx + 2, ry + 2, rx + rw - 2, ry + rh - 2] });
  }, [base, t, panel.rect, scale]);
  return (
    <g className="labels">
      {placed.map((l) =>
        l.leader ? <line key={'l' + l.id} className="leader" x1={l.ax} y1={l.ay} x2={l.lx} y2={l.ly} /> : null
      )}
      {placed.map((l) => (l.leader ? <circle key={'d' + l.id} className="leader-dot" cx={l.ax} cy={l.ay} r={1.6} /> : null))}
      {placed.map((l) => (
        <text key={l.id} x={l.x} y={l.y} className={`map-label${l.leader ? ' offset' : ''}`} style={{ fontSize: l.fontSize }}>
          {l.text}
        </text>
      ))}
    </g>
  );
}
