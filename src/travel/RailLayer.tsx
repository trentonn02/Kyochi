// Draws the railway overlay: SVG for the prefecture/region map (AtlasMap), canvas for the national map.
// Widths are screen pixels at any zoom; shinkansen on top and strongest, minor lines faint.
import { memo, useMemo } from 'react';
import { geoPath, type GeoProjection } from 'd3-geo';
import { RAIL_ORDER, type RailData, type RailLine, type RailStation, type RailType } from './rail';
import type { Highway, HighwayData, HighwayJoint, HighwayKind } from './highways';

export const RAIL_STYLE: Record<RailType, { color: string; width: number; casing?: string }> = {
  1: { color: '#2f4560', width: 2.6, casing: 'rgba(255,253,246,0.9)' }, // 新幹線
  2: { color: '#4d4840', width: 1.5 }, // JR在来線
  3: { color: '#7a7366', width: 1.1 }, // 公営
  4: { color: '#7a7366', width: 1.1 }, // 民鉄
  5: { color: '#6d6556', width: 1.2 }, // 第三セクター
};

/** SVG overlay for AtlasMap (memoized: hover re-renders of the page don't rebuild thousands of paths). */
export const RailSvg = memo(function RailSvg({ proj, k, lines, stations }: { proj: GeoProjection; k: number; lines: RailLine[]; stations: RailStation[] }) {
  const paths = useMemo(() => {
    const gp = geoPath(proj);
    return RAIL_ORDER.flatMap((t) => lines.filter((l) => l.type === t).map((l) => ({ t, key: `${l.type}|${l.operator}|${l.name}`, d: gp(l.geometry) ?? '' })));
  }, [proj, lines]);
  const dots = useMemo(() => stations.map((s) => ({ s, xy: proj([s.lon, s.lat]) })).filter((d): d is { s: RailStation; xy: [number, number] } => !!d.xy), [proj, stations]);
  return (
    <g className="rail-layer">
      {paths.map(({ t, key, d }) => {
        const st = RAIL_STYLE[t];
        return (
          <g key={key}>
            {st.casing && <path d={d} fill="none" stroke={st.casing} strokeWidth={st.width + 2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />}
            <path d={d} fill="none" stroke={st.color} strokeWidth={st.width} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        );
      })}
      {/* stations once zoomed in (a whole region at once would be a carpet of dots) */}
      {k >= 2 &&
        dots.map(({ s, xy }, i) => (
          <circle key={i} cx={xy[0]} cy={xy[1]} r={(s.type === 1 ? 3.4 : 2.3) / k} fill="#fffdf6" stroke={RAIL_STYLE[s.type].color} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
    </g>
  );
});

// ---------------- expressways (国土数値情報 N06) ----------------
export const HIGHWAY_STYLE: Record<HighwayKind, { color: string; width: number }> = {
  1: { color: '#3f8a4f', width: 2.6 }, // 高速自動車国道
  2: { color: '#5c9a5f', width: 2 }, // 自動車専用道路・有料道路
  3: { color: '#5c9a5f', width: 2 },
  4: { color: '#3f8a4f', width: 2.6 }, // 本四連絡道路
  5: { color: '#6a9f6c', width: 1.8 }, // 都市高速
  6: { color: '#5c9a5f', width: 2 },
};
const HIGHWAY_CASING = 'rgba(255,253,246,0.85)';
const HIGHWAY_ORDER: HighwayKind[] = [6, 5, 3, 2, 4, 1];

export const HighwaySvg = memo(function HighwaySvg({ proj, k, lines, joints }: { proj: GeoProjection; k: number; lines: Highway[]; joints: HighwayJoint[] }) {
  const paths = useMemo(() => {
    const gp = geoPath(proj);
    return HIGHWAY_ORDER.flatMap((kind) => lines.filter((l) => l.kind === kind).map((l) => ({ kind, key: `${l.kind}|${l.name}`, d: gp(l.geometry) ?? '' })));
  }, [proj, lines]);
  const dots = useMemo(() => joints.map((j) => ({ j, xy: proj([j.lon, j.lat]) })).filter((d): d is { j: HighwayJoint; xy: [number, number] } => !!d.xy), [proj, joints]);
  return (
    <g className="highway-layer">
      {paths.map(({ kind, key, d }) => {
        const st = HIGHWAY_STYLE[kind];
        return (
          <g key={key}>
            <path d={d} fill="none" stroke={HIGHWAY_CASING} strokeWidth={st.width + 2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
            <path d={d} fill="none" stroke={st.color} strokeWidth={st.width} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        );
      })}
      {/* interchanges (circles) and junctions (squares) once zoomed in; SA/PA left out */}
      {k >= 2 &&
        dots.map(({ j, xy }, i) => {
          if (j.kind === 4) return null;
          const r = (j.kind === 3 ? 3.2 : 2.6) / k;
          return j.kind === 3 ? (
            <rect key={i} x={xy[0] - r} y={xy[1] - r} width={r * 2} height={r * 2} fill="#fffdf6" stroke="#3f8a4f" strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
          ) : (
            <circle key={i} cx={xy[0]} cy={xy[1]} r={r} fill="#fffdf6" stroke="#3f8a4f" strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
          );
        })}
    </g>
  );
});

export function highwayCanvasDrawer(d: HighwayData): (ctx: CanvasRenderingContext2D, proj: GeoProjection, k: number) => void {
  const cache = new WeakMap<GeoProjection, Map<HighwayKind, Path2D>>();
  return (ctx, proj, k) => {
    let byKind = cache.get(proj);
    if (!byKind) {
      byKind = new Map();
      const gp = geoPath(proj);
      for (const kind of HIGHWAY_ORDER) {
        const p = new Path2D();
        for (const l of d.lines) if (l.kind === kind) p.addPath(new Path2D(gp(l.geometry) ?? ''));
        byKind.set(kind, p);
      }
      cache.set(proj, byKind);
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const scale = Math.min(1, 0.45 + k * 0.12);
    for (const kind of HIGHWAY_ORDER) {
      const st = HIGHWAY_STYLE[kind];
      const path = byKind.get(kind)!;
      ctx.strokeStyle = HIGHWAY_CASING;
      ctx.lineWidth = ((st.width + 2) * scale) / k;
      ctx.stroke(path);
      ctx.strokeStyle = st.color;
      ctx.lineWidth = (st.width * scale) / k;
      ctx.stroke(path);
    }
  };
}

/** Canvas overlay for the national map: Path2Ds cached per projection; minor lines only once zoomed in. */
export function railCanvasDrawer(d: RailData): (ctx: CanvasRenderingContext2D, proj: GeoProjection, k: number) => void {
  const cache = new WeakMap<GeoProjection, Map<RailType, Path2D>>();
  return (ctx, proj, k) => {
    let byType = cache.get(proj);
    if (!byType) {
      byType = new Map();
      const gp = geoPath(proj);
      for (const t of RAIL_ORDER) {
        const p = new Path2D();
        for (const l of d.lines) if (l.type === t) p.addPath(new Path2D(gp(l.geometry) ?? ''));
        byType.set(t, p);
      }
      cache.set(proj, byType);
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const t of RAIL_ORDER) {
      if (t !== 1 && t !== 2 && k < 3) continue;
      const st = RAIL_STYLE[t];
      const scale = Math.min(1, 0.45 + k * 0.12); // thinner when the whole country is in view
      const path = byType.get(t)!;
      if (st.casing) {
        ctx.strokeStyle = st.casing;
        ctx.lineWidth = ((st.width + 2) * scale) / k;
        ctx.stroke(path);
      }
      ctx.strokeStyle = st.color;
      ctx.lineWidth = (st.width * scale) / k;
      ctx.stroke(path);
    }
  };
}
