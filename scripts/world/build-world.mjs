// World mode (optional, see src/world/README.md): country data for one continent, from Natural Earth.
//   node scripts/world/build-world.mjs
// Source (public domain): Natural Earth 1:10m "Admin 0 – Countries", Japan's viewpoint
//   https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries_jpn.zip → unpack into data/raw/natural-earth/
// Output: public/data/world/<continent>.json (countries) and <continent>.topo.json (borders)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';
import { feature, neighbors } from 'topojson-client';
import { geoArea, geoBounds } from 'd3-geo';
import { NAMES } from './names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = 'data/raw/natural-earth/ne_10m_admin_0_countries_jpn.shp';
const OUT = 'public/data/world';
process.chdir(ROOT);

/** Natural Earth puts some island countries under "open ocean": `extra` adds them back to their continent.
 *  `clip`: far-off dots left out (South Africa's Prince Edward Islands would shrink the whole map). */
const CONTINENTS = {
  africa: { ne: 'Africa', extra: ['SYC', 'MUS'], clip: [-27, -36, 64, 38.5], simplify: 900, expected: 54 },
};

for (const [id, c] of Object.entries(CONTINENTS)) {
  const where = `CONTINENT=='${c.ne}' || ${JSON.stringify(c.extra)}.indexOf(ADM0_A3)>=0`;
  const file = `${id}.topo.json`;
  const out = await mapshaper.applyCommands(
    `-i ${SRC} encoding=utf8 name=units -filter "${where.replace(/"/g, "'")}" -clip bbox=${c.clip} ` +
      `-simplify weighted interval=${c.simplify} keep-shapes -clean ` +
      `-each "code=ADM0_A3,sub=SUBREGION,pop=POP_EST,lx=LABEL_X,ly=LABEL_Y,sov=TYPE!='Indeterminate'" -filter-fields code,sub,pop,lx,ly,sov ` +
      `-o ${file} format=topojson quantization=200000`
  );
  const topo = JSON.parse(out[file]);
  const geoms = topo.objects.units.geometries;
  const near = neighbors(geoms);
  const feats = feature(topo, topo.objects.units).features;
  const round = (n) => Math.round(n * 1000) / 1000;
  const countries = feats.map((f, i) => {
    const p = f.properties;
    const n = NAMES[p.code];
    if (p.sov && !n) throw new Error(`no names for ${p.code}`);
    // the largest part: where the marker of a tiny island country goes, and the name of any country without room
    const parts = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.length : 1;
    const [[x0, y0], [x1, y1]] = geoBounds(f);
    return {
      code: p.code,
      ja: n?.ja ?? null,
      en: n?.en ?? null,
      alt: n?.alt ?? [],
      sub: p.sub,
      quiz: !!p.sov,
      pop: p.pop,
      areaKm2: Math.round(geoArea(f) * 6371 ** 2),
      parts,
      label: [round(p.lx), round(p.ly)],
      bbox: [x0, y0, x1, y1].map(round),
      neighbors: near[i].map((j) => geoms[j].properties).filter((q) => q.sov).map((q) => q.code),
    };
  });
  const quiz = countries.filter((x) => x.quiz);
  if (quiz.length !== c.expected) throw new Error(`${id}: ${quiz.length} countries, expected ${c.expected}`);
  for (const g of geoms) g.properties = { code: g.properties.code };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ source: 'Natural Earth 1:10m Admin 0 (JPN)', countries }));
  fs.writeFileSync(`${OUT}/${id}.topo.json`, JSON.stringify(topo));
  console.log(id, quiz.length, 'countries;', countries.filter((x) => !x.quiz).map((x) => x.code).join(), 'not asked;', (fs.statSync(`${OUT}/${id}.topo.json`).size / 1024) | 0, 'KB');
  console.log(quiz.sort((a, b) => a.areaKm2 - b.areaKm2).slice(0, 12).map((x) => `${x.code} ${x.areaKm2} n${x.neighbors.length} ${x.bbox}`).join('\n'));
}
