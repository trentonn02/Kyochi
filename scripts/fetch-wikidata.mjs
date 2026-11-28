// Fetch structured, sourced facts from Wikidata (CC0) for every local government, keyed by the
// 6-digit 全国地方公共団体コード (Wikidata property P429). Results are cached in data/raw/wikidata/.
//
// Queries (per prefecture to stay under the 60 s WDQS limit):
//   entities  — QID, labels, population (+date), inception, official website, twin towns, highest point
//   people    — notable people born there (P19), ranked by number of Wikipedia sitelinks
//   places    — notable places located there (P131), ranked by sitelinks, with their class
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'data/raw/wikidata');
fs.mkdirSync(DIR, { recursive: true });
const UA = 'KyouchiGeographyBuild/1.0 (offline educational atlas; build script)';
const ENDPOINT = 'https://query.wikidata.org/sparql';

async function sparql(q, tries = 4) {
  for (let t = 0; t < tries; t++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'query=' + encodeURIComponent(q),
      });
      if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 300));
      return (await res.json()).results.bindings;
    } catch (e) {
      console.warn('  retry', t + 1, e.message);
      await new Promise((r) => setTimeout(r, 5000 * (t + 1)));
    }
  }
  throw new Error('query failed');
}
const v = (b, k) => b[k]?.value ?? null;
const qid = (uri) => uri?.split('/').pop() ?? null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const prefs = Array.from({ length: 47 }, (_, i) => String(i + 1).padStart(2, '0'));

// ---------- entities ----------
const entPath = path.join(DIR, 'entities.json');
const entities = fs.existsSync(entPath) ? JSON.parse(fs.readFileSync(entPath, 'utf8')) : {};
if (!Object.keys(entities).length || process.argv.includes('--force')) {
  for (const p of prefs) {
    const rows = await sparql(`
SELECT ?item ?code ?ja ?en ?pop ?popDate ?inception ?site ?twin ?twinJa ?twinEn ?twinCountryJa ?twinCountryEn ?hp ?hpJa ?hpEn ?hpElev WHERE {
  ?item wdt:P429 ?code . FILTER(STRSTARTS(?code, "${p}"))
  FILTER NOT EXISTS { ?item wdt:P576 ?dissolved }
  OPTIONAL { ?item rdfs:label ?ja FILTER(LANG(?ja)="ja") }
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?item p:P1082 ?ps . ?ps ps:P1082 ?pop ; wikibase:rank wikibase:PreferredRank . OPTIONAL { ?ps pq:P585 ?popDate } }
  OPTIONAL { ?item wdt:P571 ?inception }
  OPTIONAL { ?item wdt:P856 ?site }
  OPTIONAL { ?item wdt:P190 ?twin . ?twin rdfs:label ?twinJa FILTER(LANG(?twinJa)="ja") .
             OPTIONAL { ?twin rdfs:label ?twinEn FILTER(LANG(?twinEn)="en") }
             OPTIONAL { ?twin wdt:P17 ?tc . ?tc rdfs:label ?twinCountryJa FILTER(LANG(?twinCountryJa)="ja") . ?tc rdfs:label ?twinCountryEn FILTER(LANG(?twinCountryEn)="en") } }
  OPTIONAL { ?item wdt:P610 ?hp . ?hp rdfs:label ?hpJa FILTER(LANG(?hpJa)="ja") . OPTIONAL { ?hp rdfs:label ?hpEn FILTER(LANG(?hpEn)="en") } OPTIONAL { ?hp wdt:P2044 ?hpElev } }
}`);
    for (const b of rows) {
      const code = v(b, 'code');
      if (!/^\d{6}$/.test(code)) continue;
      const e = (entities[code] ??= { qid: qid(v(b, 'item')), ja: v(b, 'ja'), en: v(b, 'en'), twins: {}, pops: {} });
      if (e.qid !== qid(v(b, 'item'))) {
        e.conflict = true; // more than one item claims this code — skip ambiguous data later
        continue;
      }
      if (v(b, 'pop')) e.pops[v(b, 'popDate') ?? 'undated'] = Number(v(b, 'pop'));
      if (v(b, 'inception')) e.inception = v(b, 'inception');
      if (v(b, 'site')) e.site = v(b, 'site');
      if (v(b, 'twin')) e.twins[qid(v(b, 'twin'))] = { ja: v(b, 'twinJa'), en: v(b, 'twinEn'), countryJa: v(b, 'twinCountryJa'), countryEn: v(b, 'twinCountryEn') };
      if (v(b, 'hp')) e.highest = { qid: qid(v(b, 'hp')), ja: v(b, 'hpJa'), en: v(b, 'hpEn'), elev: v(b, 'hpElev') ? Number(v(b, 'hpElev')) : null };
    }
    console.log('entities', p, rows.length, Object.keys(entities).length);
    await sleep(1200);
  }
  fs.writeFileSync(entPath, JSON.stringify(entities));
}

// ---------- notable people born there ----------
const pplPath = path.join(DIR, 'people.json');
if (!fs.existsSync(pplPath) || process.argv.includes('--force')) {
  const people = {};
  for (const p of prefs) {
    const rows = await sparql(`
SELECT ?code ?person ?ja ?en ?sl ?occJa ?occEn ?birth WHERE {
  ?m wdt:P429 ?code . FILTER(STRSTARTS(?code, "${p}"))
  FILTER NOT EXISTS { ?m wdt:P576 ?d }
  ?person wdt:P19 ?m ; wdt:P31 wd:Q5 ; wikibase:sitelinks ?sl . FILTER(?sl >= 25)
  ?person rdfs:label ?ja FILTER(LANG(?ja)="ja")
  OPTIONAL { ?person rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?person wdt:P569 ?birth }
  OPTIONAL { ?person wdt:P106 ?occ . ?occ rdfs:label ?occJa FILTER(LANG(?occJa)="ja") . ?occ rdfs:label ?occEn FILTER(LANG(?occEn)="en") }
}`);
    for (const b of rows) {
      const code = v(b, 'code');
      const id = qid(v(b, 'person'));
      const list = (people[code] ??= {});
      const e = (list[id] ??= { qid: id, ja: v(b, 'ja'), en: v(b, 'en'), sl: Number(v(b, 'sl')), birth: v(b, 'birth'), occ: [] });
      if (v(b, 'occJa') && e.occ.length < 3 && !e.occ.some((o) => o.ja === v(b, 'occJa'))) e.occ.push({ ja: v(b, 'occJa'), en: v(b, 'occEn') });
    }
    console.log('people', p, rows.length);
    await sleep(1500);
  }
  fs.writeFileSync(pplPath, JSON.stringify(people));
}

// ---------- notable places ----------
const plcPath = path.join(DIR, 'places.json');
if (!fs.existsSync(plcPath) || process.argv.includes('--force')) {
  const places = {};
  for (const p of prefs) {
    const rows = await sparql(`
SELECT ?code ?place ?ja ?en ?sl ?clsJa ?clsEn ?heritageJa ?heritageEn WHERE {
  ?m wdt:P429 ?code . FILTER(STRSTARTS(?code, "${p}"))
  FILTER NOT EXISTS { ?m wdt:P576 ?d }
  ?place wdt:P131 ?m ; wikibase:sitelinks ?sl . FILTER(?sl >= 8)
  FILTER NOT EXISTS { ?place wdt:P429 ?c2 }
  ?place rdfs:label ?ja FILTER(LANG(?ja)="ja")
  OPTIONAL { ?place rdfs:label ?en FILTER(LANG(?en)="en") }
  ?place wdt:P31 ?cls . ?cls rdfs:label ?clsEn FILTER(LANG(?clsEn)="en")
  OPTIONAL { ?cls rdfs:label ?clsJa FILTER(LANG(?clsJa)="ja") }
  OPTIONAL { ?place wdt:P1435 ?h . ?h rdfs:label ?heritageJa FILTER(LANG(?heritageJa)="ja") . OPTIONAL { ?h rdfs:label ?heritageEn FILTER(LANG(?heritageEn)="en") } }
}`);
    for (const b of rows) {
      const code = v(b, 'code');
      const id = qid(v(b, 'place'));
      const list = (places[code] ??= {});
      const e = (list[id] ??= { qid: id, ja: v(b, 'ja'), en: v(b, 'en'), sl: Number(v(b, 'sl')), cls: [], heritage: [] });
      if (!e.cls.some((c) => c.en === v(b, 'clsEn'))) e.cls.push({ ja: v(b, 'clsJa'), en: v(b, 'clsEn') });
      if (v(b, 'heritageJa') && !e.heritage.some((c) => c.ja === v(b, 'heritageJa'))) e.heritage.push({ ja: v(b, 'heritageJa'), en: v(b, 'heritageEn') });
    }
    console.log('places', p, rows.length);
    await sleep(1500);
  }
  fs.writeFileSync(plcPath, JSON.stringify(places));
}
console.log('done');
