// Phase 1 — geographic database build.
//
// Source of truth: 国土数値情報 行政区域データ N03 (2026-01-01), data/raw/N03-20260101.shp (JGD2011 lon/lat).
// Readings: 総務省 全国地方公共団体コード (R6.1.1), data/raw/soumu/code_list.json (parsed by scripts/read_xlsx.py).
//
// Outputs
//   data/work/units_full.*            dissolved, UNSIMPLIFIED geometry: one MultiPolygon per 行政区域コード
//   public/data/japan.topo.json       national overview topology (units + prefs), ~250 m simplification
//   public/data/pref/NN.topo.json     per-prefecture detailed topology, ~15 m simplification
//   public/data/units.json            normalized administrative entity database
//
// Simplification is topology-preserving (shared arcs) and uses keep-shapes, so NO polygon (island) is dropped.
// The raw dataset in data/raw is never modified.

import fs from 'node:fs';
import path from 'node:path';
import mapshaper from 'mapshaper';
import { REGIONS, PREF_EN } from './lib/constants.mjs';
import { toHiragana, stripSuffixKana, romanize, restoreSmallKana } from './lib/kana.mjs';
import { coverage, polysOf, appendPolygon } from './lib/coverage.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'data/raw');
const WORK = path.join(ROOT, 'data/work');
const OUT = path.join(ROOT, 'public/data');
fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(path.join(OUT, 'pref'), { recursive: true });

const rel = (p) => path.relative(ROOT, p).replaceAll('\\', '/');
const run = async (cmd) => {
  console.log('mapshaper', cmd.slice(0, 160));
  await mapshaper.runCommands(cmd);
};
process.chdir(ROOT);

// ---------- Stage A: dissolve per code, full detail ----------
const fullShp = path.join(WORK, 'units_full.shp');
if (!fs.existsSync(fullShp) || process.argv.includes('--force')) {
  await run(
    `-i ${rel(path.join(RAW, 'N03-20260101.shp'))} encoding=utf-8 ` +
      `-dissolve N03_007 copy-fields=N03_001,N03_002,N03_003,N03_004,N03_005 ` +
      `-each "area=this.area, parts=this.partCount, lx=this.innerX, ly=this.innerY, bx0=this.bounds[0], by0=this.bounds[1], bx1=this.bounds[2], by1=this.bounds[3]" ` +
      `-o ${rel(fullShp)} encoding=utf-8 ` +
      `-o ${rel(path.join(WORK, 'units_attrs.json'))} format=json`
  );
}
const attrs = JSON.parse(fs.readFileSync(path.join(WORK, 'units_attrs.json'), 'utf8'));
console.log('dissolved units:', attrs.length);

// ---------- Readings (総務省) ----------
const soumu = JSON.parse(fs.readFileSync(path.join(RAW, 'soumu/code_list.json'), 'utf8'));
const sheetNames = Object.keys(soumu);
const mainSheet = soumu[sheetNames.find((n) => n.includes('現在の団体'))];
const seireiSheet = soumu[sheetNames.find((n) => n.includes('政令指定都市'))];
const nfkc = (s) => (s == null ? null : s.normalize('NFKC'));
const soumuMain = new Map(); // code5 -> {code6, pref, name, kana, prefKana}
for (const r of mainSheet.slice(1)) {
  if (!r[0]) continue;
  soumuMain.set(r[0].slice(0, 5), { code6: r[0], pref: r[1], name: r[2], prefKana: nfkc(r[3]), kana: nfkc(r[4]) });
}
const soumuSeirei = new Map();
for (const r of seireiSheet.slice(1)) {
  if (!r[0]) continue;
  soumuSeirei.set(r[0].slice(0, 5), { code6: r[0], name: r[2], kana: nfkc(r[4]) });
}
// designated cities: rows in the 政令指定都市 sheet whose name doesn't contain a ward
const designatedCities = new Map(); // name+pref -> code5
for (const [code, r] of soumuSeirei) if (!/区$/.test(r.name)) designatedCities.set(r.name, code);

// ---------- Readings manual override file (verified corrections) ----------
const overridesPath = path.join(ROOT, 'data/readings-overrides.json');
const overrides = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, 'utf8')) : {};

// ---------- Build entity database ----------
const NORTHERN = new Set(['01695', '01696', '01697', '01698', '01699', '01700']);
const units = [];
const issues = [];
const prefs = new Map();

for (const a of attrs) {
  const code = a.N03_007;
  const prefCode = code.slice(0, 2);
  const prefName = a.N03_001;
  if (!prefs.has(prefCode)) prefs.set(prefCode, { code: prefCode, name: prefName });
  const muni = a.N03_004;
  const ward = a.N03_005;
  let kind;
  let name;
  let parent = null;
  let reading = null;
  let src = null;
  if (muni === '所属未定地') {
    kind = 'unassigned';
    name = muni;
  } else if (ward) {
    kind = 'city-ward';
    name = ward;
    parent = designatedCities.get(muni);
    if (!parent) issues.push(`ward ${code} ${muni}${ward}: parent designated city not found in 総務省 list`);
    const s = soumuSeirei.get(code);
    const ps = soumuSeirei.get(parent);
    if (s && ps && s.kana.startsWith(ps.kana)) reading = s.kana.slice(ps.kana.length);
    else issues.push(`ward ${code}: reading not derivable`);
    src = s;
  } else if (prefCode === '13' && /区$/.test(muni) && code < '13200') {
    kind = 'special-ward';
    name = muni;
  } else {
    const suf = muni.slice(-1);
    kind = suf === '市' ? 'city' : suf === '町' ? 'town' : suf === '村' ? 'village' : 'other';
    name = muni;
    if (kind === 'other') issues.push(`unknown kind ${code} ${muni}`);
  }
  if (kind !== 'unassigned' && kind !== 'city-ward') {
    src = soumuMain.get(code);
    if (src) reading = src.kana;
    else issues.push(`code ${code} ${muni} missing from 総務省 code list`);
  }
  if (src && kind !== 'city-ward' && src.name !== name && !overrides[code]?.nameVariant) issues.push(`name mismatch ${code}: N03=${name} 総務省=${src.name}`);
  if (src && kind === 'city-ward' && src.name !== muni + ward) issues.push(`name mismatch ${code}: N03=${muni}${ward} 総務省=${src.name}`);
  if (overrides[code]?.kana) reading = overrides[code].kana;

  const kanaH = reading ? toHiragana(reading) : null;
  const split = kanaH ? stripSuffixKana(name, kanaH) : null;
  units.push({
    code,
    code6: src?.code6 ?? null,
    pref: prefCode,
    kind,
    name,
    fullName: kind === 'city-ward' ? muni + ward : name,
    kana: kanaH,
    stemKana: split?.stem ?? null,
    suffixKana: split?.suffix ?? null,
    en: null, // filled below (Wikidata label if available, else Hepburn)
    romaji: split ? romanize(split.stem) : null,
    gun: a.N03_003 && /郡$/.test(a.N03_003) ? a.N03_003 : null,
    subpref: a.N03_002 || null,
    parent,
    northern: NORTHERN.has(code) || undefined,
    parts: a.parts,
    areaKm2: Math.round((a.area / 1e6) * 100) / 100,
    label: [round5(a.lx), round5(a.ly)],
    bbox: [round5(a.bx0), round5(a.by0), round5(a.bx1), round5(a.by1)],
  });
}
function round5(x) {
  return Math.round(x * 1e5) / 1e5;
}

// designated cities as aggregate learning units (geometry = union of their wards, merged client-side)
for (const [cityName, code] of designatedCities) {
  const wards = units.filter((u) => u.parent === code);
  if (!wards.length) {
    issues.push(`designated city ${code} ${cityName} has no wards in N03`);
    continue;
  }
  const s = soumuSeirei.get(code) ?? soumuMain.get(code);
  const kanaH = toHiragana(s.kana);
  const split = stripSuffixKana(cityName, kanaH);
  const bb = wards.reduce((b, w) => [Math.min(b[0], w.bbox[0]), Math.min(b[1], w.bbox[1]), Math.max(b[2], w.bbox[2]), Math.max(b[3], w.bbox[3])], [999, 999, -999, -999]);
  const biggest = wards.reduce((m, w) => (w.areaKm2 > m.areaKm2 ? w : m));
  units.push({
    code,
    code6: s.code6,
    pref: code.slice(0, 2),
    kind: 'designated-city',
    name: cityName,
    fullName: cityName,
    kana: kanaH,
    stemKana: split?.stem ?? null,
    suffixKana: split?.suffix ?? null,
    en: null,
    romaji: split ? romanize(split.stem) : null,
    gun: null,
    subpref: wards[0].subpref,
    parent: null,
    children: wards.map((w) => w.code),
    parts: wards.reduce((n, w) => n + w.parts, 0), // upper bound: wards' parts may touch
    areaKm2: Math.round(wards.reduce((n, w) => n + w.areaKm2, 0) * 100) / 100,
    label: biggest.label,
    bbox: bb,
    aggregate: true,
  });
}

// ---------- Neighbours (shared arcs at full topology) & simplified outputs ----------
// Overview (national)
await run(
  `-i ${rel(fullShp)} encoding=utf-8 -rename-layers units -explode ` +
    `-simplify interval=250 keep-shapes -dissolve N03_007 ` +
    `-each "code=N03_007, pref=N03_007.slice(0,2)" -filter-fields code,pref ` +
    `-dissolve pref + name=prefs ` +
    `-o ${rel(path.join(OUT, 'japan.topo.json'))} format=topojson quantization=600000 target=units,prefs`
);
// representative interior point of every SOURCE polygon, used by validate.mjs to prove no island was lost
await run(
  `-i ${rel(fullShp)} encoding=utf-8 -explode -each "x=this.innerX != null ? this.innerX : (this.bounds[0]+this.bounds[2])/2, y=this.innerY != null ? this.innerY : (this.bounds[1]+this.bounds[3])/2, a=this.area, n=this.innerX == null" -filter-fields N03_007,x,y,a,n ` +
    `-o ${rel(path.join(WORK, 'source_parts.json'))} format=json`
);
fs.rmSync(path.join(WORK, 'split'), { recursive: true, force: true });
fs.mkdirSync(path.join(WORK, 'split'), { recursive: true });
// Detailed per-prefecture (one simplification pass for the whole country so borders stay consistent between files)
await run(
  `-i ${rel(fullShp)} encoding=utf-8 -explode ` +
    `-simplify interval=15 keep-shapes -dissolve N03_007 ` +
    `-each "code=N03_007, pref=N03_007.slice(0,2)" -filter-fields code,pref ` +
    `-split pref ` +
    `-o ${rel(path.join(WORK, 'split'))}/ format=topojson singles quantization=4000000`
);
const splitDir = path.join(WORK, 'split');
for (const f of fs.readdirSync(splitDir)) {
  if (!f.endsWith('.json')) continue;
  const m = f.match(/(\d\d)\.json$/);
  const topo = JSON.parse(fs.readFileSync(path.join(splitDir, f), 'utf8'));
  const key = Object.keys(topo.objects)[0];
  topo.objects = { units: topo.objects[key] };
  fs.writeFileSync(path.join(OUT, 'pref', `${m[1]}.topo.json`), JSON.stringify(topo));
}

// ---------- Repair: re-insert any source polygon absorbed by simplification ----------
{
  const srcPoints = JSON.parse(fs.readFileSync(path.join(WORK, 'source_parts.json'), 'utf8'));
  const targets = [
    { file: path.join(OUT, 'japan.topo.json'), tol: 400, multi: false },
    ...[...prefs.keys()].map((p) => ({ file: path.join(OUT, 'pref', `${p}.topo.json`), tol: 40, pref: p })),
  ];
  const repairs = [];
  for (const t of targets) {
    const topo = JSON.parse(fs.readFileSync(t.file, 'utf8'));
    const pts = t.pref ? srcPoints.filter((s) => s.N03_007.startsWith(t.pref)) : srcPoints;
    const { miss } = coverage(polysOf(topo), pts, t.tol);
    if (miss.length) repairs.push({ t, topo, miss });
  }
  const allMiss = [...new Map(repairs.flatMap((r) => r.miss).map((m) => [`${m.N03_007}|${m.x.toFixed(7)}|${m.y.toFixed(7)}`, m])).values()];
  console.log('polygons needing repair:', allMiss.length);
  if (allMiss.length) {
    const keys = JSON.stringify(allMiss.map((m) => `${m.N03_007}|${m.x.toFixed(7)}|${m.y.toFixed(7)}`));
    const partsFile = path.join(WORK, 'repair_parts.json');
    await run(
      `-i ${rel(fullShp)} encoding=utf-8 -explode ` +
        `-each "x=this.innerX != null ? this.innerX : (this.bounds[0]+this.bounds[2])/2, y=this.innerY != null ? this.innerY : (this.bounds[1]+this.bounds[3])/2" ` +
        `-filter "${keys.replaceAll('"', "'")}.indexOf(N03_007+'|'+x.toFixed(7)+'|'+y.toFixed(7)) >= 0" ` +
        `-o ${rel(partsFile)} format=geojson`
    );
    const parts = JSON.parse(fs.readFileSync(partsFile, 'utf8')).features;
    for (const r of repairs) {
      for (const m of r.miss) {
        const f = parts.find((p) => p.properties.N03_007 === m.N03_007 && Math.abs(p.properties.x - m.x) < 1e-6 && Math.abs(p.properties.y - m.y) < 1e-6);
        if (!f) throw new Error('repair part not found ' + m.N03_007);
        const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const poly of polys) appendPolygon(r.topo, 'units', m.N03_007, poly);
      }
      fs.writeFileSync(r.t.file, JSON.stringify(r.topo));
      console.log('  repaired', path.basename(r.t.file), r.miss.length);
    }
  }
}

// neighbours from the national overview topology (shared arcs ⇒ shared land border)
{
  const topo = JSON.parse(fs.readFileSync(path.join(OUT, 'japan.topo.json'), 'utf8'));
  const arcOwners = new Map();
  for (const g of topo.objects.units.geometries) {
    const walk = (arr) => {
      for (const x of arr) {
        if (Array.isArray(x)) walk(x);
        else {
          const i = x < 0 ? ~x : x;
          if (!arcOwners.has(i)) arcOwners.set(i, new Set());
          arcOwners.get(i).add(g.properties.code);
        }
      }
    };
    walk(g.arcs ?? []);
  }
  const nb = new Map();
  for (const owners of arcOwners.values()) {
    if (owners.size < 2) continue;
    for (const a of owners) for (const b of owners) if (a !== b) {
      if (!nb.has(a)) nb.set(a, new Set());
      nb.get(a).add(b);
    }
  }
  const byCode = new Map(units.map((u) => [u.code, u]));
  for (const u of units) if (!u.aggregate) u.neighbors = [...(nb.get(u.code) ?? [])].filter((c) => byCode.get(c)?.kind !== 'unassigned').sort();
  // designated city neighbours = union of its wards' outside neighbours (+ parent mapping for other designated cities)
  for (const u of units) if (u.aggregate) {
    const s = new Set();
    for (const w of u.children) for (const n of byCode.get(w).neighbors) if (!u.children.includes(n)) s.add(byCode.get(n).parent ?? n);
    u.neighbors = [...s].sort();
  }
}

// ---------- English names ----------
const wdPath = path.join(ROOT, 'data/raw/wikidata/entities.json');
const wd = fs.existsSync(wdPath) ? JSON.parse(fs.readFileSync(wdPath, 'utf8')) : {};
for (const u of units) {
  const w = u.code6 ? wd[u.code6] : null;
  let en = null;
  if (w?.en) en = cleanEnLabel(w.en, u);
  u.en = en ?? (u.romaji ? capitalize(u.romaji) : null);
  u.enSource = en ? 'wikidata' : 'hepburn';
  if (w?.qid) u.qid = w.qid;
  fixSmallKana(u);
}
/** 庄内町 しようない → しょうない etc., using the Wikidata English name as evidence (see restoreSmallKana). */
function fixSmallKana(u) {
  if (u.enSource !== 'wikidata' || !u.stemKana) return;
  const stem = restoreSmallKana(u.stemKana, u.en);
  if (stem === u.stemKana) return;
  u.stemKana = stem;
  u.kana = stem + (u.suffixKana ?? '');
  u.romaji = romanize(stem);
}
function cleanEnLabel(label, u) {
  let s = label.split(',')[0].trim();
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  s = s.replace(/\s+(City|Town|Village|Ward|Special Ward)$/i, '');
  s = s.replace(/-(shi|machi|cho|chou|mura|son|ku)$/i, '');
  if (!/^[A-Za-z][A-Za-z' .-]*$/.test(s)) return null;
  return s;
}
function capitalize(s) {
  return s.replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

// ---------- Prefectures ----------
const prefList = [...prefs.values()]
  .sort((a, b) => a.code.localeCompare(b.code))
  .map((p) => {
    const s = soumuMain.get(p.code + '000');
    const kanaH = s ? toHiragana(s.prefKana) : null;
    const suffixChar = p.name.slice(-1);
    const split = kanaH ? stripSuffixKana(p.name, kanaH, true) : null;
    const us = units.filter((u) => u.pref === p.code);
    return {
      code: p.code,
      name: p.name,
      kana: kanaH,
      stemKana: split?.stem ?? null,
      suffixKana: split?.suffix ?? null,
      en: PREF_EN[p.code],
      type: p.name === '北海道' ? '道' : suffixChar,
      region: REGIONS.find((r) => r.prefs.includes(p.code)).id,
      bbox: us.filter((u) => u.kind !== 'unassigned' && !u.northern).reduce((b, u) => [Math.min(b[0], u.bbox[0]), Math.min(b[1], u.bbox[1]), Math.max(b[2], u.bbox[2]), Math.max(b[3], u.bbox[3])], [999, 999, -999, -999]),
      fullBbox: us.reduce((b, u) => [Math.min(b[0], u.bbox[0]), Math.min(b[1], u.bbox[1]), Math.max(b[2], u.bbox[2]), Math.max(b[3], u.bbox[3])], [999, 999, -999, -999]),
      counts: countKinds(us),
    };
  });
function countKinds(us) {
  const c = {};
  for (const u of us) c[u.kind] = (c[u.kind] ?? 0) + 1;
  return c;
}

units.sort((a, b) => a.code.localeCompare(b.code));
const db = {
  meta: {
    source: '国土数値情報（行政区域データ）N03-20260101, 国土交通省',
    sourceDate: '2026-01-01',
    readingsSource: '総務省 全国地方公共団体コード (R6.1.1)',
    builtAt: new Date().toISOString(),
  },
  regions: REGIONS,
  prefectures: prefList,
  units,
};
fs.writeFileSync(path.join(OUT, 'units.json'), JSON.stringify(db));
fs.writeFileSync(path.join(WORK, 'build-issues.json'), JSON.stringify(issues, null, 1));
console.log('units:', units.length, 'issues:', issues.length);
for (const i of issues.slice(0, 40)) console.log('  ', i);

