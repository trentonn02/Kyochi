// Screen-space label layout: tries to show EVERY label.
//  1. Labels are placed largest-area first at their anchor (the unit's interior point).
//  2. If that collides, candidate positions on rings around the anchor are tried; offsets further than a small
//     distance get a leader line back to the anchor.
//  3. If no free position exists, the label is still placed at the least-crowded candidate (shown, never dropped).
// Width estimates distinguish CJK (≈1 em/char) from Latin (≈0.56 em/char), so English names are not over-penalised.

export interface LabelInput {
  id: string;
  x: number; // anchor, screen px
  y: number;
  text: string;
  area: number; // on-screen area (px²) — priority
}
export interface PlacedLabel {
  id: string;
  text: string;
  x: number; // text centre
  y: number;
  ax: number;
  ay: number;
  leader: boolean;
  lx: number; // leader end (on label box edge)
  ly: number;
  fontSize: number;
}

export function textWidth(text: string, fs: number): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c > 0x2e80) w += fs;
    else if (/[A-Z]/.test(ch)) w += fs * 0.66;
    else if (ch === ' ') w += fs * 0.28;
    else w += fs * 0.52;
  }
  return w + 4;
}

type Box = [number, number, number, number];
const CELL = 48;

export function layoutLabels(inputs: LabelInput[], opts: { fontSize: number; bounds: Box }): PlacedLabel[] {
  const fs = opts.fontSize;
  const [bx0, by0, bx1, by1] = opts.bounds;
  const grid = new Map<string, Box[]>();
  const keys = (b: Box) => {
    const out: string[] = [];
    for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[2] / CELL); i++) for (let j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++) out.push(i + ',' + j);
    return out;
  };
  const overlaps = (b: Box) => {
    let n = 0;
    for (const k of keys(b)) for (const o of grid.get(k) ?? []) if (o[0] < b[2] && o[2] > b[0] && o[1] < b[3] && o[3] > b[1]) n++;
    return n;
  };
  const add = (b: Box) => {
    for (const k of keys(b)) {
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push(b);
    }
  };
  // anchors themselves are kept clear by small boxes so offset labels don't cover other units' anchor dots
  const sorted = [...inputs].sort((a, b) => b.area - a.area);
  const out: PlacedLabel[] = [];
  const h = fs + 3;
  const angles = Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2);
  const radii = [0.9, 1.6, 2.4, 3.4, 4.6, 6, 7.6, 9.5].map((r) => r * h);
  for (const it of sorted) {
    const w = textWidth(it.text, fs);
    const boxAt = (cx: number, cy: number): Box => [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    const inBounds = (b: Box) => b[0] >= bx0 && b[2] <= bx1 && b[1] >= by0 && b[3] <= by1;
    let best: { cx: number; cy: number; score: number; r: number } | null = null;
    const tryAt = (cx: number, cy: number, r: number) => {
      const b = boxAt(cx, cy);
      if (!inBounds(b) && r > 0) return false;
      const n = overlaps(b);
      const score = n * 1000 + r;
      if (!best || score < best.score) best = { cx, cy, score, r };
      return n === 0;
    };
    let done = tryAt(it.x, it.y, 0);
    for (const r of radii) {
      if (done) break;
      // prefer horizontal-ish placements (easier to read), then the rest
      const order = [...angles].sort((a, b) => Math.abs(Math.sin(a)) - Math.abs(Math.sin(b)));
      for (const a of order) {
        if (tryAt(it.x + Math.cos(a) * (r + w / 2 - h / 2), it.y + Math.sin(a) * r, r)) {
          done = true;
          break;
        }
      }
    }
    const p = best ?? { cx: it.x, cy: it.y, score: 0, r: 0 };
    const b = boxAt(p.cx, p.cy);
    add(b);
    const leader = p.r > h * 1.2;
    // leader ends at the nearest point of the label box
    const lx = Math.max(b[0], Math.min(it.x, b[2]));
    const ly = Math.max(b[1], Math.min(it.y, b[3]));
    out.push({ id: it.id, text: it.text, x: p.cx, y: p.cy, ax: it.x, ay: it.y, leader, lx, ly, fontSize: fs });
  }
  return out;
}
