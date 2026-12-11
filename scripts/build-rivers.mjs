// Builds public/data/rivers.json (rivers drawn on the maps) from 国土数値情報 河川 (W05).
//
//   node scripts/build-rivers.mjs <folder with every W05-xx_yy-g_Stream.shp/.dbf>
//
// Download: 国土数値情報 → 水域 → 河川 (one zip per prefecture, 2006–2009 editions; Shift-JIS shapefiles in JGD2000
// lat/lon). Only the *_Stream.shp/.shx/.dbf files are needed.
// Source credit: 「国土数値情報（河川データ）」（国土交通省）を加工して作成
//
// Fields: W05_001 水系コード, W05_002 河川コード (one per river), W05_003 区間種別 (0 不明, 1 一級河川 直轄区間,
// 2 一級河川 指定区間, 3 二級河川, 4 準用河川, 5–8 その他の区間), W05_004 name.
// Kept: the 一級 and 二級 rivers (1–3) and the few 5–8 sections; 準用・普通河川 and unknown streams (≈ 70% of the
// source) are left out — at map scale they are a fine net of ditches and gullies.
//
// The source cuts every river into short pieces between nodes: the pieces of one river are joined back into long
// polylines (at the shared end points), then simplified.
//
// Output: { source, rivers: [{ n: name, c: class 1 直轄 | 2 指定区間 | 3 二級 | 5 other, l: length km, p: [polyline, …] }] }
// polyline = delta-encoded ints of 1e-4° (x,y,x,y,…) like the other overlays; rivers sorted longest first.
import fs from 'node:fs';
import path from 'node:path';
import { encode, simplify } from './lib/geopack.mjs';
import { readDbf, readShp } from './lib/shapefile.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/build-rivers.mjs <W05 folder>');
const files = fs.readdirSync(dir).filter((n) => /_Stream\.shp$/i.test(n)).sort();
if (!files.length) throw new Error('no *_Stream.shp in ' + dir);

const TOL = 0.0003; // Douglas–Peucker tolerance in degrees (≈ 30 m)
const KEEP = new Set(['1', '2', '3', '5', '6', '7', '8']);
const rank = (c) => (c === '1' ? 1 : c === '2' ? 2 : c === '3' ? 3 : 5);

/** river code → { n, c (best class), pieces } — a river crossing a prefecture line appears in both files */
const rivers = new Map();
let inPts = 0;
for (const f of files) {
  const shapes = readShp(path.join(dir, f));
  const { rows } = readDbf(path.join(dir, f.replace(/\.shp$/i, '.dbf')));
  shapes.forEach((g, i) => {
    const r = rows[i];
    if (!g || !KEEP.has(r.W05_003)) return;
    const code = r.W05_002 + "|" + r.W05_004;
    let rv = rivers.get(code);
    if (!rv) rivers.set(code, (rv = { n: r.W05_004, c: rank(r.W05_003), pieces: [] }));
    rv.c = Math.min(rv.c, rank(r.W05_003));
    if ((!rv.n || rv.n === '名称不明') && r.W05_004) rv.n = r.W05_004;
    for (const p of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
      inPts += p.length;
      if (p.length >= 2) rv.pieces.push(p);
    }
  });
}

const key = ([x, y]) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;
/** Joins pieces sharing end points into the longest runs (through points where exactly two pieces meet). */
function chain(pieces) {
  const at = new Map(); // end point → piece indexes
  pieces.forEach((p, i) => {
    for (const k of [key(p[0]), key(p[p.length - 1])]) {
      let a = at.get(k);
      if (!a) at.set(k, (a = []));
      a.push(i);
    }
  });
  const used = new Uint8Array(pieces.length);
  const out = [];
  const extend = (line) => {
    // grow from the line's last point while exactly one other unused piece continues there
    for (;;) {
      const k = key(line[line.length - 1]);
      const next = (at.get(k) ?? []).filter((j) => !used[j]);
      if ((at.get(k) ?? []).length !== 2 || next.length !== 1) return line;
      const j = next[0];
      used[j] = 1;
      const p = pieces[j];
      const fwd = key(p[0]) === k;
      const add = fwd ? p : [...p].reverse();
      for (let m = 1; m < add.length; m++) line.push(add[m]);
    }
  };
  // start from points that aren't a simple pass-through, then sweep up loops
  for (let pass = 0; pass < 2; pass++)
    pieces.forEach((p, i) => {
      if (used[i]) return;
      const s = (at.get(key(p[0])) ?? []).length, e = (at.get(key(p[p.length - 1])) ?? []).length;
      if (pass === 0 && s === 2 && e === 2) return;
      used[i] = 1;
      let line = s === 2 && e !== 2 ? [...p].reverse() : [...p];
      line = extend(line);
      line.reverse();
      out.push(extend(line));
    });
  return out;
}

const KM_PER_DEG_LAT = 111.2;
const lengthKm = (line) => {
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = (bx - ax) * Math.cos(((ay + by) / 2) * (Math.PI / 180)), dy = by - ay;
    s += Math.hypot(dx, dy) * KM_PER_DEG_LAT;
  }
  return s;
};

const out = [];
let outPts = 0;
for (const rv of rivers.values()) {
  const lines = chain(rv.pieces);
  let km = 0;
  const p = [];
  for (const line of lines) {
    km += lengthKm(line);
    const e = encode(simplify(line, TOL));
    if (e.length >= 4) {
      p.push(e);
      outPts += e.length / 2;
    }
  }
  if (p.length && (km >= 1 || rv.c === 1)) out.push({ n: rv.n === '名称不明' ? '' : rv.n, c: rv.c, l: Math.round(km * 10) / 10, p });
}
out.sort((a, b) => b.l - a.l);

const file = new URL('../public/data/rivers.json', import.meta.url);
fs.writeFileSync(file, JSON.stringify({ source: '「国土数値情報（河川データ）」（国土交通省）を加工して作成', rivers: out }));
const top = out.slice(0, 8).map((r) => `${r.n} ${r.l}km`).join(', ');
console.log(`${files.length} files, ${out.length} rivers, ${inPts} → ${outPts} points, ${(fs.statSync(file).size / 1024).toFixed(0)} KB\nlongest: ${top}`);
