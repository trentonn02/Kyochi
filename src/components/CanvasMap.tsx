// Canvas map for many units (national statistics). One Path2D per administrative code (all of its polygons),
// so hit-testing any island returns the same code and fills are shared by all its parts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { geoPath, type GeoProjection } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom';
import type { AreaFeature } from '../data/geometry';
import { nationalProjection } from '../geo/projection';
import { useWater } from '../geo/water';

interface Props {
  units: Map<string, AreaFeature>;
  prefs: Map<string, AreaFeature>;
  fill: (code: string) => string;
  /** map-level code → entity (e.g. ward → designated city) */
  resolve?: (code: string) => string | null;
  /** entity → map codes to outline */
  expand?: (entity: string) => string[];
  selected?: string | null;
  onHover?: (entity: string | null, client?: { x: number; y: number }) => void;
  onSelect?: (entity: string | null) => void;
  bbox?: [number, number, number, number];
  version?: number;
  /** small dots drawn on top (lon/lat), e.g. places with travel notes */
  markers?: [number, number][];
  /** draw the borders between municipalities (default true); prefecture borders are always drawn */
  unitOutlines?: boolean;
  /** extra drawing above the municipalities; the context is already in map coordinates (zoom k applied) */
  overlay?: (ctx: CanvasRenderingContext2D, proj: GeoProjection, k: number) => void;
  /** place names: shown once a place is zoomed in far enough for its name to fit, never overlapping */
  labelFor?: (code: string) => { text: string; lon: number; lat: number } | null;
}

export function CanvasMap(p: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [t, setT] = useState<ZoomTransform>(zoomIdentity);
  const [hover, setHover] = useState<string | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    // ignore a collapsed (hidden) container: keep the last real size instead of fitting the map into nothing
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      if (w > 10 && h > 10) setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);

  const proj = useMemo<GeoProjection | null>(() => {
    if (!size) return null;
    const b = p.bbox ?? [122.8, 24.0, 146.0, 45.6];
    return nationalProjection().fitExtent(
      [
        [20, 20],
        [size.w - 20, size.h - 20],
      ],
      { type: 'MultiPoint', coordinates: [[b[0], b[1]], [b[2], b[3]], [b[0], b[3]], [b[2], b[1]]] } as any
    );
  }, [size, p.bbox]);

  const paths = useMemo(() => {
    if (!proj) return null;
    const gp = geoPath(proj);
    const items: { code: string; path: Path2D; b: number[] }[] = [];
    p.units.forEach((f, code) => {
      const d = gp(f as any);
      if (!d) return;
      const [[x0, y0], [x1, y1]] = gp.bounds(f as any);
      items.push({ code, path: new Path2D(d), b: [x0, y0, x1, y1] });
    });
    const prefs: Path2D[] = [];
    p.prefs.forEach((f) => {
      const d = gp(f as any);
      if (d) prefs.push(new Path2D(d));
    });
    return { items, prefs, byCode: new Map(items.map((i) => [i.code, i])) };
  }, [proj, p.units, p.prefs]);

  const lakes = useWater();
  const lakePath = useMemo(() => {
    if (!proj || !lakes) return null;
    const gp = geoPath(proj);
    const all = new Path2D();
    for (const l of lakes) {
      const d = gp(l.geometry);
      if (d) all.addPath(new Path2D(d));
    }
    return all;
  }, [proj, lakes]);

  // zoom
  useEffect(() => {
    const c = canvas.current;
    if (!c || !size) return;
    const z = d3zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([1, 40])
      // don't swallow clicks made with a slightly moving pointer (d3's default distance is 0)
      .clickDistance(6)
      .translateExtent([
        [-size.w * 0.2, -size.h * 0.2],
        [size.w * 1.2, size.h * 1.2],
      ])
      .on('zoom', (e) => setT(e.transform));
    select(c).call(z);
    return () => {
      select(c).on('.zoom', null);
    };
  }, [size]);

  // draw
  useEffect(() => {
    const c = canvas.current;
    if (!c || !size || !paths) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(t.k, t.k);
    ctx.lineJoin = 'round';
    for (const it of paths.items) {
      ctx.fillStyle = p.fill(it.code);
      ctx.fill(it.path);
    }
    if (p.unitOutlines !== false) {
      ctx.lineWidth = Math.min(0.5, 0.18 * t.k) / t.k;
      ctx.strokeStyle = 'rgba(120,108,85,0.45)';
      for (const it of paths.items) ctx.stroke(it.path);
    }
    // lakes: scenery over the municipalities (hit-testing below ignores them)
    if (lakePath) {
      const sea = getComputedStyle(canvas.current!).getPropertyValue('--sea').trim() || '#e8ecea';
      ctx.fillStyle = sea;
      ctx.fill(lakePath, 'evenodd');
      ctx.lineWidth = 0.5 / t.k;
      ctx.strokeStyle = 'rgba(79,113,134,0.55)';
      ctx.stroke(lakePath);
    }
    ctx.lineWidth = 0.9 / t.k;
    ctx.strokeStyle = 'rgba(90,80,62,0.8)';
    for (const pp of paths.prefs) ctx.stroke(pp);
    if (p.overlay && proj) {
      ctx.save();
      p.overlay(ctx, proj, t.k);
      ctx.restore();
    }
    const outline = (entity: string, color: string, w: number) => {
      const codes = p.expand?.(entity) ?? [entity];
      ctx.lineWidth = w / t.k;
      ctx.strokeStyle = color;
      for (const code of codes) {
        const it = paths.byCode.get(code);
        if (it) ctx.stroke(it.path);
      }
    };
    if (hover) outline(hover, '#a07a32', 2);
    if (p.selected) outline(p.selected, '#2f4560', 2.4);
    if (p.markers?.length && proj) {
      const r = Math.min(3.2, 1.6 + t.k * 0.12) / t.k;
      ctx.fillStyle = 'rgba(42,40,35,0.85)';
      ctx.strokeStyle = 'rgba(255,253,246,0.95)';
      ctx.lineWidth = 1 / t.k;
      for (const m of p.markers) {
        const xy = proj(m);
        if (!xy) continue;
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
    // names, in screen space: larger places first; a name is drawn only if it fits inside its place's box
    // (roughly) and doesn't overlap a name already drawn
    if (p.labelFor && proj && t.k >= 2) {
      const font = getComputedStyle(canvas.current!).getPropertyValue('--serif-ja').trim() || 'serif';
      ctx.font = `12px ${font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,253,246,0.9)';
      ctx.fillStyle = 'rgba(42,40,35,0.9)';
      const taken: number[][] = [];
      const cands = paths.items
        .map((it) => ({ it, w: (it.b[2] - it.b[0]) * t.k, h: (it.b[3] - it.b[1]) * t.k }))
        .filter((x) => x.w > 24 && x.h > 10)
        .sort((a, b) => b.w * b.h - a.w * a.h);
      for (const { it, w } of cands) {
        if (taken.length > 400) break;
        const l = p.labelFor(it.code);
        if (!l) continue;
        const xy = proj([l.lon, l.lat]);
        if (!xy) continue;
        const x = xy[0] * t.k + t.x, y = xy[1] * t.k + t.y;
        if (x < -40 || y < -10 || x > size.w + 40 || y > size.h + 10) continue;
        const tw = ctx.measureText(l.text).width;
        if (tw > w * 1.15) continue;
        const r = [x - tw / 2 - 2, y - 8, x + tw / 2 + 2, y + 8];
        if (taken.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1])) continue;
        taken.push(r);
        ctx.strokeText(l.text, x, y);
        ctx.fillText(l.text, x, y);
      }
    }
  }, [size, paths, t, hover, p.selected, p.fill, p.version, p.markers, p.overlay, p.unitOutlines, p.labelFor, lakePath]); // eslint-disable-line react-hooks/exhaustive-deps

  const hit = (e: React.MouseEvent): string | null => {
    if (!paths) return null;
    const r = canvas.current!.getBoundingClientRect();
    const x = (e.clientX - r.left - t.x) / t.k, y = (e.clientY - r.top - t.y) / t.k;
    const ctx = canvas.current!.getContext('2d')!;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    let found: string | null = null;
    const pad = 3 / t.k;
    // smallest matching unit wins (enclaves inside larger units)
    let best = Infinity;
    for (const it of paths.items) {
      if (x < it.b[0] - pad || x > it.b[2] + pad || y < it.b[1] - pad || y > it.b[3] + pad) continue;
      if (ctx.isPointInPath(it.path, x, y)) {
        const a = (it.b[2] - it.b[0]) * (it.b[3] - it.b[1]);
        if (a < best) {
          best = a;
          found = it.code;
        }
      }
    }
    ctx.restore();
    return found && p.resolve ? p.resolve(found) : found;
  };

  return (
    <div ref={wrap} className="canvas-map">
      <canvas
        ref={canvas}
        style={{ width: size?.w, height: size?.h }}
        onMouseMove={(e) => {
          if (e.buttons) return;
          const c = hit(e);
          if (c !== hover) setHover(c);
          p.onHover?.(c, { x: e.clientX, y: e.clientY });
        }}
        onMouseLeave={() => {
          setHover(null);
          p.onHover?.(null);
        }}
        onMouseDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
        onClick={(e) => {
          const d = down.current;
          if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
          p.onSelect?.(hit(e));
        }}
      />
    </div>
  );
}
