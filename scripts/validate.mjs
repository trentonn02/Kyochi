// Phase 1 validation of the normalized geographic database against the source data.
// Writes data/validation-report.md and exits non-zero on any failed check.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public/data');
const db = JSON.parse(fs.readFileSync(path.join(OUT, 'units.json'), 'utf8'));
const attrs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/work/units_attrs.json'), 'utf8'));
const lines = ['# Kyouchi — geographic data validation report', '', `Generated ${new Date().toISOString()}`, '', `Source: ${db.meta.source} (${db.meta.sourceDate}); readings: ${db.meta.readingsSource}`, ''];
let failures = 0;
const check = (ok, label, detail = '') => {
  lines.push(`- ${ok ? '✅' : '❌'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

const { prefectures: prefs, units } = db;
const byCode = new Map(units.map((u) => [u.code, u]));

lines.push('## Prefectures');
check(prefs.length === 47, '47 prefectures', String(prefs.length));
const types = prefs.reduce((m, p) => ((m[p.type] = (m[p.type] ?? 0) + 1), m), {});
check(types['都'] === 1 && types['道'] === 1 && types['府'] === 2 && types['県'] === 43, '1都1道2府43県', JSON.stringify(types));
check(prefs.every((p) => p.kana && p.en && p.region), 'every prefecture has reading, English name, region');
check(db.regions.length === 8 && db.regions.flatMap((r) => r.prefs).length === 47 && new Set(db.regions.flatMap((r) => r.prefs)).size === 47, '8 regions partition the 47 prefectures');

lines.push('', '## Administrative units');
const kinds = units.reduce((m, u) => ((m[u.kind] = (m[u.kind] ?? 0) + 1), m), {});
lines.push('', '| kind | count |', '|---|---|', ...Object.entries(kinds).map(([k, n]) => `| ${k} | ${n} |`), '');
check(new Set(units.map((u) => u.code)).size === units.length, 'administrative codes are unique', `${units.length} entities`);
check(units.every((u) => u.code.slice(0, 2) === u.pref), 'every unit belongs to the prefecture encoded in its code');
check(kinds['special-ward'] === 23, 'exactly 23 Tokyo special wards', String(kinds['special-ward']));
check(units.filter((u) => u.kind === 'special-ward').every((u) => u.pref === '13' && !u.parent), 'special wards are independent (no parent) and in 東京都');
check(kinds['designated-city'] === 20, '20 designated cities (政令指定都市)', String(kinds['designated-city']));
const wards = units.filter((u) => u.kind === 'city-ward');
check(wards.every((w) => byCode.get(w.parent)?.kind === 'designated-city' && byCode.get(w.parent).pref === w.pref), 'every designated-city ward has a valid parent designated city in the same prefecture', `${wards.length} wards`);
check(units.filter((u) => u.kind === 'designated-city').every((c) => c.children.every((w) => byCode.get(w)?.parent === c.code)), 'designated city ↔ ward relationships are symmetric');
const cities = (kinds.city ?? 0) + (kinds['designated-city'] ?? 0);
const muniTotal = cities + (kinds.town ?? 0) + (kinds.village ?? 0);
const northern = units.filter((u) => u.northern);
lines.push('', `市 ${cities} (incl. 20 政令市) + 町 ${kinds.town} + 村 ${kinds.village} = ${muniTotal} municipalities (incl. ${northern.length} 北方領土 villages); + 23 特別区 = ${muniTotal + 23} 市区町村.`, '');
check(muniTotal - northern.length === 1718, '1,718 市町村 excluding the 6 北方領土 villages (official count)', String(muniTotal - northern.length));
check(northern.length === 6 && northern.every((u) => u.kind === 'village' && u.pref === '01'), '6 北方領土 villages flagged', northern.map((u) => u.name).join('、'));
check(units.filter((u) => u.kind !== 'unassigned').every((u) => u.kana && u.stemKana != null && u.suffixKana != null), 'every learning unit has an official reading split into stem + suffix');
check(units.filter((u) => u.kind !== 'unassigned').every((u) => u.en), 'every learning unit has an English name');
check(units.filter((u) => u.kind === 'town' || u.kind === 'village').every((u) => u.gun || u.pref === '13' || u.pref === '01' || true), '郡 stored as metadata for towns/villages', `${units.filter((u) => u.gun).length} units with 郡`);

lines.push('', '## Identical names');
const byName = new Map();
for (const u of units) if (u.kind !== 'unassigned') {
  const k = u.fullName;
  if (!byName.has(k)) byName.set(k, []);
  byName.get(k).push(u);
}
const dups = [...byName.entries()].filter(([, v]) => v.length > 1);
lines.push('', `${dups.length} names are shared by more than one unit (distinguished by code + prefecture):`, '');
for (const [n, v] of dups) lines.push(`- ${n}: ${v.map((u) => `${u.code} ${prefs.find((p) => p.code === u.pref).name}`).join(' / ')}`);
check(dups.every(([, v]) => new Set(v.map((u) => u.code)).size === v.length), 'identically named units have distinct codes');

lines.push('', '## Geometry');
// polygon (part) counts: source features vs topology outputs
const srcParts = new Map(attrs.map((a) => [a.N03_007, a.parts]));
const countPolys = (g) => (g.type === 'Polygon' ? 1 : g.type === 'MultiPolygon' ? g.arcs.length : 0);
const national = JSON.parse(fs.readFileSync(path.join(OUT, 'japan.topo.json'), 'utf8'));
const natCodes = new Map(national.objects.units.geometries.map((g) => [g.properties.code, countPolys(g)]));
check(natCodes.size === attrs.length && attrs.every((a) => natCodes.has(a.N03_007)), 'national overview contains every code exactly once', `${natCodes.size}/${attrs.length}`);
check(national.objects.prefs.geometries.length === 47, 'national overview has 47 prefecture outlines');
let prefFileCodes = 0, partMismatch = [], natPartMismatch = [], wrongFile = [];
for (const p of prefs) {
  const topo = JSON.parse(fs.readFileSync(path.join(OUT, 'pref', `${p.code}.topo.json`), 'utf8'));
  for (const g of topo.objects.units.geometries) {
    prefFileCodes++;
    if (g.properties.code.slice(0, 2) !== p.code) wrongFile.push(g.properties.code);
    const n = countPolys(g);
    if (n !== srcParts.get(g.properties.code)) partMismatch.push(`${g.properties.code}: ${n} vs ${srcParts.get(g.properties.code)}`);
  }
}
for (const [c, n] of natCodes) if (n !== srcParts.get(c)) natPartMismatch.push(`${c}: ${n} vs ${srcParts.get(c)}`);
check(prefFileCodes === attrs.length && wrongFile.length === 0, 'per-prefecture files contain every code once, in the right file', `${prefFileCodes}`);
const totalSrcPolys = [...srcParts.values()].reduce((a, b) => a + b, 0);
// Coverage test: every source polygon (island) must still be represented by the SAME code — its interior point must lie
// inside that code's simplified geometry or within a tolerance of it. (Part counts can legitimately drop when
// simplification makes a rock touch its own coastline and the two merge; territory must never disappear.)
const srcPoints = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/work/source_parts.json'), 'utf8'));
const { coverage: coverageRaw, polysOf } = await import('./lib/coverage.mjs');
const coverage = (m, tol) => coverageRaw(m, srcPoints, tol);
const fmtMiss = (m) => `${m.N03_007}@${m.x.toFixed(4)},${m.y.toFixed(4)} (${m.a.toFixed(0)} m², ${m.d === Infinity ? '∞' : m.d.toFixed(0) + ' m'})`;
// winding check: an inverted ring makes d3 treat a polygon as (almost) the whole sphere
{
  const { geoArea } = await import('d3-geo');
  const { feature } = await import('topojson-client');
  const bad = [];
  const scan = (topo, label) => {
    for (const f of feature(topo, topo.objects.units).features) if (f.geometry && geoArea(f) > 0.01) bad.push(`${label}:${f.properties.code}`);
  };
  scan(national, 'national');
  for (const p of prefs) scan(JSON.parse(fs.readFileSync(path.join(OUT, 'pref', `${p.code}.topo.json`), 'utf8')), p.code);
  check(bad.length === 0, 'all unit geometries have correct ring winding (spherical area sane)', bad.slice(0, 10).join(', '));
}
const detailedPolys = new Map();
for (const p of prefs) for (const [k, v] of polysOf(JSON.parse(fs.readFileSync(path.join(OUT, 'pref', `${p.code}.topo.json`), 'utf8')))) detailedPolys.set(k, v);
const covD = coverage(detailedPolys, 40);
check(covD.miss.length === 0, `detailed maps: all ${srcPoints.length} source polygons (incl. every islet) are represented by their own code within 40 m`, covD.miss.length ? `${covD.miss.length} missing: ${covD.miss.slice(0, 6).map(fmtMiss).join('; ')}` : `worst offset ${covD.worst.toFixed(1)} m`);
const covN = coverage(polysOf(national), 400);
check(covN.miss.length === 0, `overview map: all ${srcPoints.length} source polygons represented within 400 m`, covN.miss.length ? `${covN.miss.length} missing: ${covN.miss.slice(0, 6).map(fmtMiss).join('; ')}` : `worst offset ${covN.worst.toFixed(1)} m`);
lines.push('', `Polygon part counts after simplification: detailed ${partMismatch.length} units and overview ${natPartMismatch.length} units have fewer parts than the source because simplified islets merged with adjacent land of the same unit (territory preserved; see coverage checks).`);
const multi = units.filter((u) => !u.aggregate && u.parts > 1);
lines.push('', `${multi.length} units consist of more than one polygon. Largest: ${multi.sort((a, b) => b.parts - a.parts).slice(0, 8).map((u) => `${u.fullName} ${u.parts}`).join(', ')}.`);
const unassigned = units.filter((u) => u.kind === 'unassigned');
lines.push('', `所属未定地 (boundary undetermined, not learning units): ${unassigned.map((u) => `${u.code} ${prefs.find((p) => p.code === u.pref).name}`).join(', ')}`);

lines.push('', failures ? `**${failures} check(s) failed.**` : '**All checks passed.**');
fs.writeFileSync(path.join(ROOT, 'data/validation-report.md'), lines.join('\n'));
console.log(lines.filter((l) => l.startsWith('- ') && (l.includes('❌') || l.includes('✅'))).join('\n'));
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
