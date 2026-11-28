// Interactive 2D atlas map (prefecture / region scale).
//
// Identity rule: every SVG path is ONE administrative code (a MultiPolygon including all its islands). Hover and
// selection operate on *entities*: a hit path's code is passed through `resolve` (e.g. ward → designated city in a
// city-level question) and the highlight layer redraws the whole entity geometry — so every disconnected polygon of
// that unit lights up together, in the main panel and in every inset.
//
// Zoom: the d3-zoom behaviour is created once per *layout* (size + prefectures), never on ordinary re-renders, and the
// current transform is kept in a ref, so hovering (which re-renders parents for tooltips) can never reset the zoom.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath, type GeoProjection } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import 'd3-transition';
import type { UnitGeometry, AreaFeature } from '../data/geometry';
import { entityFeature } from '../data/geometry';
import { PREF_INSETS, PREF_MOSAIC, type Inset, type Mosaic } from '../geo/insets';
import { useApp } from '../app/context';
import { layoutLabels, textWidth, type LabelInput, type PlacedLabel } from '../geo/labels';

export type HighlightKind = 'hover' | 'selected' | 'target' | 'correct' | 'wrong' | 'reveal';
export interface Highlight {
  code: string;
  kind: HighlightKind;
}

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
  /** 'fit' (default) zooms to the codes; 'pan' keeps the zoom level and only recentres when off-screen */
  focus?: { codes: string[]; key: string; maxZoom?: number; mode?: 'fit' | 'pan' };
  hint?: { lon: number; lat: number; rKm: number } | null;
  showWardBoundaries?: boolean;
  className?: string;
  /** keep the island boxes of a mosaic layout visible even if the user has hidden them (e.g. the question is about an island) */
  forceIslands?: boolean;
  /** smallest zoom factor (default 1 = the fitted view); below 1 lets the user zoom out past the fit */
  minZoom?: number;
  /** surrounding prefectures drawn darkened under the map for context (not clickable) */
  context?: Map<string, AreaFeature> | null;
}

interface Panel {
  id: string;
  title?: { ja: string; en: string };
  rect: [number, number, number, number]; // x, y, w, h
  proj: GeoProjection;
  codes: string[];
  inset: boolean;
  /** part of a mosaic layout (box hides while the mainland is zoomed in; title names the municipality) */
  mosaic?: boolean;
  /** main panel of a mosaic: pixels per km at zoom 1, and where to draw the scale bar */
  scaleBar?: { x: number; y: number; km: number; pxPerKm: number };
}

const bboxFeature = (b: [number, number, number, number]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'MultiPoint' as const, coordinates: [[b[0], b[1]], [b[2], b[3]], [b[0], b[3]], [b[2], b[1]]] },
});
const intersects = (a: number[], b: number[]) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Arrange inset frames: large/medium frames stacked, small frames sharing a grid row. */
function layoutInsets(insets: Inset[], area: [number, number, number, number], vertical: boolean): [number, number, number, number][] {
  const [ax, ay, aw, ah] = area;
  const gap = 8;
  const big = insets.filter((i) => i.size !== 's');
  const small = insets.filter((i) => i.size === 's');
  const rects = new Map<Inset, [number, number, number, number]>();
  if (vertical) {
    // right-hand column
    const cols = Math.min(3, Math.max(1, small.length));
    const rows = Math.ceil(small.length / cols);
    const cell = (aw - gap * (cols + 1)) / cols;
    const smallH = rows ? Math.min(cell * 0.9, ah * 0.32) : 0;
    const smallBlock = rows ? rows * (smallH + gap) : 0;
    const bigH = ah - smallBlock - gap;
    const wsum = big.reduce((s, i) => s + (i.size === 'l' ? 3 : 2), 0);
    let y = ay + gap;
    for (const i of big) {
      const h = (bigH - gap * (big.length - 1)) * ((i.size === 'l' ? 3 : 2) / wsum);
      rects.set(i, [ax + gap, y, aw - gap * 2, h]);
      y += h + gap;
    }
    small.forEach((i, k) => {
      const r = Math.floor(k / cols), c = k % cols;
      const inRow = Math.min(cols, small.length - r * cols);
      const cw = (aw - gap * (inRow + 1)) / inRow;
      rects.set(i, [ax + gap + c * (cw + gap), y + r * (smallH + gap), cw, smallH]);
    });
  } else {
    // bottom band: big frames side by side on the left, small frames in a grid on the right
    const bigW = big.length ? aw * 0.5 : 0;
    const wsum = big.reduce((s, i) => s + (i.size === 'l' ? 3 : 2), 0);
    let x = ax + gap;
    for (const i of big) {
      const w = (bigW - gap * big.length) * ((i.size === 'l' ? 3 : 2) / wsum);
      rects.set(i, [x, ay + gap, w, ah - gap * 2]);
      x += w + gap;
    }
    const sw = aw - bigW - gap;
    const cols = Math.min(3, Math.max(1, small.length));
    const rows = Math.ceil(small.length / cols);
    small.forEach((i, k) => {
      const r = Math.floor(k / cols), c = k % cols;
      const cw = (sw - gap * cols) / cols, chh = (ah - gap * (rows + 1)) / Math.max(1, rows);
      rects.set(i, [ax + bigW + gap + c * (cw + gap), ay + gap + r * (chh + gap), cw, chh]);
    });
  }
  return insets.map((i) => rects.get(i)!);
}

export function AtlasMap(props: AtlasMapProps) {
  const { db, settings, setSettings } = useApp();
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

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width > 10 && height > 10) setSize((s) => (s && s.w === Math.round(width) && s.h === Math.round(height) ? s : { w: Math.round(width), h: Math.round(height) }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // stable keys: callers may pass fresh arrays every render
  const prefKey = props.prefCodes.join(',');
  const drawKey = props.drawCodes?.join(',') ?? '';
  const drawCodes = useMemo(() => props.drawCodes ?? [...props.geometry.units.keys()], [drawKey, props.geometry]); // eslint-disable-line react-hooks/exhaustive-deps
  // island boxes (Tokyo's mosaic layout): shown unless the user hid them with the 島 button
  const hasMosaic = !prefKey.includes(',') && !!PREF_MOSAIC[prefKey];
  const islandsShown = !hasMosaic || settings.showIslands || !!props.forceIslands;

  // ---------- panels & projections ----------
  const panels = useMemo<Panel[] | null>(() => {
    if (!size) return null;
    const { w, h } = size;
    const insets: Inset[] = [];
    const insetOnly = new Set<string>();
    for (const p of prefKey.split(',')) {
      const cfg = PREF_INSETS[p];
      if (!cfg) continue;
      insets.push(...cfg.insets);
      cfg.insetOnly.forEach((c) => insetOnly.add(c));
    }
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of drawCodes) {
      const u = db.unit(c);
      if (!u || insetOnly.has(c) || u.kind === 'unassigned') continue;
      b = [Math.min(b[0], u.bbox[0]), Math.min(b[1], u.bbox[1]), Math.max(b[2], u.bbox[2]), Math.max(b[3], u.bbox[3])];
    }
    const mosaic = prefKey.includes(',') ? undefined : PREF_MOSAIC[prefKey];
    if (mosaic && islandsShown) return buildMosaic(mosaic, w, h, b as [number, number, number, number], drawCodes, db);
    if (mosaic) {
      // islands hidden: the mainland alone fills the map (island municipalities aren't drawn)
      const pad = Math.min(36, Math.min(w, h) * 0.06);
      const proj = geoMercator().fitExtent(
        [
          [pad, pad],
          [w - pad, h - pad],
        ],
        bboxFeature(b as [number, number, number, number]) as any
      );
      return [{ id: 'main', rect: [0, 0, w, h], proj, codes: drawCodes.filter((c) => !insetOnly.has(c)), inset: false }];
    }
    const vertical = w >= 720;
    const colW = insets.length && vertical ? Math.max(240, Math.min(400, w * 0.34)) : 0;
    const rowH = insets.length && !vertical ? Math.min(240, h * 0.36) : 0;
    const mainRect: Panel['rect'] = [0, 0, w - colW, h - rowH];
    const pad = Math.min(36, Math.min(mainRect[2], mainRect[3]) * 0.06);
    const mainProj = geoMercator().fitExtent(
      [
        [mainRect[0] + pad, mainRect[1] + pad],
        [mainRect[0] + mainRect[2] - pad, mainRect[1] + mainRect[3] - pad],
      ],
      bboxFeature(b as [number, number, number, number]) as any
    );
    const out: Panel[] = [{ id: 'main', rect: mainRect, proj: mainProj, codes: drawCodes, inset: false }];
    const area: [number, number, number, number] = vertical ? [w - colW, 0, colW, h] : [0, h - rowH, w, rowH];
    const rects = layoutInsets(insets, area, vertical);
    insets.forEach((ins, i) => {
      const rect = rects[i];
      const tpad = 18;
      const proj = geoMercator()
        .fitExtent(
          [
            [rect[0] + 8, rect[1] + tpad],
            [rect[0] + rect[2] - 8, rect[1] + rect[3] - 8],
          ],
          bboxFeature(ins.bbox) as any
        )
        .clipExtent([
          [rect[0], rect[1]],
          [rect[0] + rect[2], rect[1] + rect[3]],
        ]);
      const codes = drawCodes.filter((c) => {
        const u = db.unit(c);
        return u && intersects(u.bbox, ins.bbox);
      });
      out.push({ id: ins.id, title: { ja: ins.ja, en: ins.en }, rect, proj, codes, inset: true });
    });
    return out;
  }, [size, drawCodes, prefKey, db, islandsShown]);

  // ---------- zoom (re-created only when the layout itself changes) ----------
  const layoutKey = panels ? `${size!.w}x${size!.h}|${prefKey}|${drawKey}|${islandsShown}` : '';
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !panels) return;
    const main = panels[0].rect;
    const minK = props.minZoom ?? 1;
    // when zooming out past the fit is allowed, give the pan area matching slack
    const slack = minK < 1 ? 0.25 + (1 / minK - 1) / 2 : 0.25;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([minK, 60])
      .translateExtent([
        [main[0] - main[2] * slack, main[1] - main[3] * slack],
        [main[0] + main[2] * (1 + slack), main[1] + main[3] * (1 + slack)],
      ])
      // Only real gestures zoom: wheel, primary-button drag, touch. Never pointer moves, never other buttons.
      .filter((ev: any) => {
        if (ev.type === 'wheel' || ev.type === 'mousedown' || ev.type === 'touchstart' || ev.type === 'pointerdown' || ev.type === 'dblclick') {
          const r = svg.getBoundingClientRect();
          const x = (ev.touches?.[0]?.clientX ?? ev.clientX) - r.left, y = (ev.touches?.[0]?.clientY ?? ev.clientY) - r.top;
          if (x > main[0] + main[2] || y > main[1] + main[3]) return false;
        }
        if (ev.type === 'dblclick') return false; // double-click is used for selecting, not zooming
        // gestures that start inside a visible inset box never pan/zoom the mainland
        if ((ev.target as Element)?.closest?.('.panel.inset:not(.hidden)')) return false;
        return (!ev.ctrlKey || ev.type === 'wheel') && !ev.button;
      })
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
    // a new layout (resize / different prefectures) starts from the full view; anything else keeps the zoom
    const fresh = layoutKeyRef.current.split('|').slice(1).join('|') !== layoutKey.split('|').slice(1).join('|');
    const start = fresh ? zoomIdentity : tRef.current;
    layoutKeyRef.current = layoutKey;
    select(svg).call(z.transform, start);
    return () => {
      select(svg).on('.zoom', null);
    };
  }, [layoutKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomBy = (f: number) => {
    const svg = svgRef.current;
    if (svg && zoomRef.current) select(svg).transition().duration(animMs / 2).call(zoomRef.current.scaleBy, f);
  };
  const resetZoom = () => {
    const svg = svgRef.current;
    if (svg && zoomRef.current) select(svg).transition().duration(animMs).call(zoomRef.current.transform, zoomIdentity);
  };

  // focus on codes — only when the focus key changes (never as a side effect of hover re-renders)
  useEffect(() => {
    if (!props.focus || !panels || !svgRef.current || !zoomRef.current) return;
    // no codes = show the whole map exactly as laid out (all panels / island boxes)
    if (props.focus.codes.length === 0) {
      select(svgRef.current).transition().duration(animMs).call(zoomRef.current.transform, zoomIdentity);
      return;
    }
    const main = panels[0];
    const path = geoPath(main.proj);
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of props.focus.codes) {
      const f = entityFeature(props.geometry, c);
      if (!f) continue;
      const [[x0, y0], [x1, y1]] = path.bounds(f as any);
      if (!isFinite(x0)) continue;
      b = [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)];
    }
    if (!isFinite(b[0])) return;
    const [mx, my, mw, mh] = main.rect;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    if (props.focus.mode === 'pan') {
      // units shown in their own inset/island box are highlighted there; never pan the mainland away to them
      const insetOnly = new Set(prefKey.split(',').flatMap((p) => PREF_INSETS[p]?.insetOnly ?? []));
      if (props.focus.codes.every((c) => insetOnly.has(c))) return;
      // selection: keep the user's zoom level; only pan if the unit's centre is outside the view
      const cur = tRef.current;
      const sx = cur.applyX(cx), sy = cur.applyY(cy);
      if (sx > mx + 20 && sx < mx + mw - 20 && sy > my + 20 && sy < my + mh - 20) return;
      const t = zoomIdentity.translate(mx + mw / 2 - cur.k * cx, my + mh / 2 - cur.k * cy).scale(cur.k);
      select(svgRef.current).transition().duration(animMs).call(zoomRef.current.transform, t);
      return;
    }
    const bw = Math.max(b[2] - b[0], 4), bh = Math.max(b[3] - b[1], 4);
    const k = Math.max(1, Math.min(props.focus.maxZoom ?? 12, 0.8 / Math.max(bw / mw, bh / mh)));
    const t = zoomIdentity.translate(mx + mw / 2 - k * cx, my + mh / 2 - k * cy).scale(k);
    select(svgRef.current).transition().duration(animMs).call(zoomRef.current.transform, t);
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
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return; // was a drag
    props.onSelect?.(codeFromEvent(e));
  };

  // ---------- highlights ----------
  const highlights = useMemo(() => {
    const list = [...(props.highlights ?? [])];
    if (hovered && props.hover !== false && !list.some((h) => h.code === hovered && h.kind !== 'hover')) list.push({ code: hovered, kind: 'hover' });
    return list;
  }, [props.highlights, hovered, props.hover]);

  if (!panels) return <div ref={wrapRef} className={'atlas-map ' + (props.className ?? '')} />;
  const showLabels = props.labels !== 'none' && !!props.labelFor;

  return (
    <div ref={wrapRef} className={'atlas-map ' + (props.className ?? '')}>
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
          {panels.map((p) => (
            <clipPath id={`clip-${p.id}`} key={p.id}>
              <rect x={p.rect[0]} y={p.rect[1]} width={p.rect[2]} height={p.rect[3]} />
            </clipPath>
          ))}
        </defs>
        {panels.map((p) => (
          <g key={p.id} clipPath={`url(#clip-${p.id})`} className={(p.inset ? 'panel inset' : 'panel main') + (p.mosaic && p.inset && transform.k > 1.15 ? ' hidden' : '')}>
            {p.inset && <rect className="inset-bg" x={p.rect[0]} y={p.rect[1]} width={p.rect[2]} height={p.rect[3]} />}
            <g ref={p.inset ? undefined : mainRef} transform={p.inset ? undefined : tRef.current.toString()}>
              {!p.inset && props.context && <ContextLayer panel={p} context={props.context} exclude={prefKey} />}
              <BaseLayer panel={p} geometry={props.geometry} fill={props.fill} showWardBoundaries={props.showWardBoundaries !== false} outlineAlways={!!props.context} />
              <HighlightLayer panel={p} geometry={props.geometry} highlights={highlights} />
              {!p.inset && props.hint && <HintCircle proj={p.proj} {...props.hint} />}
            </g>
            {!p.inset && showLabels && !zooming && <MainLabels panel={p} t={transform} labelFor={props.labelFor!} geometry={props.geometry} />}
            {!p.inset && p.scaleBar && !zooming && (
              <ScaleBar bar={transform.k > 1.15 ? { ...p.scaleBar, x: 60, y: size!.h - 18 } : p.scaleBar} k={transform.k} />
            )}
            {p.inset && (
              <>
                <InsetExtras panel={p} geometry={props.geometry} labelFor={showLabels && !p.mosaic ? props.labelFor : undefined} />
                <rect className="inset-frame" x={p.rect[0] + 0.5} y={p.rect[1] + 0.5} width={p.rect[2] - 1} height={p.rect[3] - 1} />
                <text className={`inset-title${p.mosaic && p.rect[3] > 90 ? ' mosaic-title' : ''}`} x={p.rect[0] + 7} y={p.rect[1] + (p.mosaic && p.rect[3] > 90 ? 20 : 13)}>
                  {settings.lang === 'ja' ? p.title!.ja : p.title!.en}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
      <div className="map-zoom">
        <button onClick={() => zoomBy(1.6)} aria-label="zoom in">＋</button>
        <button onClick={() => zoomBy(1 / 1.6)} aria-label="zoom out">－</button>
        <button onClick={resetZoom} aria-label="reset">⟲</button>
        {hasMosaic && (
          <button
            className={`islands-toggle ${islandsShown ? 'on' : ''}`}
            disabled={!!props.forceIslands}
            aria-pressed={islandsShown}
            title={settings.lang === 'ja' ? (islandsShown ? '島しょ部を隠す' : '島しょ部を表示') : islandsShown ? 'Hide the islands' : 'Show the islands'}
            onClick={() => setSettings({ ...settings, showIslands: !settings.showIslands })}
          >
            島
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- layers ----------
/** Darkened neighbouring prefectures around the studied area (context only: no hover, no clicks). */
const ContextLayer = memo(function ContextLayer({ panel, context, exclude }: { panel: Panel; context: Map<string, AreaFeature>; exclude: string }) {
  const path = useMemo(() => geoPath(panel.proj), [panel.proj]);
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

const BaseLayer = memo(function BaseLayer({ panel, geometry, fill, showWardBoundaries, outlineAlways }: { panel: Panel; geometry: UnitGeometry; fill?: (c: string) => string | undefined; showWardBoundaries: boolean; outlineAlways?: boolean }) {
  const { db } = useApp();
  const path = useMemo(() => geoPath(panel.proj), [panel.proj]);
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
  return (
    <g className="base">
      {paths.map(({ c, d, u }) => (
        <path key={c} d={d} data-code={c} className={`unit kind-${u.kind}${u.northern ? ' northern' : ''}`} style={{ fill: u.kind === 'unassigned' ? 'url(#hatch)' : fill?.(c) ?? toneFor(c) }} />
      ))}
      {showWardBoundaries && aggregates.map(({ c, d }) => <path key={'a' + c} d={d} className="aggregate-outline" />)}
      {(prefOutlines.length > 1 || outlineAlways) && prefOutlines.map(({ c, d }) => <path key={'p' + c} d={d} className="pref-outline" />)}
    </g>
  );
});

/** Subtle paper tones so neighbouring units read as separate areas without strong colour. */
function toneFor(code: string): string {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) >>> 0;
  return `var(--map-tone-${h % 4})`;
}

function HighlightLayer({ panel, geometry, highlights }: { panel: Panel; geometry: UnitGeometry; highlights: Highlight[] }) {
  const path = useMemo(() => geoPath(panel.proj), [panel.proj]);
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

/**
 * Labels for the main panel, laid out in SCREEN space after each zoom so every name is shown at every zoom level.
 * Dense areas get offset labels with leader lines (see geo/labels.ts).
 */
function MainLabels({ panel, t, labelFor, geometry }: { panel: Panel; t: ZoomTransform; labelFor: NonNullable<AtlasMapProps['labelFor']>; geometry: UnitGeometry }) {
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
    const inputs: LabelInput[] = [];
    for (const b of base) {
      const sx = t.applyX(b.x), sy = t.applyY(b.y);
      if (sx < rx - 40 || sy < ry - 20 || sx > rx + rw + 40 || sy > ry + rh + 20) continue;
      inputs.push({ id: b.c, x: sx, y: sy, text: b.text, area: b.area * t.k * t.k });
    }
    // font size adapts to how much land is on screen vs. how much text must fit (every label is still shown)
    const land = Math.min(rw * rh, inputs.reduce((s, i) => s + i.area, 0));
    const textArea1 = inputs.reduce((s, i) => s + textWidth(i.text, 1) * 1.3, 0); // px² per (font px)²
    const fs = Math.max(7.5, Math.min(12.5, Math.sqrt((land * 0.5) / Math.max(1, textArea1))));
    return layoutLabels(inputs, { fontSize: fs, bounds: [rx + 2, ry + 2, rx + rw - 2, ry + rh - 2] });
  }, [base, t, panel.rect]);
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

/** Labels and enlarged hit targets for tiny islands in inset frames (so a 1 km² island is still easy to pick). */
function InsetExtras({ panel, geometry, labelFor }: { panel: Panel; geometry: UnitGeometry; labelFor?: AtlasMapProps['labelFor'] }) {
  const { db } = useApp();
  const items = useMemo(() => {
    const path = geoPath(panel.proj);
    const out: { c: string; x: number; y: number; small: boolean; text: string | null }[] = [];
    for (const c of panel.codes) {
      const f = geometry.units.get(c);
      const u = db.unit(c);
      if (!f || !u) continue;
      const [[x0, y0], [x1, y1]] = path.bounds(f as any);
      if (!isFinite(x0) || x1 < panel.rect[0] || y1 < panel.rect[1]) continue;
      const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
      const small = x1 - x0 < 14 && y1 - y0 < 14;
      const l = labelFor?.(c);
      out.push({ c, x, y, small, text: l ? l.text : null });
    }
    return out;
  }, [panel, geometry, db, labelFor]);
  const labels = useMemo(() => {
    const [rx, ry, rw, rh] = panel.rect;
    const inputs: LabelInput[] = items.filter((it) => it.text).map((it) => ({ id: it.c, x: it.x, y: it.y + (it.small ? 13 : 0), text: it.text!, area: it.small ? 0 : 1 }));
    return layoutLabels(inputs, { fontSize: 10, bounds: [rx + 2, ry + 16, rx + rw - 2, ry + rh - 2] });
  }, [items, panel.rect]);
  return (
    <g className="inset-extras">
      {items.map((it) => (it.small ? <circle key={'h' + it.c} className="hit-target" data-code={it.c} cx={it.x} cy={it.y} r={9} /> : null))}
      {labels.map((l) => (l.leader ? <line key={'l' + l.id} className="leader" x1={l.ax} y1={l.ay} x2={l.lx} y2={l.ly} /> : null))}
      {labels.map((l) => (
        <text key={'t' + l.id} className="map-label inset-label" x={l.x} y={l.y}>
          {l.text}
        </text>
      ))}
    </g>
  );
}

/**
 * Mosaic layout (see geo/insets.ts): the virtual canvas is scaled into the available area; the mainland is fitted
 * into its region, and island boxes use the SAME projection scale (so their sizes are comparable, as on the
 * reference map) centred on each island; remote boxes fit their own bbox.
 */
function buildMosaic(m: Mosaic, w: number, h: number, mainBbox: [number, number, number, number], drawCodes: string[], db: ReturnType<typeof useApp>['db']): Panel[] {
  const [cw, ch] = m.canvas;
  const f = Math.min(w / cw, h / ch);
  const ox = (w - cw * f) / 2, oy = (h - ch * f) / 2;
  const R = (r: [number, number, number, number]): [number, number, number, number] => [ox + r[0] * f, oy + r[1] * f, r[2] * f, r[3] * f];
  // island boxes hug the left edge when the window is wider than the layout (the mainland stays centred)
  const oxB = Math.min(ox, 10);
  const RB = (r: [number, number, number, number]): [number, number, number, number] => [oxB + r[0] * f, oy + r[1] * f, r[2] * f, r[3] * f];
  const ml = R(m.mainland);
  const pad = 10 * f;
  const mainProj = geoMercator().fitExtent(
    [
      [ml[0] + pad, ml[1] + pad],
      [ml[0] + ml[2] - pad, ml[1] + ml[3] - pad],
    ],
    bboxFeature(mainBbox) as any
  );
  // px per km at the centre latitude of the mainland
  const lat = (mainBbox[1] + mainBbox[3]) / 2;
  const a = mainProj([139.5, lat])!, b2 = mainProj([139.5 + 1 / (111.32 * Math.cos((lat * Math.PI) / 180)), lat])!;
  const pxPerKm = Math.abs(b2[0] - a[0]);
  const out: Panel[] = [
    { id: 'main', rect: [0, 0, w, h], proj: mainProj, codes: drawCodes, inset: false, scaleBar: { x: ox + m.scaleBar.x * f, y: oy + m.scaleBar.y * f, km: m.scaleBar.km, pxPerKm } },
  ];
  for (const box of m.boxes) {
    const rect = RB(box.rect);
    let proj: GeoProjection;
    let bbox: [number, number, number, number];
    if (box.anchor) {
      const at = box.at ?? [0.5, 0.55];
      proj = geoMercator()
        .scale(mainProj.scale())
        .center(box.anchor)
        .translate([rect[0] + rect[2] * at[0], rect[1] + rect[3] * at[1]]);
      // lon/lat extent visible in this box
      const tl = proj.invert!([rect[0], rect[1]])!, br = proj.invert!([rect[0] + rect[2], rect[1] + rect[3]])!;
      bbox = [tl[0], br[1], br[0], tl[1]];
    } else {
      bbox = box.fit!;
      proj = geoMercator().fitExtent(
        [
          [rect[0] + 6, rect[1] + 16],
          [rect[0] + rect[2] - 6, rect[1] + rect[3] - 5],
        ],
        bboxFeature(bbox) as any
      );
    }
    proj.clipExtent([
      [rect[0], rect[1]],
      [rect[0] + rect[2], rect[1] + rect[3]],
    ]);
    const codes = drawCodes.filter((c) => {
      const u = db.unit(c);
      return u && intersects(u.bbox, bbox);
    });
    out.push({ id: box.id, title: { ja: box.ja, en: box.en }, rect, proj, codes, inset: true, mosaic: true });
  }
  return out;
}

function ScaleBar({ bar, k }: { bar: NonNullable<Panel['scaleBar']>; k: number }) {
  // pick a round length that is 80–220 px long at the current zoom
  const steps = [1, 2, 5, 10, 20, 50];
  const km = steps.find((s) => s * bar.pxPerKm * k >= 80) ?? 50;
  const len = km * bar.pxPerKm * k;
  return (
    <g className="scale-bar" transform={`translate(${bar.x},${bar.y})`}>
      <rect x={0} y={-4} width={len} height={4} />
      <text x={len} y={-9} textAnchor="end">
        {km} km
      </text>
    </g>
  );
}