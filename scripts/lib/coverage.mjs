// Coverage utilities: prove that every source polygon is still represented by its own administrative code
// after simplification, and repair the topology when one was absorbed (tiny enclaves/exclaves).
import { feature } from 'topojson-client';

export function polysOf(topo, objectName = 'units') {
  const m = new Map();
  for (const f of feature(topo, topo.objects[objectName]).features) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    m.set(
      f.properties.code,
      polys.map((p) => {
        let b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const [x, y] of p[0]) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
        return { rings: p, b };
      })
    );
  }
  return m;
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in metres from (x,y) to the unit's geometry (0 if inside), searching only within tolM. */
export function distM(x, y, polys, tolM) {
  const k = Math.cos((y * Math.PI) / 180) * 111320, kl = 110540;
  const tx = tolM / k, ty = tolM / kl;
  let best = Infinity;
  for (const p of polys) {
    if (x < p.b[0] - tx || x > p.b[2] + tx || y < p.b[1] - ty || y > p.b[3] + ty) continue;
    if (inRing(x, y, p.rings[0]) && !p.rings.slice(1).some((h) => inRing(x, y, h))) return 0;
    for (const r of p.rings)
      for (let i = 1; i < r.length; i++) {
        const ax = (r[i - 1][0] - x) * k, ay = (r[i - 1][1] - y) * kl, bx = (r[i][0] - x) * k, by = (r[i][1] - y) * kl;
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
  }
  return best;
}

export function coverage(polyMap, srcPoints, tolM) {
  const miss = [];
  let worst = 0;
  for (const s of srcPoints) {
    const polys = polyMap.get(s.N03_007);
    const d = polys ? distM(s.x, s.y, polys, tolM) : Infinity;
    if (d > 0 && d !== Infinity) worst = Math.max(worst, d);
    if (d > tolM) miss.push({ ...s, d });
  }
  return { miss, worst };
}

/** Append a lon/lat polygon (array of rings) to the geometry with the given code in a quantized topology. */
export function appendPolygon(topo, objectName, code, rings) {
  const geom = topo.objects[objectName].geometries.find((g) => g.properties.code === code);
  if (!geom) throw new Error('no geometry for ' + code);
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcIdx = [];
  // d3-geo / TopoJSON convention: exterior rings clockwise, holes counter-clockwise (planar lon/lat, y up).
  // A wrongly wound ring would be read as "the whole sphere minus this polygon".
  const signed = (r) => {
    let a = 0;
    for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    return a / 2;
  };
  rings = rings.map((r, k) => {
    const cw = signed(r) < 0;
    const wantCw = k === 0;
    return cw === wantCw ? r : [...r].reverse();
  });
  for (const ring of rings) {
    const q = ring.map(([x, y]) => [Math.round((x - tx) / sx), Math.round((y - ty) / sy)]);
    const delta = q.map((p, i) => (i === 0 ? p : [p[0] - q[i - 1][0], p[1] - q[i - 1][1]]));
    topo.arcs.push(delta);
    arcIdx.push([topo.arcs.length - 1]);
  }
  if (geom.type === 'Polygon') {
    geom.type = 'MultiPolygon';
    geom.arcs = [geom.arcs];
  } else if (!geom.type) {
    geom.type = 'MultiPolygon';
    geom.arcs = [];
  }
  geom.arcs.push(arcIdx);
}
