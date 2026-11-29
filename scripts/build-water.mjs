// Builds public/data/water.json (lakes drawn on every 2D map) from 国土数値情報 湖沼 (W09).
//
//   node scripts/build-water.mjs <folder with W09-xx-g_Lake.shp/.dbf>
//
// Download: 国土数値情報 → 水域 → 湖沼 (the zip holds a Shift-JIS shapefile, JGD2000 lat/lon)
// Source credit: 「国土数値情報（湖沼データ）」（国土交通省）を加工して作成
//   W09_001 lake name, W09_002 municipality code(s)
//
// Output: { source, lakes: [{ n: name, p: [ring, …] }] }  rings delta-encoded like the other overlays
// (outer boundary first, islands after; drawn with the even-odd rule).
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
  if (rings.length) lakes.push({ n: rows[i]?.W09_001 ?? '', p: rings });
});

const out = { source: '「国土数値情報（湖沼データ）」（国土交通省）を加工して作成', lakes };
const file = new URL('../public/data/water.json', import.meta.url);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`${lakes.length} lakes, ${inPts} → ${outPts} points, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
