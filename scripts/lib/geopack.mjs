// Shared helpers for the compact line overlays (railways, highways): Douglas–Peucker simplification and
// delta-encoded integer coordinates (1e-4° ≈ 10 m). Decoded by src/travel/overlays.ts.
export const Q = 1e4;

/** Douglas–Peucker in plain degrees (good enough at Japan's latitudes for a visual overlay). */
export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let best = -1, bd = t2;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let d;
      if (len2 === 0) d = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      }
      if (d > bd) (bd = d), (best = i);
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** [[lon,lat],…] → [dx,dy,dx,dy,…] ints (first pair absolute); consecutive duplicates dropped. */
export function encode(pts) {
  const out = [];
  let px = 0, py = 0;
  for (const [x, y] of pts) {
    const qx = Math.round(x * Q), qy = Math.round(y * Q);
    if (out.length && qx === px && qy === py) continue;
    out.push(qx - px, qy - py);
    px = qx;
    py = qy;
  }
  return out;
}

/** The parts of a LineString / MultiLineString geometry. */
export const partsOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.coordinates);
