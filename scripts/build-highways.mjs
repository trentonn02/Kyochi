// Builds public/data/highways.json (the Travel Log's expressway overlay) from 国土数値情報 高速道路時系列 (N06).
//
//   node scripts/build-highways.mjs <folder with N06-xx_HighwaySection.geojson and N06-xx_Joint.geojson>
//
// Download: 国土数値情報 → 交通 → 高速道路時系列 (JPGIS2.1 zip; use the UTF-8 GeoJSON inside)
// Source credit (shown in the app): 「国土数値情報（高速道路時系列データ）」（国土交通省）を加工して作成
//
// N06 is a time series: every section/joint carries the year it was set up and the year it was removed
// (9999 = still in service). Only the current network is kept.
//   N06_007 route name; N06_008 road kind: 1 高速自動車国道, 2–3 一般国道の自動車専用道路・有料道路,
//   4 本州四国連絡道路, 5 都市高速 (首都高・阪神高速 …), 6 other
//   joints: N06_018 name; N06_019 kind: 1 IC, 2 スマートIC, 3 JCT, 4 SA・PA・接続部
//
// Output: { source, lines: [{ n, t, p: [polyline…] }], joints: [[x, y, nameIndex, kind]…], names }
import fs from 'node:fs';
import path from 'node:path';
import { Q, encode, partsOf, simplify } from './lib/geopack.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/build-highways.mjs <N06 UTF-8 folder>');
const find = (suffix) => {
  const f = fs.readdirSync(dir).find((n) => n.endsWith(suffix));
  if (!f) throw new Error('missing *' + suffix + ' in ' + dir);
  return path.join(dir, f);
};
const sections = JSON.parse(fs.readFileSync(find('_HighwaySection.geojson'), 'utf8')).features;
const jointsIn = JSON.parse(fs.readFileSync(find('_Joint.geojson'), 'utf8')).features;
const CURRENT = 9999;
const TOL = 0.00025; // ≈ 25 m

const lines = new Map();
let inPts = 0, outPts = 0, kept = 0;
for (const f of sections) {
  const p = f.properties;
  if (p.N06_003 !== CURRENT) continue; // replaced / removed section
  kept++;
  const t = Number(p.N06_008) || 6;
  const key = `${t}|${p.N06_007}`;
  let l = lines.get(key);
  if (!l) lines.set(key, (l = { n: p.N06_007, t, p: [] }));
  for (const part of partsOf(f.geometry)) {
    inPts += part.length;
    const e = encode(simplify(part, TOL));
    if (e.length >= 4) {
      l.p.push(e);
      outPts += e.length / 2;
    }
  }
}

const names = [], nameIdx = new Map(), joints = [];
for (const f of jointsIn) {
  const p = f.properties;
  if (p.N06_014 !== CURRENT || f.geometry?.type !== 'Point') continue;
  const [x, y] = f.geometry.coordinates;
  if (!nameIdx.has(p.N06_018)) nameIdx.set(p.N06_018, names.push(p.N06_018) - 1);
  joints.push([Math.round(x * Q), Math.round(y * Q), nameIdx.get(p.N06_018), Number(p.N06_019) || 1]);
}

const out = {
  source: '「国土数値情報（高速道路時系列データ）」（国土交通省）を加工して作成',
  lines: [...lines.values()].filter((l) => l.p.length),
  joints,
  names,
};
const file = new URL('../public/data/highways.json', import.meta.url);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`${kept} current sections → ${out.lines.length} routes, ${inPts} → ${outPts} points, ${joints.length} joints, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
