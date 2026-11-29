// Builds public/data/mountains.json from 国土数値情報 山岳メッシュ (G06-50M): named peaks with elevations,
// one record per 3rd-order mesh cell (≈1 km), taken from the 1:25,000 topographic maps of 1922–1975.
//
//   node scripts/build-mountains.mjs <folder with the unzipped G06 tile folders (e.g. 01_3622/, 02_5339/ …)>
//
// Source credit (shown in the app): 「国土数値情報（山岳メッシュデータ）」（国土交通省）を加工して作成
//
// Fields used: G06_001 mesh code, G06_002 survey year, G06_003 name (katakana only, old orthography),
//   G06_006 elevation (m), G06_007/G06_008 municipality at the time (often 'unknown', e.g. 富士山 on a border).
// Coordinates are Tokyo Datum: the cell center is converted to JGD2000 (≈WGS84) and the peak is assigned to a
// CURRENT municipality by point-in-polygon on the app's own boundaries (public/data/japan.topo.json).
//
// Output: { source, names: [...], peaks: [[x, y, elev×10, nameIndex, muniCode, year], …] }   x/y in 1e-4°
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readDbf, readShp } from './lib/shapefile.mjs';

const require = createRequire(import.meta.url);
const { feature } = require('topojson-client');
const { geoContains, geoDistance } = require('d3-geo');

const root = process.argv[2];
if (!root) throw new Error('usage: node scripts/build-mountains.mjs <unzipped G06 folder>');

// Tokyo Datum → JGD2000 (GSI's simplified 3-parameter approximation; ≈ 1–2 m error, far below the 1 km cells)
const tky2jgd = (lon, lat) => [lon - 0.000046038 * lat - 0.000083043 * lon + 0.01004, lat - 0.00010695 * lat + 0.000017464 * lon + 0.0046017];

// current municipalities, with bounding boxes for a quick pre-filter
const data = new URL('../public/data/', import.meta.url);
const topo = JSON.parse(fs.readFileSync(new URL('japan.topo.json', data), 'utf8'));
const units = new Map(JSON.parse(fs.readFileSync(new URL('units.json', data), 'utf8')).units.map((u) => [u.code, u]));
const munis = feature(topo, topo.objects.units).features
  .filter((f) => f.geometry && units.get(f.properties.code)?.kind !== 'unassigned')
  .map((f) => ({ f, code: f.properties.code, b: units.get(f.properties.code)?.bbox }));
function muniAt(p) {
  for (const m of munis) if (m.b && p[0] >= m.b[0] - 0.01 && p[0] <= m.b[2] + 0.01 && p[1] >= m.b[1] - 0.01 && p[1] <= m.b[3] + 0.01 && geoContains(m.f, p)) return m.code;
  // on the coast / a speck of an island the simplified boundaries miss: the nearest label point within ~5 km
  let best = '', bd = Infinity;
  for (const m of munis) {
    const u = units.get(m.code);
    if (!u) continue;
    const d = geoDistance(u.label, p);
    if (d < bd) (bd = d), (best = m.code);
  }
  return bd * 6371 < 5 ? best : '';
}

const peaks = [], names = [], nameIdx = new Map();
let cells = 0, unplaced = 0;
for (const dir of fs.readdirSync(root).sort()) {
  const full = path.join(root, dir);
  if (!fs.statSync(full).isDirectory()) continue;
  const shp = fs.readdirSync(full).find((n) => n.endsWith('.shp'));
  if (!shp) continue;
  const shapes = readShp(path.join(full, shp));
  const { rows } = readDbf(path.join(full, shp.replace(/\.shp$/, '.dbf')));
  rows.forEach((r, i) => {
    cells++;
    const name = r.G06_003;
    const elev = parseFloat(r.G06_006);
    if (!name || name === 'unknown' || !isFinite(elev) || !shapes[i]) return;
    const ring = shapes[i].coordinates[0];
    const xs = ring.map((c) => c[0]), ys = ring.map((c) => c[1]);
    const p = tky2jgd((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
    const muni = muniAt(p);
    if (!muni) unplaced++;
    if (!nameIdx.has(name)) nameIdx.set(name, names.push(name) - 1);
    peaks.push([Math.round(p[0] * 1e4), Math.round(p[1] * 1e4), Math.round(elev * 10), nameIdx.get(name), muni, Number(r.G06_002) || 0]);
  });
}
// several names for the same summit in one cell (フジサン + its top ケンガミネ): one peak, names joined
const merged = new Map();
for (const p of peaks) {
  const k = `${p[0]},${p[1]},${p[2]}`;
  const m = merged.get(k);
  if (!m) merged.set(k, [...p]);
  else if (!names[m[3]].split('・').includes(names[p[3]])) {
    const both = `${names[m[3]]}・${names[p[3]]}`;
    if (!nameIdx.has(both)) nameIdx.set(both, names.push(both) - 1);
    m[3] = nameIdx.get(both);
  }
}
const list = [...merged.values()].sort((a, b) => b[2] - a[2]); // highest first (the app can stop early when searching)
// drop names no longer referenced and renumber
const used = [...new Set(list.map((p) => p[3]))];
const remap = new Map(used.map((old, i) => [old, i]));
const outNames = used.map((i) => names[i]);
for (const p of list) p[3] = remap.get(p[3]);

const out = { source: '「国土数値情報（山岳メッシュデータ）」（国土交通省）を加工して作成', names: outNames, peaks: list };
const file = new URL('mountains.json', data);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`${cells} cells → ${peaks.length} named records → ${list.length} peaks (${unplaced} outside any municipality), ${outNames.length} names, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
