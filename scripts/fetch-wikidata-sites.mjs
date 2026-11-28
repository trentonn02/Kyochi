// Fetch notable sites (heritage properties, landmarks, festivals, nature) located in each municipality
// from Wikidata (CC0), keyed by 6-digit 全国地方公共団体コード (P429). Cached in data/raw/wikidata/sites.json.
//
// Wikidata is used as a *locator and index*: it tells us which municipality an item is in (P131/P276)
// and links to official records — 文化庁 国指定文化財等データベース (P4275) and 文化遺産オンライン (P12144).
// Where such an official ID exists, the fact cites the official page; otherwise it cites Wikidata.
//
//   node scripts/fetch-wikidata-sites.mjs [--force] [--pref 13]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'data/raw/wikidata');
fs.mkdirSync(DIR, { recursive: true });
const OUT = path.join(DIR, 'sites.json');
const LABELS = path.join(DIR, 'labels.json');
const UA = 'KyouchiGeographyBuild/1.0 (offline educational atlas; build script)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => uri?.split('/').pop() ?? null;

async function sparql(q, tries = 3) {
  for (let t = 0; t < tries; t++) {
    try {
      const res = await fetch('https://query.wikidata.org/sparql', {
        method: 'POST',
        headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'query=' + encodeURIComponent(q),
      });
      if (res.status === 429) { await sleep(20000 * (t + 1)); throw new Error('HTTP 429'); }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return (await res.json()).results.bindings;
    } catch (e) {
      console.warn('  retry', t + 1, e.message);
      await sleep(4000 * (t + 1));
    }
  }
  return null;
}

// Items located in a municipality (directly, or one level down e.g. via a 大字 or a shrine for festivals).
const query = (prefix) => `
SELECT ?code ?item ?ja ?en ?sl ?cls ?h ?part ?kuni ?bunka ?coord ?inc WHERE {
  ?m wdt:P429 ?code . FILTER(STRSTARTS(?code, "${prefix}") && STRLEN(?code) = 6)
  FILTER NOT EXISTS { ?m wdt:P576 ?d }
  ?item (wdt:P131|wdt:P276)/wdt:P131? ?m .
  FILTER NOT EXISTS { ?item wdt:P429 ?c2 }
  ?item wikibase:sitelinks ?sl .
  FILTER(?sl >= 6 || EXISTS { ?item wdt:P1435 ?anyH })
  ?item rdfs:label ?ja FILTER(LANG(?ja) = "ja")
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item wdt:P31 ?cls }
  OPTIONAL { ?item wdt:P1435 ?h }
  OPTIONAL { ?item wdt:P361 ?part }
  OPTIONAL { ?item wdt:P4275 ?kuni }
  OPTIONAL { ?item wdt:P12144 ?bunka }
  OPTIONAL { ?item wdt:P625 ?coord }
  OPTIONAL { ?item wdt:P571 ?inc }
}`;

const force = process.argv.includes('--force');
const only = process.argv.includes('--pref') ? process.argv[process.argv.indexOf('--pref') + 1] : null;
const sites = fs.existsSync(OUT) && !force ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const done = new Set(sites._done ?? []);

function ingest(rows) {
  for (const b of rows) {
    const code = b.code.value;
    const id = qid(b.item.value);
    const list = (sites[code] ??= {});
    const e = (list[id] ??= { qid: id, ja: b.ja.value, en: b.en?.value ?? null, sl: Number(b.sl.value), cls: [], heritage: [], part: [], kuni: null, bunka: null, coord: null, inc: null });
    const add = (arr, v) => v && !arr.includes(v) && arr.push(v);
    add(e.cls, qid(b.cls?.value));
    add(e.heritage, qid(b.h?.value));
    add(e.part, qid(b.part?.value));
    if (b.kuni) e.kuni = b.kuni.value;
    if (b.bunka) e.bunka = b.bunka.value;
    if (b.coord && !e.coord) e.coord = b.coord.value.replace(/^Point\(|\)$/g, '').split(' ').map(Number);
    if (b.inc && !e.inc) e.inc = b.inc.value.slice(0, 10);
  }
}

async function fetchPrefix(prefix, depth = 0) {
  const rows = await sparql(query(prefix));
  if (rows) { ingest(rows); return rows.length; }
  if (depth >= 2) { console.warn('  FAILED', prefix); return -1; }
  // split by next code digit
  let n = 0;
  for (let d = 0; d <= 9; d++) { const r = await fetchPrefix(prefix + d, depth + 1); if (r > 0) n += r; await sleep(1500); }
  return n;
}

const prefs = only ? [only] : Array.from({ length: 47 }, (_, i) => String(i + 1).padStart(2, '0'));
for (const p of prefs) {
  if (done.has(p) && !force && !only) continue;
  const n = await fetchPrefix(p);
  console.log('sites', p, n);
  if (n >= 0) done.add(p);
  sites._done = [...done];
  fs.writeFileSync(OUT, JSON.stringify(sites));
  await sleep(2000);
}

// ---------- World Heritage Sites in Japan, and items on UNESCO's intangible heritage lists ----------
{
  const wh = await sparql(`SELECT DISTINCT ?w WHERE { ?w wdt:P1435 wd:Q9259 ; wdt:P17 wd:Q17 }`);
  const ich = await sparql(`SELECT DISTINCT ?i WHERE { ?i wdt:P3259 ?s ; wdt:P17 wd:Q17 }`);
  if (wh && ich) fs.writeFileSync(path.join(DIR, 'whs.json'), JSON.stringify({ wh: wh.map((b) => qid(b.w.value)), ichItems: ich.map((b) => qid(b.i.value)) }));
}

// ---------- labels for classes / designations / parent groups ----------
const labels = fs.existsSync(LABELS) ? JSON.parse(fs.readFileSync(LABELS, 'utf8')) : {};
const need = new Set();
for (const [code, list] of Object.entries(sites)) {
  if (code === '_done') continue;
  for (const e of Object.values(list)) for (const q of [...e.cls, ...e.heritage, ...e.part]) if (!labels[q]) need.add(q);
}
const ids = [...need];
console.log('labels to fetch', ids.length);
for (let i = 0; i < ids.length; i += 50) {
  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=ja|en&ids=${ids.slice(i, i + 50).join('|')}`;
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      const j = await r.json();
      for (const [k, v] of Object.entries(j.entities ?? {})) labels[k] = { ja: v.labels?.ja?.value ?? null, en: v.labels?.en?.value ?? null };
      break;
    } catch (e) { await sleep(3000); }
  }
  if (i % 1000 === 0) fs.writeFileSync(LABELS, JSON.stringify(labels));
  await sleep(300);
}
fs.writeFileSync(LABELS, JSON.stringify(labels));
console.log('done');
