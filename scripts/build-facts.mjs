// Build the fun-fact database (public/data/facts.json) from:
//   1. the official N03 geometry (area, islands, 郡, neighbours, ward structure)     → verification "dataset"
//   2. Wikidata statements (population, people born there, notable places, twins…) → verification "wikidata"
//   3. data/facts-curated.json — hand-written facts WITH a source URL                → verification "curated"/"unverified"
// Facts are structured ({type, data}) and rendered by templates in both languages, so adding new
// facts never requires changes to application logic. Nothing is invented: every fact is traceable.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public/data');
const WD = path.join(ROOT, 'data/raw/wikidata');
const db = JSON.parse(fs.readFileSync(path.join(OUT, 'units.json'), 'utf8'));
const entities = JSON.parse(fs.readFileSync(path.join(WD, 'entities.json'), 'utf8'));
const people = fs.existsSync(path.join(WD, 'people.json')) ? JSON.parse(fs.readFileSync(path.join(WD, 'people.json'), 'utf8')) : {};
const places = fs.existsSync(path.join(WD, 'places.json')) ? JSON.parse(fs.readFileSync(path.join(WD, 'places.json'), 'utf8')) : {};
const curatedPath = path.join(ROOT, 'data/facts-curated.json');
const curated = fs.existsSync(curatedPath) ? JSON.parse(fs.readFileSync(curatedPath, 'utf8')) : {};

const N03 = { name: '国土数値情報 行政区域データ N03 (国土交通省)', url: 'https://nlftp.mlit.go.jp/ksj/index.html' };
const wdSrc = (qid) => ({ name: 'Wikidata', url: `https://www.wikidata.org/wiki/${qid}` });

const PLACE_OK = /\b(temple|shrine|castle|mountain|volcano|lake|park|garden|museum|waterfall|island|peninsula|onsen|hot spring|bridge|tower|archaeological|kofun|tumulus|ruins|cape|gorge|valley|river|bay|beach|marsh|wetland|plateau|dam|cave|pagoda|palace|lighthouse|zoo|aquarium|observatory|historic site|world heritage|caldera|crater|cliff|pass|strait|lagoon|dune|forest|cedar|tree|stadium|festival)\b/i;
const PLACE_BAD = /\b(station|school|university|college|company|hospital|road|route|railway|line|district|neighborhood|ward|village|town|city|settlement|electoral|government|office|building|street|interchange|junction|high school|bus|airport|port of|ferry)\b/i;

const byCode = new Map(db.units.map((u) => [u.code, u]));
const facts = {};
const order = {};
let counts = { dataset: 0, wikidata: 0, curated: 0 };
const add = (code, f) => {
  (facts[code] ??= []).push({ id: `${code}-${f.type}-${(facts[code]?.length ?? 0)}`, ...f });
  counts[f.verification === 'dataset' ? 'dataset' : f.verification === 'wikidata' ? 'wikidata' : 'curated']++;
};

for (const u of db.units) {
  if (u.kind === 'unassigned') continue;
  // ---- dataset facts ----
  const peers = db.units.filter((x) => x.pref === u.pref && x.kind !== 'unassigned' && x.kind !== 'city-ward' && !x.northern && x.code !== u.code && (u.kind === 'city-ward' ? false : true));
  if (u.kind !== 'city-ward' && !u.northern) {
    const all = [...peers, u].filter((x) => !(x.kind === 'designated-city' && false));
    // rank among municipality-level units of the prefecture (wards excluded, designated cities as a whole)
    const ranked = all.filter((x) => x.kind !== 'city-ward').sort((a, b) => b.areaKm2 - a.areaKm2);
    const rank = ranked.findIndex((x) => x.code === u.code) + 1;
    add(u.code, { type: 'area', data: { km2: u.areaKm2, rank, of: ranked.length }, source: N03, verification: 'dataset' });
  } else {
    add(u.code, { type: 'area', data: { km2: u.areaKm2 }, source: N03, verification: 'dataset' });
  }
  if (!u.aggregate && u.parts > 1) add(u.code, { type: 'parts', data: { n: u.parts }, source: N03, verification: 'dataset' });
  if (u.gun) add(u.code, { type: 'gun', data: { gun: u.gun, siblings: db.units.filter((x) => x.gun === u.gun && x.pref === u.pref && x.code !== u.code).map((x) => x.code) }, source: N03, verification: 'dataset' });
  if (u.children) add(u.code, { type: 'wards', data: { n: u.children.length, codes: u.children }, source: N03, verification: 'dataset' });
  if (u.parent) add(u.code, { type: 'parentCity', data: { code: u.parent, n: byCode.get(u.parent).children.length }, source: N03, verification: 'dataset' });
  if (u.neighbors?.length) add(u.code, { type: 'neighbors', data: { codes: u.neighbors } , source: N03, verification: 'dataset' });
  else if (!u.aggregate && !u.northern) add(u.code, { type: 'noLandNeighbors', data: {}, source: N03, verification: 'dataset' });

  // ---- Wikidata facts ----
  const e = u.code6 ? entities[u.code6] : null;
  if (e && !e.conflict) {
    const popDates = Object.keys(e.pops ?? {}).filter((d) => d !== 'undated').sort();
    const lastDate = popDates[popDates.length - 1];
    if (lastDate) {
      add(u.code, { type: 'population', data: { value: e.pops[lastDate], date: lastDate.slice(0, 10) }, source: wdSrc(e.qid), verification: 'wikidata' });
      order[u.code] = e.pops[lastDate];
    }
    if (e.highest?.ja) add(u.code, { type: 'highest', data: { ja: e.highest.ja, en: e.highest.en, elev: e.highest.elev }, source: wdSrc(e.highest.qid), verification: 'wikidata' });
    const twins = Object.values(e.twins ?? {}).filter((t) => t.ja && t.en && t.countryJa).slice(0, 2);
    for (const t of twins) add(u.code, { type: 'twin', data: t, source: wdSrc(e.qid), verification: 'wikidata' });
  }
  const ppl = u.code6 ? Object.values(people[u.code6] ?? {}) : [];
  for (const p of ppl.sort((a, b) => b.sl - a.sl).slice(0, 4))
    add(u.code, { type: 'born', data: { ja: p.ja, en: p.en, occ: p.occ.slice(0, 2), year: p.birth ? Number(p.birth.slice(0, 4)) : null }, source: wdSrc(p.qid), verification: 'wikidata' });
  const plc = u.code6 ? Object.values(places[u.code6] ?? {}) : [];
  const good = plc
    .filter((p) => p.ja && !/^Q\d+$/.test(p.ja) && p.cls.some((c) => PLACE_OK.test(c.en ?? '')) && !p.cls.some((c) => PLACE_BAD.test(c.en ?? '')))
    .sort((a, b) => (b.heritage.length ? 1 : 0) - (a.heritage.length ? 1 : 0) || b.sl - a.sl)
    .slice(0, 5);
  for (const p of good) {
    const cls = p.cls.find((c) => PLACE_OK.test(c.en ?? '') && c.ja) ?? p.cls.find((c) => c.ja) ?? p.cls[0];
    add(u.code, { type: 'place', data: { ja: p.ja, en: p.en, clsJa: cls?.ja ?? null, clsEn: cls?.en ?? null, heritage: p.heritage.slice(0, 2) }, source: wdSrc(p.qid), verification: 'wikidata' });
  }
  // ---- curated ----
  for (const c of curated[u.code] ?? []) add(u.code, { type: 'text', data: { ja: c.ja, en: c.en }, category: c.category, source: { name: c.sourceName, url: c.sourceUrl }, verification: c.verified ? 'curated' : 'unverified' });
}

fs.writeFileSync(path.join(OUT, 'facts.json'), JSON.stringify({ meta: { builtAt: new Date().toISOString(), counts }, facts }));
fs.writeFileSync(path.join(OUT, 'order.json'), JSON.stringify(order));
const units = db.units.filter((u) => u.kind !== 'unassigned');
const nWithWd = units.filter((u) => facts[u.code]?.some((f) => f.verification === 'wikidata')).length;
console.log('facts', counts, 'units with wikidata facts', nWithWd, '/', units.length, 'population known', Object.keys(order).length);
