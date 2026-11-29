// Builds public/data/water.json (lakes drawn on every 2D map) from 国土数値情報 湖沼 (W09).
//
//   node scripts/build-water.mjs <folder with W09-xx-g_Lake.shp/.dbf>
//
// Download: 国土数値情報 → 水域 → 湖沼 (the zip holds a Shift-JIS shapefile, JGD2000 lat/lon)
// Source credit: 「国土数値情報（湖沼データ）」（国土交通省）を加工して作成
//   W09_001 lake name, W09_002 municipality code(s) (comma-separated), W09_003 max depth (m), W09_004 surface elevation (m)
//   (琵琶湖: 104 / 84 — matches the published figures)
//
// Output: { source, lakes: [{ n: name, p: [ring, …], m: [muni codes], a: area km², d?: depth m, e?: elevation m }] }
// rings delta-encoded like the other overlays (outer boundary first, islands after; drawn with the even-odd rule).
import fs from 'node:fs';
import path from 'node:path';
import { encode, simplify } from './lib/geopack.mjs';
import { readDbf, readShp } from './lib/shapefile.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/build-water.mjs <W09 folder>');
const shpFile = fs.readdirSync(dir).find((n) => /_Lake\.shp$/i.test(n));
if (!shpFile) throw new Error('missing *_Lake.shp in ' + dir);
const shapes = readShp(path.join(dir, shpFile));
const { rows } = readDbf(path.join(dir, shpFile.replace(/\.shp$/i, '.dbf')));
const TOL = 0.0002; // ≈ 20 m

const lakes = [];
let inPts = 0, outPts = 0;
shapes.forEach((g, i) => {
  if (!g) return;
  const rings = [];
  for (const r of g.coordinates) {
    inPts += r.length;
    const s = simplify(r, TOL);
    if (s.length < 4) continue; // a sliver too small to see
    const e = encode(s);
    if (e.length >= 8) {
      rings.push(e);
      outPts += e.length / 2;
    }
  }
  if (!rings.length) return;
  const r = rows[i] ?? {};
  const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? undefined : Number(v));
  const lake = { n: r.W09_001 ?? '', p: rings, m: String(r.W09_002 ?? '').split(',').map((s) => s.trim()).filter((s) => /^\d{5}$/.test(s)), a: Math.round(areaKm2(g.coordinates) * 100) / 100 };
  const d = num(r.W09_003), e = num(r.W09_004);
  if (d) lake.d = d; // 0 / blank = not surveyed
  if (e != null && r.W09_004 !== '') lake.e = e;
  lakes.push(lake);
});

/** Area of a lon/lat polygon (outer ring minus islands) in km², on a local equirectangular approximation. */
function areaKm2(rings) {
  const ring = (r) => {
    const k = Math.cos((r[0][1] * Math.PI) / 180);
    let s = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] * k + r[i][0] * k) * (r[j][1] - r[i][1]);
    return Math.abs(s / 2) * 111.32 * 111.32;
  };
  return Math.max(0, ring(rings[0]) - rings.slice(1).reduce((t, r) => t + ring(r), 0));
}

const out = { source: '「国土数値情報（湖沼データ）」（国土交通省）を加工して作成', lakes };
const file = new URL('../public/data/water.json', import.meta.url);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`${lakes.length} lakes, ${inPts} → ${outPts} points, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
