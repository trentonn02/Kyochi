// Fetch local landmarks from Wikidata (CC0) for municipalities that lack one in the archived site list
// (which only kept well-known items). Any item located in the municipality with a Japanese label is fetched,
// with its classes; scripts/build-one-fact.mjs then keeps only concrete places (shrines, lakes, castles…).
//
//   node scripts/fetch-landmarks.mjs [--force]      → data/raw/wikidata/landmarks.json (+ class labels)
import fs from 'node:fs';
import path from 'node:path';
import { units } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const ARCH = path.join(ROOT, 'data/archive/facts-v2');
const OUT = path.join(ROOT, 'data/raw/wikidata/landmarks.json');
const LABELS = path.join(ROOT, 'data/raw/wikidata/landmark-labels.json');
const UA = 'KyochiGeographyBuild/1.0 (offline educational atlas; build script)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => uri?.split('/').pop() ?? null;
const read = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')) : d);

// municipalities without a place-type fact in the archived set
const PLACE = new Set(['landmark', 'history', 'nature', 'festival', 'architecture', 'culture', 'food', 'craft']);
const has = new Set();
for (const f of fs.readdirSync(path.join(ARCH, 'base-v3'))) for (const [code, list] of Object.entries(read(path.join(ARCH, 'base-v3', f), {}))) if (list.some((x) => x.priority > 0 && PLACE.has(x.category))) has.add(code);
const weak = units.filter((u) => u.kind !== 'unassigned' && u.kind !== 'designated-city' && u.code6 && !has.has(u.code));
console.log('municipalities to fetch', weak.length);

async function sparql(q) {
  for (let t = 0; t < 4; t++) {
    try {
      const res = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'query=' + encodeURIComponent(q) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return (await res.json()).results.bindings;
    } catch (e) { console.warn('  retry', e.message); await sleep(5000 * (t + 1)); }
  }
  return null;
}
const query = (codes) => `
SELECT ?code ?item ?ja ?en ?sl ?cls WHERE {
  VALUES ?code { ${codes.map((c) => `"${c}"`).join(' ')} }
  ?m wdt:P429 ?code . FILTER NOT EXISTS { ?m wdt:P576 ?d }
  ?item wdt:P131 ?m .
  FILTER NOT EXISTS { ?item wdt:P429 ?c2 }
  ?item wikibase:sitelinks ?sl .
  ?item rdfs:label ?ja FILTER(LANG(?ja) = "ja")
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item wdt:P31 ?cls }
}`;

const data = process.argv.includes('--force') ? {} : read(OUT, {});
const todo = weak.filter((u) => !data[u.code6]);
for (let i = 0; i < todo.length; i += 20) {
  const batch = todo.slice(i, i + 20).map((u) => u.code6);
  const rows = await sparql(query(batch));
  if (!rows) { console.warn('FAILED', batch.join(',')); continue; }
  for (const c of batch) data[c] ??= {};
  for (const b of rows) {
    const id = qid(b.item.value);
    const e = (data[b.code.value][id] ??= { qid: id, ja: b.ja.value, en: b.en?.value ?? null, sl: Number(b.sl.value), cls: [] });
    const c = qid(b.cls?.value);
    if (c && !e.cls.includes(c)) e.cls.push(c);
  }
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`${Math.min(i + 20, todo.length)}/${todo.length}`, rows.length, 'rows');
  await sleep(1500);
}

// class labels (ja/en)
const labels = { ...read(path.join(ARCH, 'raw/wikidata/labels.json'), {}), ...read(LABELS, {}) };
const need = [...new Set(Object.values(data).flatMap((l) => Object.values(l).flatMap((e) => e.cls)))].filter((q) => !labels[q]);
console.log('class labels to fetch', need.length);
for (let i = 0; i < need.length; i += 50) {
  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=ja|en&ids=${need.slice(i, i + 50).join('|')}`;
  for (let t = 0; t < 5; t++) {
    try {
      const j = await (await fetch(url, { headers: { 'User-Agent': UA } })).json();
      for (const [k, v] of Object.entries(j.entities ?? {})) labels[k] = { ja: v.labels?.ja?.value ?? null, en: v.labels?.en?.value ?? null };
      break;
    } catch (e) { console.warn('labels retry', t + 1); await sleep(15000 * (t + 1)); }
  }
  await sleep(1200);
}
fs.writeFileSync(LABELS, JSON.stringify(labels));
console.log('done');
