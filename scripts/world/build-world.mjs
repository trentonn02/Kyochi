// World mode (optional, see src/world/README.md): country data per continent, from Natural Earth.
//   node scripts/world/build-world.mjs      (ONLY=europe: just that continent; ONLY=world: just the whole-world map)
// Source (public domain): Natural Earth 1:10m "Admin 0 – Countries", Japan's viewpoint
//   https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries_jpn.zip → unpack into data/raw/natural-earth/
// Output: public/data/world/<continent>.json (countries) and <continent>.topo.json (borders, and the land around);
//   world.json and world.topo.json: every country on one map, for the progress screen
//
// Coordinates: the app's map draws lon/lat in the Mercator projection, which would blow up Canada and Russia and tear the
// Pacific at 180°. So each continent is projected here (equal-area, centered on it) and the flat result is stored as
// "map degrees" that Mercator turns back into exactly that flat map: KM_PER_DEG km each, 0/0 in the continent's middle.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';
import { neighbors, quantize } from 'topojson-client';
import { geoAzimuthalEqualArea, geoDistance, geoEqualEarthRaw } from 'd3-geo';
import { NAMES } from './names.mjs';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const SRC = 'data/raw/natural-earth/ne_10m_admin_0_countries_jpn.shp';
const OUT = 'public/data/world';
const KM_PER_DEG = 500; // keep in step with src/world/projection.ts (the centers below too)
const RAD = Math.PI / 180;

/**
 * center: of the projection · frame [lon0, lat0, lon1, lat1]: land that counts for the first view (far-off islands don't) ·
 * partly: countries that may run out of that view · also: points it includes besides · open: areas without an agreed
 * status, hatched and never asked · groups: tiny countries too close together to tell apart on the whole continent; a
 * question about one shows its group's box (like Tokyo's island chains)
 */
const CONTINENTS = {
  africa: { center: [18, 2], frame: [-26, -36, 58.5, 38], open: ['SAH', 'BRT'] },
  asia: { center: [90, 28], frame: [25, -12, 146, 56] },
  europe: {
    center: [14, 53], frame: [-25, 34.5, 45, 71.5], partly: ['RUS'], also: [[50, 56]],
    groups: [{ id: 'microstates', box: [-1.5, 35.4, 17, 48.3], codes: ['AND', 'LIE', 'MCO', 'MLT', 'SMR', 'VAT'] }],
  },
  'north-america': {
    center: [-92, 42], frame: [-168, 7, -52, 74],
    groups: [{ id: 'antilles', box: [-66, 9.8, -57.5, 18.6], codes: ['ATG', 'BRB', 'DMA', 'GRD', 'KNA', 'LCA', 'TTO', 'VCT'] }],
  },
  'south-america': { center: [-60, -20], frame: [-82, -56, -34, 13] },
  oceania: { center: [165, -15], frame: [112, -48, 212, 21] },
};
/** drawn as part of another entry */
const PART_OF = { HKG: 'CHN', MAC: 'CHN', ALD: 'FIN' };

const read = await mapshaper.applyCommands(`-i ${SRC} encoding=utf8 -o out.json format=geojson`);
const source = JSON.parse(read['out.json']).features;
const polys = (g) => (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]);

/** long straight borders (49th parallel) need points in between to curve with the projection */
function densify(ring) {
  const out = [];
  ring.forEach((p, i) => {
    if (i) {
      const q = ring[i - 1];
      const steps = Math.ceil(Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) / 0.5);
      for (let s = 1; s < steps; s++) out.push([q[0] + ((p[0] - q[0]) * s) / steps, q[1] + ((p[1] - q[1]) * s) / steps]);
    }
    out.push(p);
  });
  return out;
}
const bounds = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
/** m² (the projection keeps areas) */
const ringArea = (r) => Math.abs(r.reduce((a, [x, y], i) => a + (i ? r[i - 1][0] * y - x * r[i - 1][1] : 0), 0)) / 2;
/** is the point inside the ring? */
const contains = (r, [x, y]) => r.reduce((yes, [bx, by], i) => (i && by > y !== r[i - 1][1] > y && x < ((r[i - 1][0] - bx) * (y - by)) / (r[i - 1][1] - by) + bx ? !yes : yes), false);
const middle = (r) => [0, 1].map((k) => (Math.min(...r.map((p) => p[k])) + Math.max(...r.map((p) => p[k]))) / 2);
/** meters on the flat map → map degrees */
const toMap = ([x, y]) => [x / 1000 / KM_PER_DEG, (2 * Math.atan(Math.exp((y / 1000 / KM_PER_DEG) * RAD)) - Math.PI / 2) / RAD];
const round = (v) => v.map((x) => Math.round(x * 1e5) / 1e5);

fs.mkdirSync(OUT, { recursive: true });
let total = 0;
for (const [id, c] of Object.entries(CONTINENTS)) {
  if (process.env.ONLY && process.env.ONLY !== id) continue;
  const names = NAMES[id];
  const [lon0, lat0] = c.center;
  const laea = geoAzimuthalEqualArea().rotate([-lon0, -lat0]).scale(6371000).translate([0, 0]).clipAngle(null).precision(0);
  const flat = (p) => {
    const [x, y] = laea(p);
    return [x, -y];
  };
  const inFrame = ([lon, lat]) => {
    const l = ((((lon - lon0 + 180) % 360) + 360) % 360) - 180 + lon0;
    return l >= c.frame[0] && l <= c.frame[2] && lat >= c.frame[1] && lat <= c.frame[3];
  };

  // project; country boxes and the first view come from the parts inside the frame
  const boxes = {}, sizes = {}, rings = {};
  const features = source.map((f) => {
    const own = f.properties.ADM0_A3, code = PART_OF[own] ?? own;
    const asked = code in names, open = !!c.open?.includes(code);
    const parts = polys(f.geometry).filter((poly) => poly[0].every((p) => geoDistance(p, c.center) < 125 * RAD));
    const coordinates = parts.map((poly) => poly.map((ring) => densify(ring).map(flat)));
    if (asked) {
      (rings[code] ??= []).push(...coordinates.map((poly) => poly[0]));
      const near = coordinates.filter((_, i) => parts[i][0].some(inFrame)).flatMap((poly) => poly[0]);
      boxes[code] = bounds([...near, ...(boxes[code] ? [boxes[code].slice(0, 2), boxes[code].slice(2)] : [])]);
      sizes[code] = (sizes[code] ?? 0) + coordinates.reduce((a, [outer, ...holes]) => a + ringArea(outer) - holes.reduce((h, x) => h + ringArea(x), 0), 0) / 1e6;
    }
    return { type: 'Feature', properties: { code: asked || open ? code : 'land' }, geometry: coordinates.length ? { type: 'MultiPolygon', coordinates } : null };
  });
  const missing = Object.keys(names).filter((k) => !boxes[k]);
  if (missing.length) throw new Error(`${id}: not in the map data: ${missing}`);
  const home = bounds([
    ...Object.entries(boxes).filter(([k]) => !c.partly?.includes(k)).flatMap(([, b]) => [b.slice(0, 2), b.slice(2)]),
    ...(c.also ?? []).map(flat),
  ]);
  const span = Math.max(home[2] - home[0], home[3] - home[1]);
  const clip = [home[0] - span * 0.7, home[1] - span * 0.7, home[2] + span * 0.7, home[3] + span * 0.7].map(Math.round);

  // tiny countries keep their shape: the smaller, the finer
  const detail = Math.round(span / 2400);
  const out = await mapshaper.applyCommands(
    `-i in.json snap snap-interval=20 name=units -dissolve2 code -clip bbox=${clip} -filter remove-empty ` +
      `-simplify weighted variable interval="code == 'land' ? ${c.groups ? Math.min(detail, 1500) : detail} : Math.max(15, Math.min(${detail}, Math.sqrt(this.area) / 40))" keep-shapes -clean ` +
      `-filter "code == 'land'" + name=land -filter-islands min-area=${Math.round((c.groups ? detail : detail * 4) ** 2)} -filter "code != 'land'" target=units -o ${id}.json format=topojson no-quantization target=*`,
    { 'in.json': JSON.stringify({ type: 'FeatureCollection', features }) }
  );
  const topo = JSON.parse(out[`${id}.json`]);
  topo.arcs = topo.arcs.map((a) => a.map(toMap));
  delete topo.bbox;
  const geoms = topo.objects.units.geometries;
  const near = neighbors(geoms);

  const props = Object.fromEntries(source.map((f) => [f.properties.ADM0_A3, f.properties]));
  const labels = Object.fromEntries(geoms.map(({ properties: { code } }) => [code, flat([props[code].LABEL_X, props[code].LABEL_Y])]));
  // a tiny country's circle sits on land: labels out at sea between its islands move to the largest one
  for (const [code, own] of Object.entries(rings)) {
    if (sizes[code] >= 6000 || own.some((x) => contains(x, labels[code]))) continue;
    labels[code] = middle(own.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a)));
  }
  const dist = (a, b) => Math.hypot(labels[a][0] - labels[b][0], labels[a][1] - labels[b][1]);
  const countries = geoms.map((g, i) => {
    const { code } = g.properties;
    const quiz = code in names;
    const land = near[i].map((j) => geoms[j].properties.code).filter((k) => k in names);
    const km2 = quiz ? Math.round(sizes[code] * 10) / 10 : 0;
    const b = quiz ? boxes[code] : [...labels[code], ...labels[code]];
    // the first view fits these boxes, so what lies outside it is left out
    const box = [Math.max(b[0], home[0]), Math.max(b[1], home[1]), Math.min(b[2], home[2]), Math.min(b[3], home[3])];
    return {
      code,
      ja: names[code]?.ja ?? null,
      en: names[code]?.en ?? null,
      alt: names[code]?.alt ?? [],
      sub: props[code].SUBREGION,
      quiz,
      pop: props[code].POP_EST,
      areaKm2: km2,
      parts: g.type === 'MultiPolygon' ? g.arcs.length : 1,
      // too small to see on the whole continent: microstates, and small countries on islands
      tiny: quiz && (km2 < 1000 || (km2 < 6000 && !land.length)),
      label: round(toMap(labels[code])),
      bbox: round([...toMap(box.slice(0, 2)), ...toMap(box.slice(2))]),
      // island countries: the closest ones stand in for neighbors (answer options, the area shown around them)
      neighbors: land.length || !quiz ? land : Object.keys(names).filter((k) => k !== code).sort((a, b2) => dist(code, a) - dist(code, b2)).slice(0, 3),
    };
  });
  const asked = countries.filter((x) => x.quiz);
  if (asked.length !== Object.keys(names).length) throw new Error(`${id}: ${Object.keys(names).filter((k) => !asked.some((x) => x.code === k))} lost while simplifying`);
  const groups = (c.groups ?? []).map(({ id: gid, box: [x0, y0, x1, y1], codes }) => {
    const b = bounds([[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(flat));
    return { id: gid, codes, box: round([...toMap(b.slice(0, 2)), ...toMap(b.slice(2))]) };
  });
  for (const g of geoms) g.properties = { code: g.properties.code };
  for (const g of topo.objects.land.geometries) g.properties = { code: 'land' };
  fs.writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ source: 'Natural Earth 1:10m Admin 0 (JPN)', groups, countries }));
  fs.writeFileSync(`${OUT}/${id}.topo.json`, JSON.stringify(quantize(topo, 1e6)));
  total += asked.length;
  if (process.env.DEBUG) console.log('arcs', topo.arcs.length, 'points', topo.arcs.reduce((a, x) => a + x.length, 0), 'land parts', topo.objects.land.geometries[0].arcs.length);
  console.log(`${id}: ${asked.length} countries, ${Math.round(span / 1000)} km, ${Math.round(fs.statSync(`${OUT}/${id}.topo.json`).size / 1024)} KB; tiny: ${asked.filter((x) => x.tiny).map((x) => `${x.code} ${x.areaKm2}`).join(', ')}`);
}
console.log(total, 'countries');

// ---------- every country on one map ----------
{
  // Equal Earth projection, cut along 169°W (the Bering Strait), so no country is torn apart but Kiribati
  const CUT = -169, MID = CUT + 180;
  const names = Object.assign({}, ...Object.values(NAMES));
  const open = Object.values(CONTINENTS).flatMap((c) => c.open ?? []);
  /** meters; `shift`: 360 for places west of the cut, which go to the right edge */
  const flat = ([lon, lat], shift = lon < CUT ? 360 : 0) => geoEqualEarthRaw((lon + shift - MID) * RAD, lat * RAD).map((v) => v * 6371000);
  const rings = {}, sizes = {};
  const features = source
    .filter((f) => f.properties.ADM0_A3 !== 'ATA')
    .map((f) => {
      const own = f.properties.ADM0_A3, code = PART_OF[own] ?? own;
      // a whole piece of land goes to one side
      const coordinates = polys(f.geometry).map((poly) => {
        const shift = middle(poly[0])[0] < CUT ? 360 : 0;
        return poly.map((ring) => densify(ring).map((p) => flat(p, shift)));
      });
      if (code in names) {
        (rings[code] ??= []).push(...coordinates.map((poly) => poly[0]));
        sizes[code] = (sizes[code] ?? 0) + coordinates.reduce((a, poly) => a + ringArea(poly[0]), 0) / 1e6;
      }
      return { type: 'Feature', properties: { code: code in names || open.includes(code) ? code : 'land' }, geometry: { type: 'MultiPolygon', coordinates } };
    });
  const detail = 6000;
  // (nothing lies outside the clip box: clipping also puts every outline the right way round, or Fiji fills the world)
  const out = await mapshaper.applyCommands(
    `-i in.json snap snap-interval=20 name=units -dissolve2 code -clip bbox=-20000000,-10000000,20000000,10000000 ` +
      `-simplify weighted variable interval="code == 'land' ? ${detail} : Math.max(60, Math.min(${detail}, Math.sqrt(this.area) / 40))" keep-shapes -clean ` +
      `-filter "code == 'land'" + name=land -filter-islands min-area=${detail ** 2 * 4} -filter "code != 'land'" target=units -o world.json format=topojson no-quantization target=*`,
    { 'in.json': JSON.stringify({ type: 'FeatureCollection', features }) }
  );
  const topo = JSON.parse(out['world.json']);
  topo.arcs = topo.arcs.map((a) => a.map(toMap));
  delete topo.bbox;
  const props = Object.fromEntries(source.map((f) => [f.properties.ADM0_A3, f.properties]));
  const places = {};
  for (const g of topo.objects.units.geometries) {
    const { code } = g.properties;
    g.properties = { code };
    const own = rings[code] ?? [];
    let label = flat([props[code].LABEL_X, props[code].LABEL_Y]);
    if (own.length && sizes[code] < 6000 && !own.some((x) => contains(x, label))) label = middle(own.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a)));
    // the box to zoom to: without far-off parts (French Guiana, the Aleutians' far end)
    const near = own.filter((r) => Math.hypot(...middle(r).map((v, k) => v - label[k])) < 5e6);
    const b = near.length ? bounds(near.flat()) : [...label, ...label];
    places[code] = { label: round(toMap(label)), bbox: round([...toMap(b.slice(0, 2)), ...toMap(b.slice(2))]) };
  }
  const lost = Object.keys(names).filter((k) => !places[k]);
  if (lost.length) throw new Error(`world: lost ${lost}`);
  for (const g of topo.objects.land.geometries) g.properties = { code: 'land' };
  fs.writeFileSync(`${OUT}/world.json`, JSON.stringify({ places }));
  fs.writeFileSync(`${OUT}/world.topo.json`, JSON.stringify(quantize(topo, 1e6)));
  console.log(`world: ${Object.keys(places).length} places, ${Math.round(fs.statSync(`${OUT}/world.topo.json`).size / 1024)} KB`);
}
