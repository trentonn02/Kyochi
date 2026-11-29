// Builds public/data/rail.json (the Travel Log's railway overlay) from 国土数値情報 鉄道データ (N02).
//
//   node scripts/build-rail.mjs <folder with N02-xx_RailroadSection.geojson and N02-xx_Station.geojson>
//
// Download: https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html (JPGIS2.1 zip, UTF-8 GeoJSON inside)
// Source credit (shown in the app): 「国土数値情報（鉄道データ）」（国土交通省）を加工して作成
//
// Output (compact; ~1/20 of the source):
//   { source, lines: [{ n: line name, o: operator, t: 1 新幹線 | 2 JR在来線 | 3 公営 | 4 民鉄 | 5 第三セクター,
//                       p: [polyline, …] }],                 polyline = delta-encoded ints of 1e-4° (x,y,x,y,…)
//     stations: [[x, y, nameIndex, t], …], names: [...] }    station x/y also in 1e-4° (not delta-encoded)
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/build-rail.mjs <N02 UTF-8 folder>');
const find = (suffix) => {
  const f = fs.readdirSync(dir).find((n) => n.endsWith(suffix));
  if (!f) throw new Error('missing *' + suffix + ' in ' + dir);
  return path.join(dir, f);
};
const sections = JSON.parse(fs.readFileSync(find('_RailroadSection.geojson'), 'utf8')).features;
const stationsIn = JSON.parse(fs.readFileSync(find('_Station.geojson'), 'utf8')).features;

const Q = 1e4; // 1e-4° ≈ 10 m
const TOL = 0.00025; // Douglas–Peucker tolerance in degrees (≈ 25 m): invisible even at the closest zoom

function simplify(pts, tol) {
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

function encode(pts) {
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

const lines = new Map();
let inPts = 0, outPts = 0;
for (const f of sections) {
  const p = f.properties;
  const key = `${p.N02_002}|${p.N02_004}|${p.N02_003}`;
  let l = lines.get(key);
  if (!l) lines.set(key, (l = { n: p.N02_003, o: p.N02_004, t: Number(p.N02_002), p: [] }));
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const part of parts) {
    inPts += part.length;
    const s = simplify(part, TOL);
    const e = encode(s);
    if (e.length >= 4) {
      l.p.push(e);
      outPts += e.length / 2;
    }
  }
}

// stations: one point per station (the middle of its platform line), deduplicated by name + line
const names = [], nameIdx = new Map(), seen = new Set(), stations = [];
for (const f of stationsIn) {
  const p = f.properties;
  const c = f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates.flat();
  const [x, y] = c[Math.floor(c.length / 2)];
  const k = `${p.N02_005}|${p.N02_003}|${p.N02_004}`;
  if (seen.has(k)) continue;
  seen.add(k);
  if (!nameIdx.has(p.N02_005)) nameIdx.set(p.N02_005, names.push(p.N02_005) - 1);
  stations.push([Math.round(x * Q), Math.round(y * Q), nameIdx.get(p.N02_005), Number(p.N02_002)]);
}

const out = {
  source: '「国土数値情報（鉄道データ）」（国土交通省）を加工して作成',
  lines: [...lines.values()].filter((l) => l.p.length).sort((a, b) => a.t - b.t),
  stations,
  names,
};
const file = new URL('../public/data/rail.json', import.meta.url);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`${out.lines.length} lines, ${inPts} → ${outPts} points, ${stations.length} stations, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
